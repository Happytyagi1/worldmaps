// World Companies Map: application code.
// Bundled with only the d3 modules it needs into index.html by scripts/build.mjs.
//
// One glowing dot per company on a WebGL Earth (see earth-gl.js), coloured by type and sized by
// employees. Names appear only once you zoom in. A 2D canvas on top draws borders and labels.
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import { geoOrthographic, geoPath } from 'd3-geo';
import { packSiblings, packEnclose } from 'd3-hierarchy';
import { createEarthRenderer } from './earth-gl.js';

/* ================================================================== */
/* Constants                                                           */
/* ================================================================== */
const SECTORS = [
  { key: 'tech', name: 'Technology', short: 'Tech', color: '#22d3ee' },
  { key: 'finance', name: 'Finance', short: 'Finance', color: '#facc15' },
  { key: 'health', name: 'Healthcare', short: 'Health', color: '#f43f5e' },
  { key: 'energy', name: 'Energy, oil and utilities', short: 'Energy & oil', color: '#f97316' },
  { key: 'consumer', name: 'Consumer goods and retail', short: 'Retail & consumer', color: '#d946ef' },
  { key: 'industrial', name: 'Industrial and manufacturing', short: 'Industrial', color: '#2dd4bf' },
  { key: 'auto', name: 'Automotive and transport', short: 'Auto & transport', color: '#e2e8f0' },
  { key: 'media', name: 'Media and telecom', short: 'Media & telecom', color: '#6366f1' },
  { key: 'food', name: 'Food and agriculture', short: 'Food & agri', color: '#84cc16' },
  { key: 'materials', name: 'Materials and construction', short: 'Materials', color: '#c08457' },
  { key: 'other', name: 'Other', short: 'Other', color: '#94a3b8' }
];
const SECTOR_BY_KEY = new Map(SECTORS.map((s) => [s.key, s]));
const SECTOR_BY_NAME = new Map(SECTORS.map((s) => [s.name, s]));
const SIZE_LABEL = {
  Giant: '100,000 or more employees', Large: '10,000 to 99,999 employees', Medium: '1,000 to 9,999 employees',
  Small: 'under 1,000 employees', Unknown: 'employee count not known'
};
// Like internet-map.net, every company is a circle of fixed size on the Earth (c.wr, degrees):
// a small glowing dot from far away, a bubble with its name inside once you zoom in.
// c.mr (CSS px) keeps far-away dots visible.
// The more a company is worth, the bigger its bubble, on a smooth scale (radius in degrees):
// $1 million ≈ 0.015°, $1 billion ≈ 0.04°, $100 billion ≈ 0.08°, $3.9 trillion ≈ 0.15°.
// "value" is the market value, else net worth, else an estimate (see scripts/finance.mjs).
// Data without values falls back to employees.
const sizeBasis = (c) => (c.value > 0 ? Math.max(1e6, c.value) : c.employees ? c.employees * 1e5 : 5e6);
const worldRadius = (v) => 0.001845 * Math.pow(v, 0.1517);
const minRadius = (v) => Math.max(1.3, 1 + 0.55 * Math.log10(v / 1e5));
const GAP = 0.004;         // space between neighbouring bubbles (degrees)
const NAME_R = 12;         // names are written inside bubbles at least this big (px)

const K_MAX = 600;         // deepest zoom
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const fmt = new Intl.NumberFormat('en-US');
const DEG = Math.PI / 180;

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
function sizeFromEmployees(n) {
  if (n >= 100000) return 'Giant';
  if (n >= 10000) return 'Large';
  if (n >= 1000) return 'Medium';
  return 'Small';
}
function safeUrl(url, httpsOnly) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || (!httpsOnly && u.protocol === 'http:') ? u.href : null;
  } catch { return null; }
}

// The sponsor contact link: https:// or mailto: only.
function contactUrl(url) {
  if (typeof url === 'string' && /^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(url.trim())) return url.trim();
  return safeUrl(url, true);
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

// Company rows: {fields, dicts, rows} (compact; see scripts/build.mjs) or an array of objects.
const RAW = readJson('company-data');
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
  const employees = typeof c.employees === 'number' && c.employees > 0 ? c.employees : null;
  const sizeGroup = employees != null ? sizeFromEmployees(employees) : SIZE_LABEL[c.size] ? c.size : 'Unknown';
  companies.push({
    ...c,
    idx: companies.length,
    id: String(c.id ?? `row${i}`),
    sector: sector.key,
    sectorInfo: sector,
    employees,
    sizeGroup,
    city: c.city || 'Unknown',
    country: c.country || 'Unknown',
    url: safeUrl(c.website),
    importance: c.value > 0 ? c.value : employees ? employees * 1e5 : (c.wikipedia ? c.wikipedia * 3e7 : 3e6),
    children: [],
    parentObj: null
  });
});
const byId = new Map(companies.map((c) => [c.id, c]));
const byName = new Map();
companies.forEach((c) => { if (!byName.has(c.name)) byName.set(c.name, c); });
for (const c of companies) {
  const p = c.parent != null ? byId.get(String(c.parent)) || byName.get(c.parent) : null;
  if (p && p !== c) { c.parentObj = p; p.children.push(c); }
}
companies.forEach((c) => c.children.sort((a, b) => b.importance - a.importance));

companies.forEach((c) => { const v = sizeBasis(c); c.wr = worldRadius(v); c.mr = minRadius(v); });

// Bubble layout, so that no two bubbles overlap (at their true size):
// 1. Companies that share one HQ point (city-level coordinates) are packed side by side, largest
//    first, around that point (d3 packSiblings).
// 2. Each packed group, taken as its enclosing circle, is placed at its true location if that is
//    free, otherwise at the nearest free spot (searching outwards in rings). Larger groups first.
// Collisions are tested on the sphere (unit vectors, angles in radians) with a 3D grid.
{
  const byPoint = new Map();
  for (const c of companies) {
    const key = `${c.lat.toFixed(3)},${c.lon.toFixed(3)}`;
    if (!byPoint.has(key)) byPoint.set(key, []);
    byPoint.get(key).push(c);
  }
  const groups = [];
  for (const g of byPoint.values()) {
    const circles = g.map((c) => ({ c, r: c.wr + GAP / 2 }))
      .sort((x, y) => y.r - x.r || y.c.importance - x.c.importance);
    packSiblings(circles);
    const enc = packEnclose(circles);
    circles.forEach((o) => { o.x -= enc.x; o.y -= enc.y; });
    groups.push({ lat: g[0].lat, lon: g[0].lon, r: enc.r * DEG, circles });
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
      o.c.dlat = Math.max(-89.9, Math.min(89.9, lat + o.y));
      o.c.dlon = lon + o.x / k;
    }
  }
}
// Draw order: big bubbles first, so smaller ones on top stay visible and clickable.
const drawOrder = companies.slice().sort((a, b) => b.wr - a.wr || a.importance - b.importance);
drawOrder.forEach((c, i) => { c.slot = i; });

/* Sponsor (company of the day) ------------------------------------- */
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const sponsor = (() => {
  const list = Array.isArray(SPONSORS.schedule) ? SPONSORS.schedule : [];
  const s = list.find((x) => x && x.date === todayKey() && typeof x.name === 'string' && x.name.trim());
  if (!s) return null;
  const company = (s.companyId && byId.get(String(s.companyId))) || byName.get(s.name) || null;
  return {
    name: s.name.trim().slice(0, 80),
    tagline: typeof s.tagline === 'string' ? s.tagline.trim().slice(0, 140) : '',
    url: safeUrl(s.website, true) || (company?.url?.startsWith('https:') ? company.url : null),
    company
  };
})();

/* ================================================================== */
/* State                                                               */
/* ================================================================== */
const ALL = SECTORS.map((s) => s.key);
const state = { sectors: new Set(ALL), selected: null };
let visible = companies.slice();
const matches = (c) => state.sectors.has(c.sector);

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
  row.append(dot(c.sectorInfo.color), document.createTextNode(`${c.sectorInfo.short} · ${c.country}`));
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
    b.title = `${s.name}: ${fmt.format(n)} companies`;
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
function applyFilters() {
  visible = companies.filter(matches);
  const all = state.sectors.size === ALL.length;
  for (const [k, b] of chipButtons) {
    const on = k === '*' ? all : !all && state.sectors.has(k);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  countEl.textContent = all ? `${fmt.format(companies.length)} shown` : `${fmt.format(visible.length)} shown`;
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
  cardBody.replaceChildren();
  if (sponsor?.company === c) cardBody.append(el('div', 'sponsor-tag', '★ Company of the day · Sponsored'));
  const type = el('div', 'type');
  type.append(dot(c.sectorInfo.color), document.createTextNode(c.sectorInfo.name));
  const h = el('h2', null, c.name);
  h.id = 'card-title';
  cardBody.append(type, h);
  if (c.industry) cardBody.append(el('p', 'industry', c.industry));
  cardBody.append(el('p', 'desc', c.description || `${c.industry ? `${c.industry} company` : 'Company'} based in ${c.city === 'Unknown' ? c.country : `${c.city}, ${c.country}`}.`));
  const dl = el('dl', 'facts');
  const row = (k, v) => { dl.append(el('dt', null, k)); const dd = el('dd'); if (typeof v === 'string') dd.textContent = v; else dd.append(v); dl.append(dd); };
  row('Headquarters', c.city === 'Unknown' ? c.country : `${c.city}, ${c.country}`);
  row('Employees', c.employees == null ? 'Unknown' : `≈ ${fmt.format(c.employees)} (approximate${c.employeesYear ? `, ${c.employeesYear}` : ''})`);
  if (c.value > 0) {
    const how = {
      market: 'market value', equity: 'net worth (total equity)',
      'est-revenue': 'estimate from revenue', 'est-employees': 'estimate from employees', 'est-type': 'estimate: typical for its type'
    }[c.valueKind] || 'value';
    const v = el('span', null, `≈ ${money(c.value)}`);
    const note = el('span', c.valueKind?.startsWith('est') ? 'est' : 'muted', ` ${how}${c.valueYear && !c.valueKind?.startsWith('est-type') ? `, ${c.valueYear}` : ''}`);
    const box = el('span');
    box.append(v, note);
    row(c.valueKind?.startsWith('est') ? 'Value (estimate)' : 'Value', box);
  }
  if (c.revenue > 0) row('Revenue', `≈ ${money(c.revenue)}${c.revenueYear ? ` (${c.revenueYear})` : ''}`);
  row('Founded', c.founded ? String(c.founded) : 'Unknown');
  row('Listing', c.ownership === 'Public' ? 'Public (stock exchange)' : c.ownership === 'Private' ? 'Private' : 'Unknown');
  if (c.parentObj) row('Parent', companyLink(c.parentObj));
  if (c.children.length) {
    const box = el('div', 'related');
    c.children.slice(0, 6).forEach((x) => box.append(companyLink(x)));
    if (c.children.length > 6) box.append(el('span', 'muted', `and ${c.children.length - 6} more`));
    row(`Subsidiaries (${c.children.length})`, box);
  }
  cardBody.append(dl);
  if (c.url) {
    const a = el('a', 'site-link', `${new URL(c.url).hostname.replace(/^www\./, '')} ↗`);
    a.href = c.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    cardBody.append(a);
  }
  const src = el('p', 'source');
  if (c.value > 0) src.append('Values in US$ at approximate 2024 exchange rates. Estimates are not reported figures. ');
  if (/^Q\d+$/.test(c.id)) {
    const a = el('a', null, `Wikidata ${c.id}`);
    a.href = `https://www.wikidata.org/wiki/${c.id}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    src.append('Source: ', a);
    if (c.checked) src.append(' · facts checked by hand');
  } else src.append(c.checked ? 'Facts checked by hand from public sources.' : 'Source unknown.');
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
// On wide screens the card sits on the right, just under the company of the day.
function placeCard() {
  const sp = $('#sponsor');
  if (window.innerWidth <= 640 || sp.hidden) { card.style.top = ''; card.style.maxHeight = ''; return; }
  const top = Math.round(sp.getBoundingClientRect().bottom + 18);
  card.style.top = `${top}px`;
  card.style.maxHeight = `calc(100% - ${top + 24}px)`;
}
window.addEventListener('resize', () => { if (!card.hidden) placeCard(); });
function closeCard() {
  card.hidden = true;
  state.selected = null;
  globe.render();
}
function focusCompany(c) {
  if (!matches(c)) setSectors(ALL);
  selectCompany(c);
  globe.flyTo(c);
}
$('#card-close').addEventListener('click', closeCard);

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
  const PHOTO_FROM = 4, PHOTO_TO = 9; // zoom range over which the photo fades into the vector map
  let landShown = false;
  const G = { w: 0, h: 0, dpr: 1, base: 200, k: 1, rot: [-10, -25, 0], auto: !reducedMotion, prevT: null };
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
      const c = hitTest(clientX, clientY);
      overlay.style.cursor = c ? 'pointer' : '';
      if (c) showTip(clientX, clientY, c); else hideTip();
      if (hover !== c) { hover = c; schedule(); }
    });
  });
  let hover = null;
  overlay.addEventListener('pointerleave', () => { hideTip(); hover = null; schedule(); });
  overlay.addEventListener('click', (ev) => {
    const c = hitTest(ev.clientX, ev.clientY);
    G.auto = false;
    hideTip();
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
    const cx = G.w / 2, cy = G.h / 2 + (G.w < 700 ? -10 : 10), R = G.base * G.k;
    projection.translate([cx, cy]).scale(R).rotate(G.rot);
    setCamera(cx, cy, R);
    const t = Math.min(1, Math.max(0, (Math.log(G.k) - Math.log(PHOTO_FROM)) / (Math.log(PHOTO_TO) - Math.log(PHOTO_FROM))));
    const photo = earth.ok ? 1 - t * t * (3 - 2 * t) : 1;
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
    ctx.beginPath();
    path(detailed ? visibleLines(DETAIL.borders50) : WORLD.borders110);
    ctx.lineWidth = detailed ? 0.8 : 0.6;
    ctx.strokeStyle = 'rgba(210,225,255,0.28)';
    ctx.stroke();
    if (detailed && WORLD.coast50) {
      ctx.beginPath();
      path(visibleLines(DETAIL.coast50));
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = 'rgba(160,200,255,0.22)';
      ctx.stroke();
    }

    labelled = drawLabels(R, V, gpuDots ? bigFrom : 0);
    drawRings();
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
  }

  // Without WebGL: a flat dark disc and canvas dots (slower, same look).
  function drawFallbackEarth(R) {
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = '#0a1a33';
    ctx.fill();
    ctx.beginPath();
    path(WORLD.land110);
    ctx.fillStyle = '#1d2b3f';
    ctx.fill();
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
  const LIGHT = new Set(['finance', 'auto', 'food', 'tech', 'industrial']);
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
    // Country names.
    let nCountries = 0;
    for (const [name, lon, lat, area] of WORLD.labels) {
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
      if (!fits(box)) continue;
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
  return { zoomTo, resize, render: schedule, renderNow: render, filtersChanged, flyTo, flyToPoint, project, hitTest, G, earth, gpuDots, labels: () => labelled, radiusPx, nameZoom };
})();

/* ================================================================== */
/* Company of the day                                                  */
/* ================================================================== */
function buildSponsorBanner() {
  const box = $('#sponsor');
  const body = $('#sponsor-body');
  body.replaceChildren();
  const link = (text, url, sponsored) => {
    const a = el('a', 'sp-btn', text);
    a.href = url;
    a.target = '_blank';
    a.rel = sponsored ? 'sponsored noopener noreferrer' : 'noopener noreferrer';
    return a;
  };
  if (sponsor) {
    box.classList.add('active');
    body.append(el('strong', 'sp-name', sponsor.name));
    if (sponsor.tagline) body.append(el('span', 'sp-tag', sponsor.tagline));
    const btns = el('div', 'sp-btns');
    if (sponsor.company) {
      const b = el('button', 'sp-btn', 'Show on map');
      b.type = 'button';
      b.addEventListener('click', () => focusCompany(sponsor.company));
      btns.append(b);
    }
    if (sponsor.url) btns.append(link('Visit ↗', sponsor.url, true));
    if (btns.childElementCount) body.append(btns);
  } else {
    box.classList.add('vacant');
    const contact = SPONSORS.contact || {};
    const text = typeof contact.text === 'string' && contact.text.trim() ? contact.text.trim().slice(0, 140) : 'This spot is available: feature your company';
    body.append(el('span', 'sp-tag', text));
    // contact.url: an https:// page or a mailto: address (see src/sponsors.json).
    const url = contactUrl(contact.url);
    const btns = el('div', 'sp-btns');
    if (url) {
      const a = link('Contact us', url, false);
      if (url.startsWith('mailto:')) { a.removeAttribute('target'); a.removeAttribute('rel'); }
      btns.append(a);
    } else {
      const b = el('button', 'sp-btn', 'Contact us');
      b.type = 'button';
      b.disabled = true;
      b.title = 'No contact address set yet';
      btns.append(b);
    }
    body.append(btns);
  }
  box.hidden = false;
}

// "Buy me a coffee" link, from sponsors.json "support": { text, url } (an https:// page).
(() => {
  const s = SPONSORS.support;
  const a = $('#support');
  if (!a || !s) return;
  const text = typeof s.text === 'string' && s.text.trim() ? s.text.trim().slice(0, 40) : 'Buy me a coffee';
  a.querySelector('.support-text').textContent = text;
  const url = safeUrl(s.url, true);
  if (url) {
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  } else {
    a.classList.add('off');
    a.setAttribute('aria-disabled', 'true');
    a.title = 'No support link set yet';
  }
  a.hidden = false;
})();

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
  if (!hits.length) results.append(el('li', 'none', 'No company found'));
  hits.forEach((c, i) => {
    const li = el('li');
    li.id = `result-${i}`;
    li.setAttribute('role', 'option');
    li.append(dot(c.sectorInfo.color), el('span', 'r-name', c.name), el('span', 'r-meta', c.country));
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
buildChips();
buildSponsorBanner();
applyFilters();
globe.resize();
document.body.classList.add('ready');

// Hooks for automated tests and debugging (read-only).
window.__companiesMap = Object.freeze({
  state, companies, visible: () => visible, globe, focusCompany, selectCompany, setSectors, sponsor
});
