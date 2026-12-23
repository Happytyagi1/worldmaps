// Globe map application code, shared by the companies, movies and people pages.
// Bundled with only the d3 modules it needs by scripts/build.mjs; "map-kind" is the module for
// the page being built (src/kinds/*.js): its types, bubble sizes, card and wording.
//
// One glowing bubble per item on a WebGL Earth (see earth-gl.js), coloured by type and sized by
// value. Names appear inside the bubbles once you zoom in. A 2D canvas on top draws labels.
// (Items are called "companies" in the code, which started as the companies map.)
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import { geoOrthographic, geoPath, geoCircle } from 'd3-geo';
import { packSiblings, packEnclose } from 'd3-hierarchy';
import { createEarthRenderer } from './earth-gl.js';
import KIND from 'map-kind';
// SGP4 (satellite.js) on maps whose kind lists satellites, a stub elsewhere (see scripts/build.mjs).
import * as SGP4 from 'map-sgp4';
import { subsolarPoint, sunVector } from './sun.js';
import { SPONSOR_TAG, safeUrl, todaysSponsor, renderSponsor, renderSupport } from './sponsor-spot.js';
import { startAnalytics } from './analytics.js';

/* ================================================================== */
/* Constants                                                           */
/* ================================================================== */
const SECTORS = KIND.SECTORS;
const SECTOR_BY_KEY = new Map(SECTORS.map((s) => [s.key, s]));
const SECTOR_BY_NAME = new Map(SECTORS.map((s) => [s.name, s]));
// Like internet-map.net, every item is a circle of fixed size on the Earth (c.wr, degrees):
// a small glowing dot from far away, a bubble with its name inside once you zoom in.
// c.mr (CSS px) keeps far-away dots visible. KIND.size turns the item's value into both.
const GAP = 0.004;         // space between neighbouring bubbles (degrees)
const NAME_R = 12;         // names are written inside bubbles at least this big (px)

const K_MAX = 600;         // deepest zoom
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const fmt = new Intl.NumberFormat('en-US');
const DEG = Math.PI / 180;
// Optional features a kind module can turn on (all off on the companies, movies and people maps):
//   KIND.body: 'moon' or 'mars' draws that body's texture, with no Earth borders or country names
//   KIND.daylight: true shades the night side and draws the line between day and night
//   KIND.satellites: [{name, tle1, tle2}] shows each satellite now, and its ground track
const BODY = KIND.body || 'earth';
const IS_EARTH = BODY === 'earth';
const DAYLIGHT = IS_EARTH && KIND.daylight === true;
const SATS_ON = IS_EARTH && SGP4.available && Array.isArray(KIND.satellites) && KIND.satellites.length > 0;
const norm180 = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

/* ================================================================== */
/* Data                                                                */
/* ================================================================== */
function readJson(id) {
  const node = document.getElementById(id);
  try {
    return JSON.parse(node.textContent);
  } catch (err) {
    const box = document.getElementById('fatal');
    if (box) { box.textContent = `Could not read the ${id} block: ${err.message}`; box.hidden = false; }
    throw err;
  }
}
// World lines are stored as delta-encoded integer strings (1/100 degree); see scripts/build.mjs.
const decodeLine = (s) => {
  const n = s.split(',');
  const pts = new Array(n.length / 2);
  let x = 0, y = 0;
  for (let i = 0; i < n.length; i += 2) { x += +n[i]; y += +n[i + 1]; pts[i / 2] = [x / 100, y / 100]; }
  return pts;
};
const unpack = (v) => (typeof v === 'string' ? decodeLine(v) : v.map(unpack));
const WORLD_RAW = readJson('world-shapes');
const WORLD = { ...WORLD_RAW };
for (const k of ['land110', 'land50', 'borders110', 'borders50', 'coast50']) {
  if (WORLD_RAW[k]) WORLD[k] = { type: WORLD_RAW[k].type, coordinates: unpack(WORLD_RAW[k].coordinates) };
}
// Detailed (1:50m) lines are cut into short pieces with a bounding cap (centre vector + angular
// radius), so a zoomed-in frame only projects the pieces that can be on screen.
function chunkLines(geo) {
  const out = [];
  for (const line of geo?.coordinates || []) {
    for (let i = 0; i < line.length - 1; i += 48) {
      const pts = line.slice(i, i + 49);
      const v = pts.map(([lon, lat]) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)]);
      let x = 0, y = 0, z = 0;
      for (const p of v) { x += p[0]; y += p[1]; z += p[2]; }
      const n = Math.hypot(x, y, z) || 1;
      x /= n; y /= n; z /= n;
      let minDot = 1;
      for (const p of v) minDot = Math.min(minDot, p[0] * x + p[1] * y + p[2] * z);
      out.push({ pts, x, y, z, rad: Math.acos(Math.max(-1, Math.min(1, minDot))) });
    }
  }
  return out;
}
// Land polygons get the same kind of cap, from their outer ring, to skip those off screen.
function capPolygons(geo) {
  return (geo?.coordinates || []).map((poly) => {
    const v = poly[0].map(([lon, lat]) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)]);
    let x = 0, y = 0, z = 0;
    for (const p of v) { x += p[0]; y += p[1]; z += p[2]; }
    const n = Math.hypot(x, y, z);
    // Rings around a pole (Antarctica) average to almost nothing: always draw those.
    if (n < 1e-3 * v.length) return { poly, x: 0, y: 0, z: 1, rad: Math.PI, rings: poly.map(ringXYZ) };
    x /= n; y /= n; z /= n;
    let minDot = 1;
    for (const p of v) minDot = Math.min(minDot, p[0] * x + p[1] * y + p[2] * z);
    return { poly, x, y, z, rad: Math.acos(Math.max(-1, Math.min(1, minDot))), rings: poly.map(ringXYZ) };
  });
}
function ringXYZ(ring) {
  const a = new Float32Array(ring.length * 3);
  ring.forEach(([lon, lat], i) => {
    const cl = Math.cos(lat * DEG);
    a[i * 3] = cl * Math.cos(lon * DEG); a[i * 3 + 1] = cl * Math.sin(lon * DEG); a[i * 3 + 2] = Math.sin(lat * DEG);
  });
  return a;
}
const DETAIL = { borders50: chunkLines(WORLD.borders50), coast50: chunkLines(WORLD.coast50), land50: capPolygons(WORLD.land50) };
const SPONSORS = (() => { try { return readJson('sponsors'); } catch { return {}; } })();

// Rows: {fields, dicts, rows} (compact; see scripts/build.mjs) or an array of objects.
const RAW = readJson('map-data');
function unpackRow(r) {
  const o = {};
  RAW.fields.forEach((f, i) => {
    let v = r[i];
    if (typeof v === 'number' && RAW.dicts?.[f]) v = RAW.dicts[f][v] ?? null;
    if (f === 'website' && typeof v === 'string' && !/^[a-z]+:\/\//i.test(v)) v = 'https://' + v;
    o[f] = v;
  });
  return o;
}
const rawRows = Array.isArray(RAW) ? RAW : RAW.rows.map(unpackRow);
const companies = [];
rawRows.forEach((c, i) => {
  const sector = SECTOR_BY_KEY.get(c.sector) || SECTOR_BY_NAME.get(c.sector);
  if (!sector || !Number.isFinite(c.lat) || !Number.isFinite(c.lon) || !c.name) return;
  const extra = KIND.prepare(c, { safeUrl });
  if (!extra) return;
  companies.push({
    ...c,
    idx: companies.length,
    id: String(c.id ?? `row${i}`),
    sector: sector.key,
    sectorInfo: sector,
    children: [],
    parentObj: null,
    ...extra
  });
});
const byId = new Map(companies.map((c) => [c.id, c]));
const byName = new Map();
companies.forEach((c) => { if (!byName.has(c.name)) byName.set(c.name, c); });
KIND.link?.(companies, byId, byName);

companies.forEach((c) => { const v = KIND.size.basis(c); c.wr = KIND.size.wr(v); c.mr = KIND.size.mr(v); });

// Bubble layout, so that no two bubbles overlap (at their true size):
// 1. Companies that share one HQ point (city-level coordinates) are packed side by side, largest
//    first, around that point (d3 packSiblings).
// 2. Each packed group, taken as its enclosing circle, is placed at its true location if that is
//    free, otherwise at the nearest free spot (searching outwards in rings). Larger groups first.
// Collisions are tested on the sphere (unit vectors, angles in radians) with a 3D grid.
// at(c) gives the point to place c at ({lat, lon}), or null: then c is not shown in this layout.
// Returns the positions as [dlat, dlon, …] in companies order (NaN where not placed).
function layOut(at) {
  const byPoint = new Map();
  for (const c of companies) {
    const p = at(c);
    if (!p) continue;
    const key = `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;
    if (!byPoint.has(key)) byPoint.set(key, { p, list: [] });
    byPoint.get(key).list.push(c);
  }
  const pos = new Float64Array(companies.length * 2).fill(NaN);
  const groups = [];
  for (const { p, list: g } of byPoint.values()) {
    const circles = g.map((c) => ({ c, r: c.wr + GAP / 2 }))
      .sort((x, y) => y.r - x.r || y.c.importance - x.c.importance);
    packSiblings(circles);
    const enc = packEnclose(circles);
    circles.forEach((o) => { o.x -= enc.x; o.y -= enc.y; });
    groups.push({ lat: p.lat, lon: p.lon, r: enc.r * DEG, circles });
  }
  groups.sort((a, b) => b.r - a.r);
  const vec = (lat, lon) => {
    const p = lat * DEG, l = lon * DEG;
    return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  };
  const CELL = 0.004; // grid cell (radians, about 25 km)
  const grid = new Map();
  const cellKey = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
  function cellsAround(v, r, fn) {
    const lo = v.map((x) => Math.floor((x - r) / CELL)), hi = v.map((x) => Math.floor((x + r) / CELL));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let k = lo[2]; k <= hi[2]; k++) fn(cellKey(i, j, k));
  }
  function free(v, r) {
    let ok = true;
    cellsAround(v, r, (key) => {
      if (!ok) return;
      const list = grid.get(key);
      if (!list) return;
      for (const o of list) {
        // Angle between centres (chord approximation is exact enough at these sizes).
        const d = Math.hypot(v[0] - o.v[0], v[1] - o.v[1], v[2] - o.v[2]);
        if (d < r + o.r) { ok = false; return; }
      }
    });
    return ok;
  }
  for (const g of groups) {
    const step = Math.max(g.r * 0.5, 0.0004);
    let lat = g.lat, lon = g.lon, v = vec(lat, lon);
    search: for (let ring = 1; !free(v, g.r); ring++) {
      const rad = (ring * step) / DEG; // degrees
      const n = Math.max(6, Math.ceil((2 * Math.PI * ring * step) / step));
      const a0 = ring * 0.7;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * 2 * Math.PI;
        const la = g.lat + rad * Math.sin(a);
        const lo = g.lon + (rad * Math.cos(a)) / Math.max(0.15, Math.cos(g.lat * DEG));
        const w = vec(la, lo);
        if (free(w, g.r)) { lat = la; lon = lo; v = w; break search; }
      }
      if (ring > 400) break;
    }
    const placedGroup = { v, r: g.r };
    cellsAround(v, g.r, (key) => { if (!grid.has(key)) grid.set(key, []); grid.get(key).push(placedGroup); });
    const k = Math.max(0.15, Math.cos(lat * DEG));
    for (const o of g.circles) {
      pos[o.c.idx * 2] = Math.max(-89.9, Math.min(89.9, lat + o.y));
      pos[o.c.idx * 2 + 1] = lon + o.x / k;
    }
  }
  return pos;
}
// KIND.at (optional): where to place an item, if not at its own lat/lon (e.g. a film's setting).
{
  const pos = layOut((c) => KIND.at?.(c) || c);
  for (const c of companies) { c.dlat = pos[c.idx * 2]; c.dlon = pos[c.idx * 2 + 1]; }
}
// Draw order: big bubbles first, so smaller ones on top stay visible and clickable.
const drawOrder = companies.slice().sort((a, b) => b.wr - a.wr || a.importance - b.importance);
drawOrder.forEach((c, i) => { c.slot = i; });

/* Sponsor of the day (src/sponsor-spot.js), and the item it may point to on this map */
const sponsor = (() => {
  const s = todaysSponsor(SPONSORS, KIND.key);
  if (!s) return null;
  const company = (s.entry.companyId && byId.get(String(s.entry.companyId))) || byName.get(s.name) || null;
  return { ...s, url: s.url || (company?.url?.startsWith('https:') ? company.url : null), company };
})();

/* ================================================================== */
/* State                                                               */
/* ================================================================== */
const ALL = SECTORS.map((s) => s.key);
// KIND.status (optional): a second filter, e.g. movies released / upcoming.
const STATUS = KIND.status || null;
const ALL_STATUS = STATUS ? STATUS.options.map((o) => o.key) : [];
const state = { sectors: new Set(ALL), status: new Set(ALL_STATUS), selected: null };
let visible = companies.slice();
const matches = (c) => state.sectors.has(c.sector) && (!STATUS || state.status.has(c.status));

/* ================================================================== */
/* DOM helpers                                                         */
/* ================================================================== */
const $ = (sel) => document.querySelector(sel);
function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function dot(color) {
  const s = el('span', 'dot');
  s.style.background = color;
  s.style.color = color;
  return s;
}
const tip = $('#tooltip');
function showTip(clientX, clientY, c) {
  tip.replaceChildren(el('strong', null, c.name));
  const row = el('span', 'tip-meta');
  row.append(dot(c.sectorInfo.color), document.createTextNode(KIND.tip(c)));
  tip.append(row);
  tip.hidden = false;
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = clientX + 14, y = clientY + 14;
  if (x + w > window.innerWidth - 8) x = clientX - w - 14;
  if (y + h > window.innerHeight - 8) y = clientY - h - 14;
  tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
}
const hideTip = () => { tip.hidden = true; };

/* ================================================================== */
/* Type filter (chips at the bottom)                                   */
/* ================================================================== */
const chipButtons = new Map();
const countEl = $('#count');
function setSectors(keys) {
  state.sectors = new Set(keys.length ? keys : ALL);
  applyFilters();
}
function buildChips() {
  const box = $('#chips');
  const perSector = new Map();
  for (const c of companies) perSector.set(c.sector, (perSector.get(c.sector) || 0) + 1);
  const all = el('button', 'chip all');
  all.append(el('span', 'lab', 'All types'), el('span', 'n', fmt.format(companies.length)));
  all.type = 'button';
  all.addEventListener('click', () => setSectors(ALL));
  box.append(all);
  chipButtons.set('*', all);
  for (const s of SECTORS) {
    const n = perSector.get(s.key) || 0;
    if (!n) continue;
    const b = el('button', 'chip');
    b.type = 'button';
    b.dataset.sector = s.key;
    b.title = `${s.name}: ${fmt.format(n)} ${KIND.noun.many}`;
    b.append(dot(s.color), el('span', 'lab', s.short), el('span', 'n', fmt.format(n)));
    b.addEventListener('click', () => {
      // From "all types" a click shows only this type; after that, clicks add or remove types.
      if (state.sectors.size === ALL.length) setSectors([s.key]);
      else {
        const next = new Set(state.sectors);
        if (next.has(s.key)) next.delete(s.key); else next.add(s.key);
        setSectors([...next]);
      }
    });
    box.append(b);
    chipButtons.set(s.key, b);
  }
}
function setStatus(keys) {
  state.status = new Set(keys.length ? keys : ALL_STATUS);
  applyFilters();
}
function buildStatus() {
  if (!STATUS) return;
  const box = $('#status');
  box.hidden = false;
  document.body.classList.add('has-status');
  box.setAttribute('aria-label', STATUS.label);
  for (const o of STATUS.options) {
    const n = companies.filter((c) => c.status === o.key).length;
    const b = el('button', 'seg');
    b.type = 'button';
    b.dataset.status = o.key;
    b.append(el('span', 'lab', o.name), el('span', 'n', fmt.format(n)));
    // Both shown at first; a click shows only this one; clicking it again shows both.
    b.addEventListener('click', () => setStatus(state.status.size === 1 && state.status.has(o.key) ? ALL_STATUS : [o.key]));
    box.append(b);
  }
}
function applyFilters() {
  visible = companies.filter(matches);
  const all = state.sectors.size === ALL.length;
  if (STATUS) for (const b of $('#status').children) {
    const on = state.status.size < ALL_STATUS.length && state.status.has(b.dataset.status);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  for (const [k, b] of chipButtons) {
    const on = k === '*' ? all : !all && state.sectors.has(k);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  countEl.textContent = `${fmt.format(visible.length)} shown`;
  if (state.selected && !matches(state.selected)) closeCard();
  globe.filtersChanged();
}

/* ================================================================== */
/* Company card (shown on click)                                       */
/* ================================================================== */
const card = $('#card');
const cardBody = $('#card-body');
// US$ amounts, rounded: $3.9 trillion, $250 billion, $12 million.
function money(v) {
  const units = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];
  for (const [u, w] of units) if (v >= u) { const x = v / u; return `US$${x >= 100 ? Math.round(x) : x.toPrecision(2).replace(/\.0$/, '')} ${w}`; }
  return `US$${fmt.format(Math.round(v / 1000) * 1000)}`;
}
function companyLink(c) {
  const b = el('button', 'link-btn');
  b.type = 'button';
  b.append(dot(c.sectorInfo.color), el('span', null, c.name));
  b.addEventListener('click', () => focusCompany(c));
  return b;
}
function renderCard(c) {
  satSelected = null;
  cardBody.replaceChildren();
  if (sponsor?.company === c) cardBody.append(el('div', 'sponsor-tag', SPONSOR_TAG));
  const type = el('div', 'type');
  type.append(dot(c.sectorInfo.color), document.createTextNode(c.sectorInfo.name));
  const h = el('h2', null, c.name);
  h.id = 'card-title';
  cardBody.append(type, h);
  const dl = el('dl', 'facts');
  const row = (k, v) => { dl.append(el('dt', null, k)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.append(v); dl.append(dd); };
  const notes = [];
  KIND.card(c, {
    body: cardBody, el, dot, row, money, fmt, itemLink: companyLink,
    done: () => cardBody.append(dl),
    siteLink: (url, text) => {
      const a = el('a', 'site-link', text);
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      cardBody.append(a);
    },
    note: (t) => notes.push(t)
  });
  if (!dl.isConnected) cardBody.append(dl);
  const src = el('p', 'source');
  src.append(...notes);
  if (/^Q\d+$/.test(c.id)) {
    const a = el('a', null, `Wikidata ${c.id}`);
    a.href = `https://www.wikidata.org/wiki/${c.id}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    src.append('Source: ', a);
    if (c.checked) src.append(' · facts checked by hand');
  } else if (!KIND.ownSource) src.append(c.checked ? 'Facts checked by hand from public sources.' : 'Source unknown.');
  cardBody.append(src);
}
function selectCompany(c) {
  state.selected = c || null;
  if (!c) { closeCard(); return; }
  renderCard(c);
  card.hidden = false;
  placeCard();
  card.scrollTop = 0;
  globe.render();
}
// On wide screens the card sits on the right, just under the company of the day. On tablets the
// zoom bar stays at the right edge under the card when there is room for both; otherwise it hides
// while the card is open (pinch, scroll and keys still zoom), as on phones.
const TABLET = (w) => w > 640 && w <= 1100;
function placeCard() {
  const sp = $('#sponsor'), zb = $('#zoombar');
  document.body.classList.remove('card-hides-zoom');
  if (window.innerWidth <= 640) { card.style.top = ''; card.style.maxHeight = ''; }
  else {
    const top = sp.hidden ? 24 : Math.round(sp.getBoundingClientRect().bottom + 18);
    let below = 24;
    if (TABLET(window.innerWidth) && !zb.hidden) {
      const room = window.innerHeight - zb.getBoundingClientRect().top + 14;
      // Keep the bar only if the whole card still fits above it.
      if (window.innerHeight - top - room >= Math.min(card.scrollHeight, 460)) below = room;
      else document.body.classList.add('card-hides-zoom');
    }
    card.style.top = `${top}px`;
    card.style.maxHeight = `calc(100% - ${top + below}px)`;
  }
  centreForCard();
}
// Move the globe so the selected item sits in the middle of the space the card leaves free: left
// of the card on wide screens, above the card (a sheet at the bottom) on phones.
function centreForCard() {
  if (card.hidden) { globe.setOffset(0, 0); return; }
  const r = card.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
  if (W <= 640) {
    const head = $('#sponsor').hidden ? $('#topbar').getBoundingClientRect().bottom : $('#sponsor').getBoundingClientRect().bottom;
    globe.setOffset(0, Math.min(0, (head + r.top) / 2 - (H / 2 - 10)));
  } else globe.setOffset(Math.min(0, r.left / 2 - W / 2), 0);
}
window.addEventListener('resize', () => { if (!card.hidden) placeCard(); });
function closeCard() {
  card.hidden = true;
  state.selected = null;
  satSelected = null;
  document.body.classList.remove('card-hides-zoom');
  globe.setOffset(0, 0);
  globe.render();
}
function focusCompany(c) {
  if (!matches(c)) { state.status = new Set(ALL_STATUS); setSectors(ALL); }
  selectCompany(c);
  globe.flyTo(c);
}
$('#card-close').addEventListener('click', closeCard);

// The card of a satellite: where it is now, updated every second while open.
const latLon = (v, pos, neg) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;
function ageText(ms) {
  const h = ms / 3600e3;
  return h < 48 ? `${h.toFixed(1)} hours` : `${(h / 24).toFixed(1)} days`;
}
function satFacts(s) {
  const dl = el('dl', 'facts');
  dl.id = 'sat-facts';
  const row = (k, v) => { dl.append(el('dt', null, k), el('dd', null, v)); };
  const p = s.pos;
  if (!p) row('Position', 'Cannot be computed from these orbital elements');
  else {
    row('Latitude', latLon(p.lat, 'N', 'S'));
    row('Longitude', latLon(p.lon, 'E', 'W'));
    row('Altitude', `${fmt.format(Math.round(p.alt))} km`);
    row('Speed', `${fmt.format(Math.round(p.speed / 10) * 10)} km/h (orbital)`);
  }
  const age = +now() - s.epoch;
  row('TLE epoch', `${new Date(s.epoch).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  row('TLE age', `${ageText(Math.abs(age))}${age < 0 ? ' in the future' : ''}`);
  return dl;
}
function renderSatCard(s) {
  cardBody.replaceChildren();
  const type = el('div', 'type');
  type.append(dot('#7dd3fc'), document.createTextNode('Satellite'));
  const h = el('h2', null, s.name);
  h.id = 'card-title';
  const note = el('p', 'source', 'Position computed on your device with SGP4 (satellite.js) from the two-line element set (TLE) published by CelesTrak and saved when this page was built. ' +
    'Accuracy drops as the TLE ages: within a few km when fresh, tens of km or more after a week or two (the station also fires its engines now and then). ' +
    'The track shows one orbit behind (faint) and one ahead (dashed).');
  cardBody.append(type, h, satFacts(s), note);
}
function selectSatellite(s) {
  state.selected = null;
  renderSatCard(s);
  satSelected = s;
  card.hidden = false;
  placeCard();
  card.scrollTop = 0;
  globe.render();
}
function refreshSatCard() {
  if (!satSelected || card.hidden) return;
  const old = $('#sat-facts');
  if (old) old.replaceWith(satFacts(satSelected));
}

/* ================================================================== */
/* Live layers: day and night, satellites (only if the kind asks)      */
/* ================================================================== */
// The clock: the device's time, or (for tests only) a start time from the link, #t=2026-06-21T12:00Z,
// from which the clock then runs on.
const clock = { offset: 0 };
const now = () => new Date(Date.now() + clock.offset);
function readClock() {
  if (!DAYLIGHT && !SATS_ON) return false;
  let t = null;
  try { t = new URLSearchParams(location.hash.slice(1)).get('t'); } catch { /* no clock in the link */ }
  const ms = t ? Date.parse(t) : NaN;
  const offset = Number.isFinite(ms) ? ms - Date.now() : 0;
  if (Math.abs(offset - clock.offset) < 1000) return false;
  clock.offset = offset;
  return true;
}
// The subsolar point (src/sun.js), recomputed every minute: the GPU shades the night side from it,
// and the 2D layers draw the terminator (a great circle 90° from the subsolar point) and, where the
// vector map shows (zoomed in), the night side in steps through twilight (Sun 0°, 3° and 6° below the horizon).
const daylight = { sub: null, vec: null, line: null, night: [] };
function updateSun() {
  if (!DAYLIGHT) return;
  const p = subsolarPoint(now());
  const anti = [norm180(p.lon + 180), -p.lat];
  daylight.sub = p;
  daylight.vec = sunVector(p);
  // Stroked as a line: a clipped polygon would also outline the edge of the globe.
  daylight.line = { type: 'LineString', coordinates: geoCircle().center([p.lon, p.lat]).radius(90).precision(1.5)().coordinates[0] };
  daylight.night = [89.9, 87, 84].map((r) => geoCircle().center(anti).radius(r).precision(1.5)());
}
// Satellites: positions from their two-line elements with SGP4, every second; the ground track one
// orbit behind and one ahead, recomputed every 30 s (points every 30 s, about 2° apart).
const TRACK_STEP = 30e3;
const satellites = SATS_ON ? KIND.satellites.map((s) => {
  const rec = SGP4.twoline2satrec(s.tle1, s.tle2);
  return { name: s.name, rec, epoch: (rec.jdsatepoch - 2440587.5) * 86400000, period: (2 * Math.PI) / rec.no * 60e3, pos: null, track: [], trackAt: -Infinity };
}).filter((s) => !s.rec.error && s.rec.no > 0) : [];
function satAt(s, date) {
  let pv;
  try { pv = SGP4.propagate(s.rec, date); } catch { return null; }
  if (!pv || !pv.position || typeof pv.position !== 'object') return null;
  const g = SGP4.eciToGeodetic(pv.position, SGP4.gstime(date));
  const v = pv.velocity;
  return { lat: g.latitude / DEG, lon: norm180(g.longitude / DEG), alt: g.height, speed: Math.hypot(v.x, v.y, v.z) * 3600, t: +date };
}
function updateSatellites(force) {
  const t = +now();
  for (const s of satellites) {
    s.pos = satAt(s, new Date(t));
    if (force || Math.abs(t - s.trackAt) >= TRACK_STEP) {
      const span = s.period + TRACK_STEP * 2;
      s.track = [];
      for (let u = Math.ceil((t - span) / TRACK_STEP) * TRACK_STEP; u <= t + span; u += TRACK_STEP) {
        const p = satAt(s, new Date(u));
        if (p) s.track.push(p);
      }
      s.trackAt = t;
    }
  }
}
let satSelected = null;

/* ================================================================== */
/* Globe                                                               */
/* ================================================================== */
/* ---------- Zoom bar: + on top, − below, a track with a handle you can drag ---------- */
const zoomBar = (() => {
  const K_MIN = 0.8;
  const bar = $('#zoombar'), track = $('#zoom-track'), thumb = $('#zoom-thumb');
  const frac = (k) => Math.log(k / K_MIN) / Math.log(K_MAX / K_MIN);        // 0 = far, 1 = deepest
  const kAt = (f) => K_MIN * Math.pow(K_MAX / K_MIN, Math.max(0, Math.min(1, f)));
  let last = -1, api = null;
  function update(k) {
    const f = Math.round(frac(k) * 1000) / 1000;
    if (f === last) return;
    last = f;
    thumb.style.top = `${(1 - f) * 100}%`;
    track.style.setProperty('--fill', `${f * 100}%`);
    track.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    $('#zoom-in').disabled = f >= 1;
    $('#zoom-out').disabled = f <= 0;
  }
  function bind(g) {
    api = g;
    $('#zoom-in').addEventListener('click', () => api.zoomTo(api.getK() * 2));
    $('#zoom-out').addEventListener('click', () => api.zoomTo(api.getK() / 2));
    const fromPointer = (ev) => {
      const r = track.getBoundingClientRect();
      api.setK(kAt(1 - (ev.clientY - r.top) / r.height));
    };
    track.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      track.setPointerCapture(ev.pointerId);
      fromPointer(ev);
      const move = (e) => fromPointer(e);
      const up = () => { track.removeEventListener('pointermove', move); track.removeEventListener('pointerup', up); track.removeEventListener('pointercancel', up); };
      track.addEventListener('pointermove', move);
      track.addEventListener('pointerup', up);
      track.addEventListener('pointercancel', up);
    });
    track.addEventListener('keydown', (ev) => {
      const step = { ArrowUp: 1.5, ArrowRight: 1.5, PageUp: 4, ArrowDown: 1 / 1.5, ArrowLeft: 1 / 1.5, PageDown: 1 / 4 }[ev.key];
      if (ev.key === 'Home') api.zoomTo(K_MIN);
      else if (ev.key === 'End') api.zoomTo(K_MAX);
      else if (step) api.zoomTo(api.getK() * step, 200);
      else return;
      ev.preventDefault();
    });
    bar.hidden = false;
  }
  return { update, bind };
})();

const globe = (() => {
  const stage = $('#stage');
  const overlay = $('#overlay');
  const ctx = overlay.getContext('2d');
  const projection = geoOrthographic().clipAngle(90).precision(0.4);
  const path = geoPath(projection, ctx);
  // Sharp vector map under the WebGL canvas, shown when zoomed in (the photo is too coarse there).
  const landCanvas = $('#land'), lctx = landCanvas.getContext('2d');
  const lpath = geoPath(projection, lctx);
  const PHOTO_FROM = 4, PHOTO_TO = 9; // zoom range over which the photo fades into the vector map
  let landShown = false;
  // off: how far the globe's centre is moved from the middle of the screen (CSS px), so that what
  // the card is about sits in the space the card leaves free.
  const G = { w: 0, h: 0, dpr: 1, base: 200, k: 1, rot: [-10, -25, 0], auto: !reducedMotion, prevT: null, off: [0, 0] };
  const earth = createEarthRenderer($('#earth'), readJson('earth-texture'), () => schedule());
  const gpuDots = earth.ok && earth.points;

  // Upload every company once; filters only change a visibility flag per dot.
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  if (gpuDots) {
    const n = drawOrder.length;
    const ll = new Float32Array(n * 2), minR = new Float32Array(n), worldR = new Float32Array(n), color = new Uint8Array(n * 3);
    drawOrder.forEach((c, i) => {
      ll[i * 2] = c.dlon * DEG; ll[i * 2 + 1] = c.dlat * DEG;
      minR[i] = c.mr;
      worldR[i] = c.wr * DEG;
      color.set(hex(c.sectorInfo.color), i * 3);
    });
    earth.setPoints(ll, minR, worldR, color);
  }
  const vis = new Float32Array(drawOrder.length).fill(1);
  function filtersChanged() {
    for (const c of drawOrder) vis[c.slot] = matches(c) ? 1 : 0;
    earth.setVisible(vis);
    schedule();
  }

  // Bubble radius on screen (CSS px): its true size on the Earth, but never smaller than c.mr.
  const screenFactor = () => Math.max(0.85, Math.min(1.25, G.base / 380));
  const radiusPx = (c) => Math.max(c.mr * screenFactor(), c.wr * DEG * cam.R);

  /* ---------- Projection shared by hit-testing and labels (same maths as the GPU) ---------- */
  let cam = { cx: 0, cy: 0, R: 1, cl: 1, sl: 0, cp: 1, sp: 0 };
  function setCamera(cx, cy, R) {
    const l = G.rot[0] * DEG, p = G.rot[1] * DEG;
    cam = { cx, cy, R, l, cp: Math.cos(p), sp: Math.sin(p) };
  }
  // Screen position of a company's dot, or null if it is on the far side.
  function project(c) {
    const lam = c.dlon * DEG + cam.l, phi = c.dlat * DEG;
    const cf = Math.cos(phi);
    const x = cf * Math.cos(lam), y = cf * Math.sin(lam), z = Math.sin(phi);
    const D = x * cam.cp - z * cam.sp;
    if (D < 0.02) return null;
    return { x: cam.cx + cam.R * y, y: cam.cy - cam.R * (z * cam.cp + x * cam.sp), D };
  }

  /* ---------- Interaction ---------- */
  const zoomer = d3zoom()
    .scaleExtent([0.8, K_MAX])
    .on('start', () => { G.auto = false; stopFly(); hideTip(); document.body.classList.add('touched'); })
    .on('zoom', (ev) => {
      const t = ev.transform;
      const prev = G.prevT || zoomIdentity;
      if (Math.abs(t.k - prev.k) > 1e-6) {
        G.k = t.k;
      } else {
        const degPerPx = 180 / Math.PI / (G.base * G.k);
        G.rot[0] += (t.x - prev.x) * degPerPx;
        G.rot[1] = Math.max(-89, Math.min(89, G.rot[1] - (t.y - prev.y) * degPerPx));
      }
      G.prevT = t;
      schedule();
    });
  // d3-zoom cancels mousedown, so a click on the map would not clear a text selection by itself.
  overlay.addEventListener('pointerdown', () => {
    const sel = window.getSelection?.();
    if (sel && !sel.isCollapsed) sel.removeAllRanges();
  });
  const overlaySel = select(overlay);
  overlaySel.call(zoomer);
  function syncZoom() {
    const t = zoomIdentity.scale(G.k);
    overlay.__zoom = t;
    G.prevT = t;
  }

  function hitTest(clientX, clientY) {
    const r = overlay.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const pad = coarsePointer ? 9 : 4;
    let best = null, bestSlot = -1;
    for (const c of visible) {
      const p = project(c);
      if (!p) continue;
      const rr = radiusPx(c) + pad;
      const dx = p.x - x, dy = p.y - y;
      // The dot drawn last (on top) wins.
      if (dx * dx + dy * dy <= rr * rr && c.slot > bestSlot) { best = c; bestSlot = c.slot; }
    }
    return best;
  }
  let moveFrame = 0;
  overlay.addEventListener('pointermove', (ev) => {
    if (ev.buttons || ev.pointerType === 'touch') return;
    const { clientX, clientY } = ev;
    cancelAnimationFrame(moveFrame);
    moveFrame = requestAnimationFrame(() => {
      const s = satHit(clientX, clientY);
      if (s) {
        overlay.style.cursor = 'pointer';
        tip.replaceChildren(el('strong', null, s.name), el('span', 'tip-meta', s.pos ? `${fmt.format(Math.round(s.pos.alt))} km up · click for details` : 'Satellite'));
        tip.hidden = false;
        tip.style.transform = `translate(${Math.max(8, Math.min(clientX + 14, window.innerWidth - tip.offsetWidth - 8))}px, ${Math.max(8, clientY + 14)}px)`;
        if (hover) { hover = null; schedule(); }
        return;
      }
      const c = hitTest(clientX, clientY);
      overlay.style.cursor = c ? 'pointer' : '';
      if (c) showTip(clientX, clientY, c); else hideTip();
      if (hover !== c) { hover = c; schedule(); }
    });
  });
  let hover = null;
  overlay.addEventListener('pointerleave', () => { hideTip(); hover = null; schedule(); });
  overlay.addEventListener('click', (ev) => {
    G.auto = false;
    hideTip();
    const s = satHit(ev.clientX, ev.clientY);
    if (s) { selectSatellite(s); return; }
    const c = hitTest(ev.clientX, ev.clientY);
    if (c) selectCompany(c);
    else if (state.selected) closeCard();
  });

  /* ---------- Rendering ---------- */
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    G.w = r.width;
    G.h = r.height;
    G.dpr = Math.min(2, window.devicePixelRatio || 1);
    G.base = Math.max(120, Math.min(G.w, G.h) * 0.42);
    overlay.width = Math.round(G.w * G.dpr);
    overlay.height = Math.round(G.h * G.dpr);
    landCanvas.width = overlay.width;
    landCanvas.height = overlay.height;
    landShown = true;
    earth.resize(G.w, G.h, G.dpr);
    measureCache.clear();
    render();
  }
  const measureCache = new Map();
  function measure(text, font) {
    const key = font + '|' + text;
    let w = measureCache.get(key);
    if (w == null) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      if (measureCache.size > 6000) measureCache.clear();
      measureCache.set(key, w);
    }
    return w;
  }

  let labelled = [];
  function render() {
    if (!G.w) return;
    zoomBar.update(G.k);
    const cx = G.w / 2 + G.off[0], cy = G.h / 2 + (G.w < 700 ? -10 : 10) + G.off[1], R = G.base * G.k;
    projection.translate([cx, cy]).scale(R).rotate(G.rot);
    setCamera(cx, cy, R);
    const t = Math.min(1, Math.max(0, (Math.log(G.k) - Math.log(PHOTO_FROM)) / (Math.log(PHOTO_TO) - Math.log(PHOTO_FROM))));
    // Other bodies have no vector map underneath, so their photo never fades.
    const photo = earth.ok && IS_EARTH ? 1 - t * t * (3 - 2 * t) : 1;
    projection.clipExtent([[-2, -2], [G.w + 2, G.h + 2]]);
    const bigFrom = earth.draw(cx, cy, R, G.rot, G.k, screenFactor(), photo) ?? Infinity;
    const vl0 = -G.rot[0] * DEG, vp0 = -G.rot[1] * DEG;
    drawLand(photo, [Math.cos(vp0) * Math.cos(vl0), Math.cos(vp0) * Math.sin(vl0), Math.sin(vp0)], cx, cy, R);

    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.clearRect(0, 0, G.w, G.h);
    if (!earth.ok) drawFallbackEarth(R);

    // Country borders: faint, detailed outlines once zoomed in (only the visible pieces).
    const detailed = G.k >= 3;
    const reach = Math.max(Math.hypot(cx, cy), Math.hypot(G.w - cx, cy), Math.hypot(cx, G.h - cy), Math.hypot(G.w - cx, G.h - cy));
    const cone = reach >= R ? Math.PI / 2 : Math.asin(reach / R);
    const vl = -G.rot[0] * DEG, vp = -G.rot[1] * DEG;
    const V = [Math.cos(vp) * Math.cos(vl), Math.cos(vp) * Math.sin(vl), Math.sin(vp)];
    const visibleLines = (chunks) => ({
      type: 'MultiLineString',
      coordinates: chunks.filter((c) => Math.acos(Math.max(-1, Math.min(1, c.x * V[0] + c.y * V[1] + c.z * V[2]))) <= cone + c.rad + 0.01).map((c) => c.pts)
    });
    if (IS_EARTH) {
      ctx.beginPath();
      path(detailed ? visibleLines(DETAIL.borders50) : WORLD.borders110);
      ctx.lineWidth = detailed ? 0.8 : 0.6;
      ctx.strokeStyle = 'rgba(210,225,255,0.28)';
      ctx.stroke();
    }
    if (IS_EARTH && detailed && WORLD.coast50) {
      ctx.beginPath();
      path(visibleLines(DETAIL.coast50));
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = 'rgba(160,200,255,0.22)';
      ctx.stroke();
    }

    if (DAYLIGHT) drawTerminator();
    labelled = drawLabels(R, V, gpuDots ? bigFrom : 0);
    drawRings();
    if (SATS_ON) drawSatellites();
  }

  // The line between day and night, and a small sun where it is overhead.
  function drawTerminator() {
    if (!daylight.line) return;
    ctx.beginPath();
    path(daylight.line);
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(253,224,71,0.6)';
    ctx.stroke();
    const p = project({ dlon: daylight.sub.lon, dlat: daylight.sub.lat });
    if (!p) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#fde047';
    ctx.shadowColor = '#fde047';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  // The night side on the 2D layers (the GPU shades it on the photo).
  function fillNight(c2d, pathFn, alpha) {
    if (!DAYLIGHT || !daylight.night.length) return;
    c2d.fillStyle = `rgba(0,0,0,${alpha})`;
    for (const geo of daylight.night) { c2d.beginPath(); pathFn(geo); c2d.fill(); }
  }

  // Satellites: the ground track (one orbit behind, faint; one ahead, dashed) and a marker at the
  // point under the satellite now.
  const satScreen = (s) => (s.pos ? project({ dlon: s.pos.lon, dlat: s.pos.lat }) : null);
  function drawSatellites() {
    for (const s of satellites) {
      if (!s.pos) continue;
      const t = s.pos.t, cur = [s.pos.lon, s.pos.lat];
      const pts = s.track.filter((p) => Math.abs(p.t - t) <= s.period);
      const behind = [...pts.filter((p) => p.t < t).map((p) => [p.lon, p.lat]), cur];
      const ahead = [cur, ...pts.filter((p) => p.t > t).map((p) => [p.lon, p.lat])];
      const on = satSelected === s;
      ctx.lineWidth = on ? 1.8 : 1.3;
      ctx.beginPath();
      path({ type: 'LineString', coordinates: behind });
      ctx.strokeStyle = 'rgba(125,211,252,0.35)';
      ctx.stroke();
      ctx.beginPath();
      path({ type: 'LineString', coordinates: ahead });
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(125,211,252,0.85)';
      ctx.stroke();
      ctx.setLineDash([]);
      const p = satScreen(s);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#e0f2fe';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = 16;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = on ? 2.2 : 1.5;
      ctx.strokeStyle = on ? '#ffffff' : '#0284c7';
      ctx.stroke();
      // Solar panels: a bar across the marker.
      ctx.beginPath();
      ctx.moveTo(p.x - 11, p.y); ctx.lineTo(p.x + 11, p.y);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#7dd3fc';
      ctx.stroke();
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      const label = s.name === 'International Space Station' ? 'ISS' : s.name;
      ctx.strokeText(label, p.x + 13, p.y - 9);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillText(label, p.x + 13, p.y - 9);
      ctx.textAlign = 'center';
    }
  }
  function satHit(clientX, clientY) {
    if (!SATS_ON) return null;
    const r = overlay.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const pad = coarsePointer ? 18 : 12;
    for (const s of satellites) {
      const p = satScreen(s);
      if (p && (p.x - x) ** 2 + (p.y - y) ** 2 <= pad * pad) return s;
    }
    return null;
  }

  // The vector map: dark ocean disc and land, only drawn while the photo is not fully opaque.
  // Points are projected directly, like the bubbles (see project()), instead of through d3's
  // clipping, which is far too slow for the large polygons. This is drawn only from zoom 4 on, when
  // the edge of the globe is off screen, so points on the far side are simply pushed onto the edge.
  function drawLand(photo, V, cx, cy, R) {
    if (photo >= 0.999) {
      if (landShown) { lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, landCanvas.width, landCanvas.height); landShown = false; }
      return;
    }
    landShown = true;
    lctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    lctx.clearRect(0, 0, G.w, G.h);
    lctx.beginPath();
    lctx.arc(cx, cy, R, 0, Math.PI * 2);
    lctx.fillStyle = '#060b16';
    lctx.fill();
    const reach = Math.max(Math.hypot(cx, cy), Math.hypot(G.w - cx, cy), Math.hypot(cx, G.h - cy), Math.hypot(G.w - cx, G.h - cy));
    const cone = reach >= R ? Math.PI / 2 : Math.asin(reach / R);
    const cl = Math.cos(cam.l), sl = Math.sin(cam.l), cp = cam.cp, sp = cam.sp;
    lctx.beginPath();
    for (const p of DETAIL.land50) {
      if (Math.acos(Math.max(-1, Math.min(1, p.x * V[0] + p.y * V[1] + p.z * V[2]))) > cone + p.rad + 0.01) continue;
      for (const ring of p.rings) {
        let lx = 1e9, ly = 1e9;
        for (let i = 0; i < ring.length; i += 3) {
          const x0 = ring[i], y0 = ring[i + 1], z = ring[i + 2];
          const x = x0 * cl - y0 * sl, y = x0 * sl + y0 * cl;
          let sx = y, sy = z * cp + x * sp;
          if (x * cp - z * sp < 0) { const n = Math.hypot(sx, sy) || 1; sx /= n; sy /= n; }
          sx = cx + R * sx; sy = cy - R * sy;
          if (i === 0) lctx.moveTo(sx, sy);
          else if (Math.abs(sx - lx) + Math.abs(sy - ly) < 0.5) continue; // same pixel
          else lctx.lineTo(sx, sy);
          lx = sx; ly = sy;
        }
        lctx.closePath();
      }
    }
    lctx.fillStyle = '#1a1f27';
    lctx.fill();
    fillNight(lctx, lpath, 0.2);
  }

  // Without WebGL: a flat dark disc and canvas dots (slower, same look).
  function drawFallbackEarth(R) {
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = '#0a1a33';
    ctx.fill();
    if (!IS_EARTH) return;
    ctx.beginPath();
    path(WORLD.land110);
    ctx.fillStyle = '#1d2b3f';
    ctx.fill();
    fillNight(ctx, path, 0.2);
  }


  // Rings: selected (white), hovered (thin) and today's sponsor (gold).
  function drawRings() {
    const ring = (c, color, width, extra) => {
      if (!c || !matches(c)) return;
      const p = project(c);
      if (!p) return;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusPx(c) + extra, 0, Math.PI * 2);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;
    };
    if (sponsor?.company && sponsor.company !== state.selected) ring(sponsor.company, '#fbbf24', 2, 5);
    if (hover && hover !== state.selected) ring(hover, 'rgba(255,255,255,.7)', 1.2, 3);
    ring(state.selected, '#ffffff', 2.2, 5);
  }

  // UI that floats over the globe; labels keep out from under it.
  function uiBoxes() {
    const base = overlay.getBoundingClientRect();
    return ['#topbar h1', '#search-form', '#search-results', '#filters', '#sponsor', '#card', '#zoombar', '#support'].map((q) => $(q))
      .filter((n) => n && !n.hidden && n.offsetParent)
      .map((n) => { const b = n.getBoundingClientRect(); return { x: b.left - base.left, y: b.top - base.top, w: b.width, h: b.height }; });
  }

  // Country names first, then the bubbles too big for the GPU (or all of them without WebGL),
  // then company names written inside every bubble that is big enough to hold one.
  // Dark text on light bubble colours, white on dark ones.
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
  const LIGHT = new Set(SECTORS.filter((s) => lum(s.color) > 0.6).map((s) => s.key));
  function drawLabels(R, V, bigFrom) {
    const placed = uiBoxes();
    const fits = (r) => {
      if (r.x < 4 || r.y < 4 || r.x + r.w > G.w - 4 || r.y + r.h > G.h - 4) return false;
      for (const q of placed) if (r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y) return false;
      return true;
    };
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    // Bubbles big enough for a name keep country names off them.
    const named = [];
    for (const c of drawOrder) {
      if (!vis[c.slot]) continue;
      const r = radiusPx(c);
      if (r < NAME_R) continue;
      const p = project(c);
      if (p && p.x > -r && p.y > -r && p.x < G.w + r && p.y < G.h + r) named.push({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r });
    }
    const clearOfBubbles = (b) => !named.some((q) => b.x < q.x + q.w && b.x + b.w > q.x && b.y < q.y + q.h && b.y + b.h > q.y);
    // Country names.
    let nCountries = 0;
    for (const [name, lon, lat, area] of WORLD.labels || []) {
      const size = Math.sqrt(area) * R;
      if (size < 36) continue;
      const a = lat * DEG, b = lon * DEG;
      if (Math.cos(a) * Math.cos(b) * V[0] + Math.cos(a) * Math.sin(b) * V[1] + Math.sin(a) * V[2] < 0.25) continue;
      const p = projection([lon, lat]);
      if (!p) continue;
      const fs = Math.max(9, Math.min(15, size / 9));
      const text = name.toUpperCase();
      const font = `600 ${fs.toFixed(1)}px system-ui, sans-serif`;
      const w = measure(text, font) + text.length * 0.12 * fs;
      const box = { x: p[0] - w / 2, y: p[1] - fs / 2, w, h: fs };
      if (!fits(box) || !clearOfBubbles(box)) continue;
      placed.push(box);
      ctx.font = font;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,.6)';
      ctx.strokeText(text, p[0], p[1]);
      ctx.fillStyle = 'rgba(203,213,225,.5)';
      ctx.fillText(text, p[0], p[1]);
      if (++nCountries > 70) break;
    }

    // Bubbles on screen, in draw order (big first).
    const onScreen = [];
    for (const c of drawOrder) {
      if (!vis[c.slot]) continue;
      const r = radiusPx(c);
      if (r < NAME_R && r < bigFrom) continue;
      const p = project(c);
      if (!p || p.x < -r || p.y < -r || p.x > G.w + r || p.y > G.h + r) continue;
      onScreen.push({ c, p, r });
    }
    for (const { c, p, r } of onScreen) {
      if (r < bigFrom) continue;
      const fade = Math.min(1, p.D * 10);
      ctx.globalAlpha = fade;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = c.sectorInfo.color;
      ctx.shadowColor = c.sectorInfo.color;
      ctx.shadowBlur = Math.min(40, r * 0.6);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    // Names inside bubbles, sized to fit (two lines for long names in big bubbles).
    const out = [];
    const ui = uiBoxes();
    for (const { c, p, r } of onScreen) {
      if (r < NAME_R) continue;
      if (ui.some((q) => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h)) continue;
      const dark = LIGHT.has(c.sector);
      const w1 = measure(c.name, '600 10px system-ui, sans-serif') / 10; // width per 1px of font
      let lines = [c.name], fs = Math.min(r * 0.42, (r * 1.7) / w1);
      if (fs < r * 0.3 && r > 16 && c.name.includes(' ')) {
        // Split into two lines at the space nearest the middle.
        const mid = c.name.length / 2;
        let cut = -1;
        for (let i = 0; i < c.name.length; i++) if (c.name[i] === ' ' && (cut < 0 || Math.abs(i - mid) < Math.abs(cut - mid))) cut = i;
        lines = [c.name.slice(0, cut), c.name.slice(cut + 1)];
        const wl = Math.max(...lines.map((l) => measure(l, '600 10px system-ui, sans-serif') / 10));
        fs = Math.min(r * 0.34, (r * 1.6) / wl);
      }
      if (fs < 7 && r >= 18) {
        // Still too long: one line, shortened with an ellipsis.
        fs = Math.max(7, r * 0.3);
        let t = c.name;
        const maxW = r * 1.7;
        while (t.length > 3 && measure(t + '…', `600 ${fs.toFixed(1)}px system-ui, sans-serif`) > maxW) t = t.slice(0, -1);
        lines = [t.trimEnd() + '…'];
      }
      if (fs < 6.5) continue;
      ctx.font = `600 ${fs.toFixed(1)}px system-ui, sans-serif`;
      ctx.globalAlpha = Math.min(1, (r - NAME_R) / 6 + 0.35) * Math.min(1, p.D * 10);
      ctx.fillStyle = dark ? 'rgba(8,12,24,.92)' : '#ffffff';
      const lh = fs * 1.1;
      lines.forEach((l, i) => ctx.fillText(l, p.x, p.y + (i - (lines.length - 1) / 2) * lh));
      out.push(c.name);
    }
    ctx.globalAlpha = 1;
    return out;
  }

  /* ---------- Camera ---------- */
  let fly = 0;
  function stopFly() { cancelAnimationFrame(fly); fly = 0; }
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function animate(r1, k1, duration, done) {
    stopFly();
    const r0 = G.rot.slice(), k0 = G.k;
    const dl = ((r1[0] - r0[0] + 540) % 360) - 180;
    const hop = Math.min(0.45, Math.abs(dl) / 400 + Math.abs(r1[1] - r0[1]) / 300);
    const t0 = performance.now();
    const step = (now) => {
      const t = reducedMotion ? 1 : Math.min(1, (now - t0) / duration);
      const e = ease(t);
      G.rot = [r0[0] + dl * e, r0[1] + (r1[1] - r0[1]) * e, 0];
      // Pull back a little mid-flight on long trips, like a camera arc.
      G.k = Math.exp(Math.log(k0) + (Math.log(k1) - Math.log(k0)) * e) * (1 - hop * Math.sin(Math.PI * e));
      syncZoom();
      render();
      if (t < 1) fly = requestAnimationFrame(step);
      else { fly = 0; if (done) done(); }
    };
    fly = requestAnimationFrame(step);
  }
  // Slide the globe's centre to (x, y) CSS px from the middle of the screen.
  let slide = 0;
  function setOffset(x, y) {
    cancelAnimationFrame(slide);
    const o0 = G.off.slice(), t0 = performance.now();
    if (Math.abs(x - o0[0]) < 1 && Math.abs(y - o0[1]) < 1) return;
    const step = (now) => {
      const t = reducedMotion ? 1 : Math.min(1, (now - t0) / 450), e = ease(t);
      G.off = [o0[0] + (x - o0[0]) * e, o0[1] + (y - o0[1]) * e];
      render();
      if (t < 1) slide = requestAnimationFrame(step);
    };
    slide = requestAnimationFrame(step);
  }
  function flyToPoint(lon, lat, k) { G.auto = false; animate([-lon, -lat], Math.min(K_MAX, k), 1300); }
  // Zoom in far enough for the company's name to show inside its bubble.
  const nameZoom = (c) => Math.min(K_MAX, Math.max(6, (NAME_R * 2.6) / (c.wr * DEG * G.base)));
  // Zoom in or out around the centre of the screen, smoothly (zoom bar buttons and keys).
  function zoomTo(k, duration = 380) {
    G.auto = false;
    animate(G.rot.slice(), Math.max(0.8, Math.min(K_MAX, k)), duration);
  }
  function flyTo(c, k) { flyToPoint(c.dlon, c.dlat, k ?? Math.max(G.k, nameZoom(c))); }

  // Slow auto-rotation until the user interacts.
  let last = performance.now();
  const spin = (now) => {
    const dt = Math.min(64, now - last);
    last = now;
    if (G.auto && !fly && !document.hidden) { G.rot[0] += dt * 0.004; render(); }
    requestAnimationFrame(spin);
  };
  requestAnimationFrame(spin);

  new ResizeObserver(resize).observe(stage);
  zoomBar.bind({ zoomTo, setK: (k) => { G.auto = false; stopFly(); G.k = k; syncZoom(); render(); }, getK: () => G.k });
  return { zoomTo, resize, setOffset, render: schedule, renderNow: render, filtersChanged, flyTo, flyToPoint, project, hitTest, satHit, satScreen, G, earth, gpuDots, labels: () => labelled, radiusPx, nameZoom };
})();

/* ================================================================== */
/* Sponsor of the day                                                  */
/* ================================================================== */
function buildSponsorBanner() {
  renderSponsor($('#sponsor'), $('#sponsor-body'), SPONSORS, KIND.key, sponsor, sponsor?.company ? () => focusCompany(sponsor.company) : null);
}
renderSupport($('#support'), SPONSORS);
startAnalytics(SPONSORS.analytics);

/* ================================================================== */
/* Search                                                              */
/* ================================================================== */
const searchInput = $('#search');
const results = $('#search-results');
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/gi, 'o').replace(/æ/gi, 'ae').toLowerCase();
companies.forEach((c) => { c._key = norm(c.name); });
let hits = [];
let active = -1;
function runSearch() {
  const q = norm(searchInput.value.trim());
  results.replaceChildren();
  active = -1;
  hits = [];
  if (!q) { results.hidden = true; searchInput.setAttribute('aria-expanded', 'false'); return; }
  const starts = [], contains = [];
  for (const c of companies) {
    if (c._key.startsWith(q)) starts.push(c);
    else if (c._key.includes(q)) contains.push(c);
  }
  const byImp = (a, b) => b.importance - a.importance;
  hits = [...starts.sort(byImp), ...contains.sort(byImp)].slice(0, 8);
  if (!hits.length) results.append(el('li', 'none', `No ${KIND.noun.one} found`));
  hits.forEach((c, i) => {
    const li = el('li');
    li.id = `result-${i}`;
    li.setAttribute('role', 'option');
    li.append(dot(c.sectorInfo.color), el('span', 'r-name', c.name), el('span', 'r-meta', KIND.searchMeta(c)));
    li.addEventListener('mousedown', (ev) => { ev.preventDefault(); choose(c); });
    results.append(li);
  });
  results.hidden = false;
  searchInput.setAttribute('aria-expanded', 'true');
}
function setActive(i) {
  const items = results.querySelectorAll('li[role=option]');
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach((li, j) => li.setAttribute('aria-selected', String(j === active)));
  searchInput.setAttribute('aria-activedescendant', items[active].id);
}
function choose(c) {
  searchInput.value = c.name;
  results.hidden = true;
  searchInput.setAttribute('aria-expanded', 'false');
  searchInput.blur();
  focusCompany(c);
}
let searchTimer;
searchInput.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 60); });
searchInput.addEventListener('focus', () => { if (searchInput.value) { searchInput.select(); runSearch(); } });
searchInput.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 120));
searchInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
  else if (ev.key === 'Enter') {
    ev.preventDefault();
    if (active < 0) { clearTimeout(searchTimer); runSearch(); }
    const c = hits[active >= 0 ? active : 0];
    if (c) choose(c);
  } else if (ev.key === 'Escape') { results.hidden = true; searchInput.blur(); }
});
$('#search-form').addEventListener('submit', (ev) => ev.preventDefault());
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !card.hidden && document.activeElement !== searchInput) closeCard();
});

/* ================================================================== */
/* Start                                                               */
/* ================================================================== */
readClock();
updateSun();
updateSatellites(true);
if (DAYLIGHT) {
  globe.earth.setSun(daylight.vec);
  setInterval(() => { updateSun(); globe.earth.setSun(daylight.vec); globe.render(); }, 60e3);
}
if (SATS_ON) setInterval(() => { updateSatellites(false); refreshSatCard(); globe.render(); }, 1000);
window.addEventListener('hashchange', () => {
  if (!readClock()) return;
  updateSun();
  globe.earth.setSun(daylight.vec);
  updateSatellites(true);
  refreshSatCard();
  globe.render();
});
buildChips();
buildStatus();
buildSponsorBanner();
applyFilters();
globe.resize();
document.body.classList.add('ready');
openFromLink();
window.addEventListener('hashchange', openFromLink);

// The home page links straight into a map: #type=tech (or tech,finance) shows only those types,
// #q=Toyota runs a search (and opens the only match, or lists the matches).
function openFromLink() {
  let p;
  try { p = new URLSearchParams(location.hash.slice(1)); } catch { return; }
  const types = (p.get('type') || '').split(',').filter((k) => ALL.includes(k));
  if (types.length) setSectors(types);
  const q = (p.get('q') || '').trim().slice(0, 100);
  if (!q) return;
  searchInput.value = q;
  runSearch();
  const exact = hits.filter((c) => c._key === norm(q));
  if (hits.length === 1 || exact.length === 1) choose(exact[0] || hits[0]);
  else if (hits.length) searchInput.focus({ preventScroll: true });
}

// Hooks for automated tests and debugging (read-only).
window.__companiesMap = Object.freeze({
  kind: KIND.key, state, companies, visible: () => visible, globe, focusCompany, selectCompany, setSectors, setStatus, sponsor,
  live: Object.freeze({
    body: BODY, daylight: DAYLIGHT, now,
    sun: () => (daylight.sub ? { ...daylight.sub } : null),
    satellites: () => satellites.map((s) => ({ name: s.name, epoch: s.epoch, period: s.period, track: s.track.length, ...(s.pos || {}) })),
    selectSatellite: (i) => satellites[i] && selectSatellite(satellites[i])
  })
});
