// World Companies Map — application code.
// Bundled with only the d3 modules it needs into index.html by scripts/build.mjs.
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import 'd3-transition';
import { geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo';
import { hierarchy, pack } from 'd3-hierarchy';
import { easeCubicInOut } from 'd3-ease';
import { timer } from 'd3-timer';
import { createEarthRenderer } from './earth-gl.js';

/* ================================================================== */
/* Constants                                                           */
/* ================================================================== */
const SECTORS = [
  { key: 'tech', name: 'Technology', short: 'Tech', color: '#38bdf8' },
  { key: 'finance', name: 'Finance', short: 'Finance', color: '#facc15' },
  { key: 'health', name: 'Healthcare', short: 'Health', color: '#fb7185' },
  { key: 'energy', name: 'Energy and utilities', short: 'Energy & oil', color: '#fb923c' },
  { key: 'consumer', name: 'Consumer goods and retail', short: 'Consumer & retail', color: '#e879f9' },
  { key: 'industrial', name: 'Industrial and manufacturing', short: 'Industrial', color: '#2dd4bf' },
  { key: 'auto', name: 'Automotive and transport', short: 'Auto & transport', color: '#f1f5f9' },
  { key: 'media', name: 'Media and telecom', short: 'Media & telecom', color: '#818cf8' },
  { key: 'food', name: 'Food and agriculture', short: 'Food & agri', color: '#4ade80' },
  { key: 'materials', name: 'Materials and construction', short: 'Materials & build', color: '#d6a26c' },
  { key: 'other', name: 'Other', short: 'Other', color: '#94a3b8' }
];
const SECTOR_BY_KEY = new Map(SECTORS.map((s) => [s.key, s]));
const SECTOR_BY_NAME = new Map(SECTORS.map((s) => [s.name, s]));

const SIZES = [
  { key: 'Giant', range: '100,000 or more employees', r: 7 },
  { key: 'Large', range: '10,000 to 99,999 employees', r: 5.2 },
  { key: 'Medium', range: '1,000 to 9,999 employees', r: 4 },
  { key: 'Small', range: 'under 1,000 employees', r: 3.2 },
  { key: 'Unknown', range: 'employee count not known', r: 4 }
];
const SIZE_BY_KEY = new Map(SIZES.map((s) => [s.key, s]));

const K_MAX = 64;          // deepest zoom
const K_SPREAD = 22;       // from this zoom, companies in one place fan out individually
const CLUSTER_PX = 34;     // clustering radius on screen
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const fmt = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const DEG = Math.PI / 180;

/* ================================================================== */
/* Data                                                                */
/* ================================================================== */
function readJson(id) {
  const node = document.getElementById(id);
  try {
    return JSON.parse(node.textContent);
  } catch (err) {
    showFatal(`Could not read the ${id} block: ${err.message}`);
    throw err;
  }
}
function showFatal(msg) {
  const box = document.getElementById('fatal');
  if (box) { box.textContent = msg; box.hidden = false; }
}
function sizeFromEmployees(n) {
  if (n >= 100000) return 'Giant';
  if (n >= 10000) return 'Large';
  if (n >= 1000) return 'Medium';
  return 'Small';
}
function safeUrl(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch { return null; }
}

const RAW = readJson('company-data');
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
for (const k of ['land110', 'borders110', 'borders50', 'coast50']) {
  if (WORLD_RAW[k]) WORLD[k] = { type: WORLD_RAW[k].type, coordinates: unpack(WORLD_RAW[k].coordinates) };
}
// The detailed (1:50m) lines are cut into short pieces with a bounding cap (centre vector + angular
// radius), so a zoomed-in frame only projects the pieces that can be on screen.
function chunkLines(geo) {
  const out = [];
  const D = Math.PI / 180;
  for (const line of geo?.coordinates || []) {
    for (let i = 0; i < line.length - 1; i += 48) {
      const pts = line.slice(i, i + 49);
      const v = pts.map(([lon, lat]) => [Math.cos(lat * D) * Math.cos(lon * D), Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D)]);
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
const DETAIL_CHUNKS = { borders50: chunkLines(WORLD.borders50), coast50: chunkLines(WORLD.coast50) };
const SPONSORS = (() => { try { return readJson('sponsors'); } catch { return {}; } })();

// Accepts {fields, dicts, rows} (compact; see scripts/build.mjs) or an array of objects.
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
  const sizeGroup = employees != null ? sizeFromEmployees(employees) : SIZE_BY_KEY.has(c.size) ? c.size : 'Unknown';
  const latR = c.lat * DEG, lonR = c.lon * DEG;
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
    importance: employees ?? (c.wikipedia ? c.wikipedia * 300 : 30),
    vx: Math.cos(latR) * Math.cos(lonR), vy: Math.cos(latR) * Math.sin(lonR), vz: Math.sin(latR),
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
const relatedOf = (c) => (c ? [c.parentObj, ...c.children.slice(0, 40)].filter(Boolean) : []);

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
    url: safeUrl(s.website) || company?.url || null,
    company
  };
})();

/* ================================================================== */
/* State and filtering                                                 */
/* ================================================================== */
const defaultState = () => ({
  view: 'globe',
  sectors: new Set(SECTORS.map((s) => s.key)),
  sizes: new Set(SIZES.map((s) => s.key)),
  country: '',
  own: 'All',
  selected: null,
  path: []
});
const state = defaultState();
let visible = companies.slice();
let filterVersion = 0;

function matches(c, skip) {
  return (skip === 'sector' || state.sectors.has(c.sector)) &&
    (skip === 'size' || state.sizes.has(c.sizeGroup)) &&
    (!state.country || c.country === state.country) &&
    (state.own === 'All' || c.ownership === state.own);
}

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
function swatch(color, hollow) {
  const s = el('span', 'swatch' + (hollow ? ' hollow' : ''));
  if (hollow) s.style.borderColor = color; else s.style.background = color;
  return s;
}
const stage = $('#stage');
const tip = $('#tooltip');
const toastEl = $('#toast');
let toastTimer;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
}
function employeesText(c, short) {
  if (c.employees == null) return 'Unknown';
  const yr = c.employeesYear ?? 'year unknown';
  return short ? `≈${fmt.format(c.employees)} (${yr})` : `≈ ${fmt.format(c.employees)} (approximate, ${yr})`;
}

/* Tooltip ------------------------------------------------------------ */
function showTip(x, y, title, color, lines, hollow) {
  tip.replaceChildren();
  tip.append(el('strong', null, title));
  lines.forEach((line, i) => {
    const row = el('div', i === 0 ? 'tip-sector' : 'tip-meta');
    if (i === 0 && color) row.append(swatch(color, hollow));
    row.append(document.createTextNode(line));
    tip.append(row);
  });
  tip.hidden = false;
  moveTipTo(x, y);
}
function companyTip(x, y, c) {
  showTip(x, y, c.name, c.sectorInfo.color, [
    c.sectorInfo.name,
    `${c.sizeGroup === 'Unknown' ? 'Size unknown' : c.sizeGroup} · ${employeesText(c, true)} employees`,
    `${c.city}, ${c.country}`
  ], c.sizeGroup === 'Unknown');
}
function moveTipTo(clientX, clientY) {
  if (tip.hidden) return;
  const r = stage.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = clientX - r.left + 14, y = clientY - r.top + 14;
  if (x + tw > r.width - 8) x = clientX - r.left - tw - 14;
  if (y + th > r.height - 8) y = clientY - r.top - th - 14;
  tip.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
}
const moveTip = (ev) => moveTipTo(ev.clientX, ev.clientY);
function hideTip() { tip.hidden = true; }

/* ================================================================== */
/* Filters UI (sidebar + quick chips on the map)                       */
/* ================================================================== */
const sectorInputs = new Map();
const sectorCounts = new Map();
const chipButtons = new Map();
const sizeInputs = new Map();
const sizeCounts = new Map();

function setSectors(keys) {
  state.sectors = new Set(keys);
  sectorInputs.forEach((input, k) => { input.checked = state.sectors.has(k); });
  applyFilters();
}
function toggleSector(key) {
  const next = new Set(state.sectors);
  next.has(key) ? next.delete(key) : next.add(key);
  setSectors(next);
}

function buildFilters() {
  const sectorBox = $('#sector-filters');
  const chips = $('#quick-chips');
  const allChip = el('button', 'qchip all', 'All types');
  allChip.type = 'button';
  allChip.addEventListener('click', () => setSectors(SECTORS.map((s) => s.key)));
  chips.append(allChip);
  chipButtons.set('*', allChip);

  for (const s of SECTORS) {
    const row = el('div', 'check');
    const label = el('label');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = true;
    input.value = s.key;
    input.addEventListener('change', () => toggleSector(s.key));
    const n = el('span', 'n');
    label.append(input, swatch(s.color), el('span', 'lab', s.name));
    const only = el('button', 'only', 'only');
    only.type = 'button';
    only.title = `Show only ${s.name}`;
    only.setAttribute('aria-label', `Show only ${s.name}`);
    only.addEventListener('click', () => setSectors([s.key]));
    row.append(label, n, only);
    sectorBox.append(row);
    sectorInputs.set(s.key, input);
    sectorCounts.set(s.key, n);

    const chip = el('button', 'qchip');
    chip.type = 'button';
    chip.dataset.sector = s.key;
    chip.title = `${s.name}: the first click shows only this type, further clicks add or remove types.`;
    chip.append(swatch(s.color), document.createTextNode(s.short));
    chip.addEventListener('click', () => {
      // From "all types", a click shows only this type; after that, clicks add or remove types.
      if (state.sectors.size === SECTORS.length) setSectors([s.key]);
      else if (state.sectors.size === 1 && state.sectors.has(s.key)) setSectors(SECTORS.map((x) => x.key));
      else toggleSector(s.key);
    });
    chips.append(chip);
    chipButtons.set(s.key, chip);
  }
  $('#sectors-all').addEventListener('click', () => setSectors(SECTORS.map((s) => s.key)));
  $('#sectors-none').addEventListener('click', () => setSectors([]));

  const sizeBox = $('#size-filters');
  for (const z of SIZES) {
    const label = el('label', 'chip');
    label.title = z.range;
    const input = el('input');
    input.type = 'checkbox';
    input.checked = true;
    input.value = z.key;
    input.addEventListener('change', () => {
      input.checked ? state.sizes.add(z.key) : state.sizes.delete(z.key);
      applyFilters();
    });
    const dot = el('span', 'size-dot' + (z.key === 'Unknown' ? ' hollow' : ''));
    dot.style.width = dot.style.height = `${z.r * 2}px`;
    const n = el('span', 'n');
    label.append(input, dot, el('span', 'lab', z.key), n);
    sizeBox.append(label);
    sizeInputs.set(z.key, input);
    sizeCounts.set(z.key, n);
  }

  const countrySel = $('#country-filter');
  const perCountry = new Map();
  companies.forEach((c) => perCountry.set(c.country, (perCountry.get(c.country) || 0) + 1));
  const countries = [...perCountry.keys()].sort((a, b) => a.localeCompare(b));
  const all = el('option', null, `All countries (${countries.length})`);
  all.value = '';
  countrySel.append(all);
  for (const name of countries) {
    const o = el('option', null, `${name} (${fmt.format(perCountry.get(name))})`);
    o.value = name;
    countrySel.append(o);
  }
  countrySel.addEventListener('change', () => { state.country = countrySel.value; applyFilters(); });

  const ownBox = $('#own-filters');
  for (const o of ['All', 'Public', 'Private']) {
    const b = el('button', null, o);
    b.type = 'button';
    b.dataset.own = o;
    b.setAttribute('aria-pressed', String(o === state.own));
    b.addEventListener('click', () => {
      state.own = o;
      ownBox.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.own === o)));
      applyFilters();
    });
    ownBox.append(b);
  }
}

function updateCounts() {
  $('#count').textContent = `${fmt.format(visible.length)} of ${fmt.format(companies.length)} companies match`;
  const perSector = new Map(), perSize = new Map();
  for (const c of companies) {
    if (matches(c, 'sector')) perSector.set(c.sector, (perSector.get(c.sector) || 0) + 1);
    if (matches(c, 'size')) perSize.set(c.sizeGroup, (perSize.get(c.sizeGroup) || 0) + 1);
  }
  for (const s of SECTORS) {
    const n = perSector.get(s.key) || 0;
    sectorCounts.get(s.key).textContent = fmt.format(n);
    const chip = chipButtons.get(s.key);
    const on = state.sectors.has(s.key) && state.sectors.size < SECTORS.length;
    chip.classList.toggle('on', on);
    chip.setAttribute('aria-pressed', String(state.sectors.has(s.key)));
    chip.classList.toggle('empty', n === 0);
    chip.classList.toggle('absent', !companies.some((c) => c.sector === s.key));
  }
  chipButtons.get('*').classList.toggle('on', state.sectors.size === SECTORS.length);
  for (const z of SIZES) sizeCounts.get(z.key).textContent = fmt.format(perSize.get(z.key) || 0);
}

function applyFilters() {
  visible = companies.filter((c) => matches(c));
  filterVersion++;
  updateCounts();
  globe.update();
  if (state.view === 'groups') groups.render({});
  if (state.view === 'list') list.refresh();
  if (state.selected) renderPanel(state.selected);
}

function resetFilterState() {
  const fresh = defaultState();
  state.sectors = fresh.sectors;
  state.sizes = fresh.sizes;
  state.country = '';
  state.own = 'All';
  sectorInputs.forEach((i) => { i.checked = true; });
  sizeInputs.forEach((i) => { i.checked = true; });
  $('#country-filter').value = '';
  document.querySelectorAll('#own-filters button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.own === 'All')));
}

/* ================================================================== */
/* Legend                                                              */
/* ================================================================== */
function buildLegend() {
  const sec = $('#legend-sectors');
  for (const s of SECTORS) {
    const li = el('li');
    li.append(swatch(s.color), document.createTextNode(s.name));
    sec.append(li);
  }
  const sz = $('#legend-sizes');
  for (const z of SIZES) {
    const li = el('li');
    const dot = el('span', 'size-dot' + (z.key === 'Unknown' ? ' hollow' : ''));
    dot.style.width = dot.style.height = `${z.r * 2}px`;
    li.append(dot, el('b', null, z.key), document.createTextNode(` — ${z.range}`));
    sz.append(li);
  }
  const li = el('li', 'cluster-key');
  li.append(el('span', 'cluster-dot', '12'), el('b', null, 'Group'), document.createTextNode(' — nearby companies; ring shows the mix of types'));
  sz.append(li);
  const legend = $('#legend');
  const toggle = $('#legend-toggle');
  // The type chips already show the colours, so the full legend starts folded away.
  legend.classList.add('collapsed');
  toggle.setAttribute('aria-expanded', String(!legend.classList.contains('collapsed')));
  toggle.addEventListener('click', () => {
    legend.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', String(!legend.classList.contains('collapsed')));
  });
}

/* ================================================================== */
/* Side panel: company details or a list of companies in one place     */
/* ================================================================== */
const panel = $('#panel');
const panelBody = $('#panel-body');

function companyButton(r, note) {
  const b = el('button', 'link-btn');
  b.type = 'button';
  b.append(swatch(r.sectorInfo.color, r.sizeGroup === 'Unknown'), el('span', 'lb-name', r.name));
  if (note) b.append(el('span', 'muted', note));
  else if (!matches(r)) b.append(el('span', 'muted', ' (hidden by filters)'));
  b.addEventListener('click', () => focusCompany(r));
  return b;
}

function openPanel() {
  panel.classList.add('open');
  panel.setAttribute('aria-hidden', 'false');
  panel.scrollTop = 0;
  globe.render();
}
function closePanel() {
  panel.classList.remove('open');
  panel.setAttribute('aria-hidden', 'true');
  state.selected = null;
  globe.highlight();
  groups.highlight();
  list.highlight();
}

function renderPanel(c) {
  panelBody.replaceChildren();
  if (sponsor?.company === c) panelBody.append(el('div', 'sponsor-tag', '★ Company of the day · Sponsored'));
  const chip = el('div', 'sector-chip');
  chip.append(swatch(c.sectorInfo.color), document.createTextNode(c.sectorInfo.name));
  const h = el('h2', null, c.name);
  h.id = 'panel-title';
  panelBody.append(chip, h, el('p', 'industry', c.industry || 'Industry unknown'));
  panelBody.append(el('p', 'desc', c.description || `${c.industry ? `${c.industry} company` : 'Company'} based in ${c.city === 'Unknown' ? c.country : `${c.city}, ${c.country}`}.`));

  const dl = el('dl', 'facts');
  const row = (k, v) => {
    dl.append(el('dt', null, k));
    const dd = el('dd');
    if (v instanceof Node) dd.append(v); else dd.textContent = v;
    dl.append(dd);
  };
  row('Headquarters', `${c.city}, ${c.country}`);
  row('Employees', employeesText(c, false));
  const size = SIZE_BY_KEY.get(c.sizeGroup);
  row('Size group', c.sizeGroup === 'Unknown' ? 'Unknown' : `${c.sizeGroup} (${size.range})${c.employees == null ? ' — exact count unknown' : ''}`);
  row('Founded', c.founded ? String(c.founded) : 'Unknown');
  row('Listing', c.ownership === 'Public' ? 'Public (listed on a stock exchange)' : c.ownership === 'Private' ? 'Private (not listed)' : 'Unknown');
  row('Parent company', c.parentObj ? companyButton(c.parentObj) : 'None in this map');
  if (c.children.length) {
    const box = el('div', 'related-list');
    c.children.slice(0, 12).forEach((k) => box.append(companyButton(k)));
    if (c.children.length > 12) box.append(el('span', 'muted', `and ${c.children.length - 12} more`));
    row(`Subsidiaries in this map (${c.children.length})`, box);
  }
  row('Map position', `${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}°`);
  panelBody.append(dl);

  const actions = el('div', 'panel-actions');
  if (c.url) {
    const a = el('a', 'site-link', `Website — ${new URL(c.url).hostname.replace(/^www\./, '')} ↗`);
    a.href = c.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    actions.append(a);
  }
  if (state.view !== 'globe') {
    const b = el('button', 'ghost-btn', 'Show on globe');
    b.type = 'button';
    b.addEventListener('click', () => { setView('globe'); globe.flyTo(c); });
    actions.append(b);
  }
  panelBody.append(actions);
  const src = el('p', 'source muted');
  if (/^Q\d+$/.test(c.id)) {
    src.append(document.createTextNode(c.checked ? 'Facts hand-checked · ' : 'Source: '));
    const a = el('a', null, `Wikidata ${c.id}`);
    a.href = `https://www.wikidata.org/wiki/${c.id}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    src.append(a);
    if (c.wikipedia) src.append(document.createTextNode(` · Wikipedia articles in ${c.wikipedia} languages`));
  } else {
    src.textContent = 'Facts hand-checked from public sources.';
  }
  panelBody.append(src);
  if (!matches(c)) panelBody.append(el('p', 'muted note', 'This company is hidden by the current filters.'));
}

function sectorShares(members) {
  const m = new Map();
  members.forEach((c) => m.set(c.sector, (m.get(c.sector) || 0) + 1));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function renderClusterList(title, members) {
  panelBody.replaceChildren();
  const h = el('h2', null, title);
  h.id = 'panel-title';
  panelBody.append(h, el('p', 'industry', `${fmt.format(members.length)} companies, largest first`));
  const bar = el('div', 'share-bar');
  sectorShares(members).forEach(([key, n]) => {
    const s = el('span');
    s.style.background = SECTOR_BY_KEY.get(key).color;
    s.style.flexGrow = String(n);
    s.title = `${SECTOR_BY_KEY.get(key).name}: ${n}`;
    bar.append(s);
  });
  panelBody.append(bar);
  const ul = el('div', 'cluster-list');
  const sorted = members.slice().sort((a, b) => b.importance - a.importance);
  let shown = 0;
  const more = el('button', 'ghost-btn', '');
  more.type = 'button';
  const addMore = () => {
    sorted.slice(shown, shown + 100).forEach((c) => ul.append(companyButton(c, ` ${c.sectorInfo.short} · ${c.employees ? compact.format(c.employees) : '?'}`)));
    shown = Math.min(sorted.length, shown + 100);
    more.textContent = `Show more (${sorted.length - shown} left)`;
    more.hidden = shown >= sorted.length;
  };
  more.addEventListener('click', addMore);
  addMore();
  panelBody.append(ul, more);
}

function selectCompany(c) {
  state.selected = c;
  if (!c) { closePanel(); return; }
  renderPanel(c);
  openPanel();
  globe.highlight();
  groups.highlight();
  list.highlight();
}

function focusCompany(c) {
  if (!matches(c)) {
    resetFilterState();
    applyFilters();
    toast(`Filters were cleared to show ${c.name}.`);
  }
  selectCompany(c);
  if (state.view === 'globe') globe.flyTo(c);
  else if (state.view === 'groups') { state.path = [c.sector, c.sizeGroup]; groups.render({}); }
  else list.scrollTo(c);
}
$('#panel-close').addEventListener('click', () => closePanel());

/* ================================================================== */
/* Globe view: WebGL Earth + 2D overlay for borders, labels and dots   */
/* ================================================================== */
const globe = (() => {
  const view = $('#globe-view');
  const overlay = $('#overlay');
  const ctx = overlay.getContext('2d');
  const projection = geoOrthographic().clipAngle(90).precision(0.4);
  const path = geoPath(projection, ctx);
  const graticule = geoGraticule10();
  const G = { w: 0, h: 0, dpr: 1, base: 200, k: 1, rot: [-10, -25, 0], auto: !reducedMotion, ox: 0, oy: 0, prevT: null };
  const earth = createEarthRenderer($('#earth'), readJson('earth-texture'), () => schedule());
  if (!earth.ok) view.classList.add('no-webgl');
  const selRing = $('#sel-ring');
  const sponsorRing = $('#sponsor-ring');

  /* ---------- Clustering (cached per filter and zoom level) ---------- */
  const levelFor = (k) => Math.max(0, Math.floor(2 * Math.log2(Math.max(1, k))));
  let cache = { version: -1, levels: new Map(), groups: null, sorted: [] };

  function sortedVisible() {
    if (cache.version !== filterVersion) {
      cache = { version: filterVersion, levels: new Map(), groups: null, sorted: visible.slice().sort((a, b) => b.importance - a.importance) };
    }
    return cache.sorted;
  }

  // Greedy clustering on the sphere: the most important unassigned company starts a cluster
  // and takes every unassigned company within the cluster radius.
  function clustersAt(level) {
    const pts = sortedVisible();
    if (cache.levels.has(level)) return cache.levels.get(level);
    const kLevel = Math.pow(2, level / 2);
    const theta = CLUSTER_PX / (G.base * kLevel);
    const chord = 2 * Math.sin(theta / 2);
    const cell = chord;
    const grid = new Map();
    const key = (x, y, z) => `${x},${y},${z}`;
    pts.forEach((c, i) => {
      const k = key(Math.floor(c.vx / cell), Math.floor(c.vy / cell), Math.floor(c.vz / cell));
      let arr = grid.get(k);
      if (!arr) grid.set(k, (arr = []));
      arr.push(i);
    });
    const taken = new Uint8Array(pts.length);
    const out = [];
    const c2 = chord * chord;
    for (let i = 0; i < pts.length; i++) {
      if (taken[i]) continue;
      const s = pts[i];
      taken[i] = 1;
      const members = [s];
      const gx = Math.floor(s.vx / cell), gy = Math.floor(s.vy / cell), gz = Math.floor(s.vz / cell);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const arr = grid.get(key(gx + dx, gy + dy, gz + dz));
        if (!arr) continue;
        for (const j of arr) {
          if (taken[j]) continue;
          const q = pts[j];
          const ddx = q.vx - s.vx, ddy = q.vy - s.vy, ddz = q.vz - s.vz;
          if (ddx * ddx + ddy * ddy + ddz * ddz <= c2) { taken[j] = 1; members.push(q); }
        }
      }
      out.push({ seed: s, members, count: members.length, lat: s.lat, lon: s.lon, vx: s.vx, vy: s.vy, vz: s.vz, shares: members.length > 1 ? sectorShares(members) : null });
    }
    cache.levels.set(level, out);
    return out;
  }

  // Companies sharing (almost) the same location: used to fan them out when zoomed in.
  function locationGroups() {
    sortedVisible();
    if (cache.groups) return cache.groups;
    const m = new Map();
    for (const c of cache.sorted) {
      const k = `${Math.round(c.lat * 40)},${Math.round(c.lon * 40)}`;
      let g = m.get(k);
      if (!g) m.set(k, (g = { seed: c, members: [], lat: c.lat, lon: c.lon, vx: c.vx, vy: c.vy, vz: c.vz }));
      g.members.push(c);
    }
    cache.groups = [...m.values()];
    return cache.groups;
  }

  /* ---------- Sprites for glowing dots ---------- */
  const sprites = new Map();
  function glowSprite(color) {
    if (sprites.has(color)) return sprites.get(color);
    const s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, color + 'aa');
    grad.addColorStop(0.35, color + '40');
    grad.addColorStop(1, color + '00');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
    return s;
  }

  /* ---------- Interaction ---------- */
  const zoomer = d3zoom()
    .scaleExtent([0.8, K_MAX])
    .on('start', () => { G.auto = false; hideTip(); })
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
  const overlaySel = select(overlay);
  overlaySel.call(zoomer).on('dblclick.zoom', null);

  function syncZoom() {
    const t = zoomIdentity.scale(G.k);
    overlay.__zoom = t;
    G.prevT = t;
  }

  let drawn = [];
  function hitTest(clientX, clientY) {
    const r = overlay.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const pad = coarsePointer ? 7 : 3;
    for (let i = drawn.length - 1; i >= 0; i--) {
      const d = drawn[i];
      const dx = d.x - x, dy = d.y - y;
      if (dx * dx + dy * dy <= (d.r + pad) * (d.r + pad)) return d;
    }
    return null;
  }
  overlay.addEventListener('pointermove', (ev) => {
    if (ev.buttons) return;
    const d = hitTest(ev.clientX, ev.clientY);
    overlay.style.cursor = d ? 'pointer' : '';
    if (!d || ev.pointerType === 'touch') { hideTip(); return; }
    if (d.company) companyTip(ev.clientX, ev.clientY, d.company);
    else {
      const lines = d.cluster.shares.slice(0, 3).map(([k, n]) => `${SECTOR_BY_KEY.get(k).short}: ${fmt.format(n)}`);
      showTip(ev.clientX, ev.clientY, `${fmt.format(d.cluster.count)} companies near ${d.cluster.seed.city}`,
        SECTOR_BY_KEY.get(d.cluster.shares[0][0]).color, [...lines, 'Click to zoom in']);
    }
  });
  overlay.addEventListener('pointerleave', hideTip);
  overlay.addEventListener('click', (ev) => {
    const d = hitTest(ev.clientX, ev.clientY);
    if (!d) return;
    G.auto = false;
    hideTip();
    if (d.company) { selectCompany(d.company); return; }
    const cl = d.cluster;
    const spread = cl.members.some((m) => Math.abs(m.lat - cl.lat) > 0.05 || Math.abs(m.lon - cl.lon) > 0.05);
    if (spread && G.k < K_SPREAD / 2.4) {
      flyToPoint(cl.lon, cl.lat, Math.min(K_MAX, G.k * 2.4));
    } else {
      state.selected = null;
      renderClusterList(`Companies near ${cl.seed.city}, ${cl.seed.country}`, cl.members);
      openPanel();
      flyToPoint(cl.lon, cl.lat, Math.max(G.k, K_SPREAD));
    }
  });

  /* ---------- Rendering ---------- */
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }

  function resize() {
    const r = view.getBoundingClientRect();
    if (!r.width || !r.height) return;
    G.w = r.width;
    G.h = r.height;
    G.dpr = Math.min(2, window.devicePixelRatio || 1);
    const newBase = Math.max(110, Math.min(G.w, G.h) * 0.42);
    if (Math.abs(newBase - G.base) > 1) cache.levels.clear();
    G.base = newBase;
    overlay.width = Math.round(G.w * G.dpr);
    overlay.height = Math.round(G.h * G.dpr);
    earth.resize(G.w, G.h, G.dpr);
    schedule();
  }

  const textWidths = new Map();
  function measure(text, font) {
    const key = font + '|' + text;
    let w = textWidths.get(key);
    if (w == null) {
      ctx.font = font;
      w = ctx.measureText(text).width;
      if (textWidths.size > 5000) textWidths.clear();
      textWidths.set(key, w);
    }
    return w;
  }

  const zoomFactor = () => Math.max(0.9, Math.min(1.55, 0.9 + 0.11 * Math.log2(Math.max(1, G.k))));
  const companyR = (c) => SIZE_BY_KEY.get(c.sizeGroup).r * zoomFactor();
  // Group circles are a little smaller on phones so neighbours do not crowd each other.
  const clusterR = (n) => (G.w < 600 ? 0.78 : 1) * Math.min(24, 8 + 3.2 * Math.log2(n));
  function viewVector() {
    const lam = -G.rot[0] * DEG, phi = -G.rot[1] * DEG;
    return [Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi)];
  }

  function layout() {
    const [Vx, Vy, Vz] = viewVector();
    const facing = (o) => o.vx * Vx + o.vy * Vy + o.vz * Vz;
    const onScreen = (p, m) => p[0] > -m && p[0] < G.w + m && p[1] > -m && p[1] < G.h + m;
    const items = [];
    const gap = coarsePointer ? 5 : 2;

    if (G.k < K_SPREAD) {
      for (const cl of clustersAt(levelFor(G.k))) {
        if (facing(cl) < 0.03) continue;
        const p = projection([cl.lon, cl.lat]);
        if (!p || !onScreen(p, 40)) continue;
        const single = cl.count === 1;
        items.push({ ax: p[0], ay: p[1], x: p[0], y: p[1], r: single ? companyR(cl.seed) : clusterR(cl.count),
          company: single ? cl.seed : null, cluster: single ? null : cl, imp: cl.seed.importance * (single ? 1 : 1.2) });
      }
      relax(items, (d) => d.r + gap / 2, 12);
    } else {
      // Fan out companies that share a location (sunflower pattern), then push the groups apart.
      const groupsOut = [];
      const s = (2 * 5.2 * zoomFactor() + gap) / 1.7;
      for (const g of locationGroups()) {
        if (facing(g) < 0.03) continue;
        const p = projection([g.lon, g.lat]);
        if (!p || !onScreen(p, 400)) continue;
        groupsOut.push({ g, x: p[0], y: p[1], ax: p[0], ay: p[1], R: s * Math.sqrt(g.members.length) + 6 });
      }
      relax(groupsOut, (o) => o.R, 24);
      for (const o of groupsOut) {
        o.g.members.forEach((c, i) => {
          const rr = s * Math.sqrt(i), a = i * 2.399963;
          const x = o.x + rr * Math.cos(a), y = o.y + rr * Math.sin(a);
          if (x < -20 || y < -20 || x > G.w + 20 || y > G.h + 20) return;
          items.push({ ax: o.ax, ay: o.ay, x, y, r: companyR(c), company: c, cluster: null, imp: c.importance, lead: i === 0 });
        });
      }
      // The fan spacing assumes average dot sizes; separate any big dots that still touch.
      relax(items, (d) => d.r + gap / 2, 10);
    }
    return items;
  }

  // Push overlapping circles apart (sweep along x), a few passes.
  function relax(list, radius, passes) {
    for (let it = 0; it < passes; it++) {
      let moved = false;
      list.sort((a, b) => a.x - b.x);
      for (let i = 0; i < list.length; i++) {
        const a = list[i], ra = radius(a);
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j], rb = radius(b);
          const min = ra + rb;
          if (b.x - a.x > min) break;
          let dx = b.x - a.x, dy = b.y - a.y;
          if (!dx && !dy) { dx = 0.01 * (j % 2 ? 1 : -1); dy = 0.01; }
          const d2 = dx * dx + dy * dy;
          if (d2 < min * min) {
            const d = Math.sqrt(d2);
            const push = (min - d) / 2 / d + 0.0005;
            dx *= push; dy *= push;
            a.x -= dx; a.y -= dy; b.x += dx; b.y += dy;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
  }

  function render() {
    if (state.view !== 'globe' || !G.w) return;
    // Keep the globe in the free area when the details panel covers part of the stage.
    let tx = 0, ty = 0;
    if (panel.classList.contains('open')) {
      if (G.w > 760) tx = -Math.min(390, G.w) / 2;
      else ty = -Math.min(panel.offsetHeight, G.h * 0.62) / 2;
    }
    G.ox += (tx - G.ox) * (reducedMotion ? 1 : 0.2);
    G.oy += (ty - G.oy) * (reducedMotion ? 1 : 0.2);
    if (Math.abs(tx - G.ox) > 0.5 || Math.abs(ty - G.oy) > 0.5) schedule(); else { G.ox = tx; G.oy = ty; }
    const cx = G.w / 2 + G.ox, cy = G.h / 2 + G.oy, R = G.base * G.k;
    projection.translate([cx, cy]).scale(R).rotate(G.rot);

    earth.draw(cx, cy, R, G.rot, G.k);
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.clearRect(0, 0, G.w, G.h);
    if (!earth.ok) drawVectorEarth();

    // Country borders (detailed outlines once zoomed in).
    const detailed = G.k >= 3;
    // Angular radius of the part of the globe that can be on screen, around the view centre.
    const reach = Math.max(Math.hypot(cx, cy), Math.hypot(G.w - cx, cy), Math.hypot(cx, G.h - cy), Math.hypot(G.w - cx, G.h - cy));
    const cone = reach >= R ? Math.PI / 2 : Math.asin(reach / R);
    const [vx0, vy0, vz0] = viewVector();
    const visibleLines = (chunks) => ({
      type: 'MultiLineString',
      coordinates: chunks.filter((c) => Math.acos(Math.max(-1, Math.min(1, c.x * vx0 + c.y * vy0 + c.z * vz0))) <= cone + c.rad + 0.01).map((c) => c.pts)
    });
    ctx.beginPath();
    path(detailed ? visibleLines(DETAIL_CHUNKS.borders50) : WORLD.borders110);
    ctx.lineWidth = detailed ? 0.9 : 0.7;
    ctx.strokeStyle = 'rgba(232,240,255,0.5)';
    ctx.stroke();
    if (detailed && WORLD.coast50) {
      ctx.beginPath();
      path(visibleLines(DETAIL_CHUNKS.coast50));
      ctx.lineWidth = 0.7;
      ctx.strokeStyle = 'rgba(170,205,255,0.35)';
      ctx.stroke();
    }

    const items = layout();
    // Selected, related and sponsored companies are always drawn as individual dots on top.
    const byCompany = new Map();
    for (const d of items) if (d.company) byCompany.set(d.company, d);
    const [Vx, Vy, Vz] = viewVector();
    const extras = [state.selected, ...relatedOf(state.selected), sponsor?.company].filter((c) => c && matches(c));
    for (const c of extras) {
      if (byCompany.has(c) || c.vx * Vx + c.vy * Vy + c.vz * Vz < 0.02) continue;
      const p = projection([c.lon, c.lat]);
      if (!p) continue;
      const d = { ax: p[0], ay: p[1], x: p[0], y: p[1], r: companyR(c), company: c, cluster: null, imp: Infinity };
      items.push(d);
      byCompany.set(c, d);
    }

    drawLinks(byCompany);
    drawItems(items);
    drawLabels(items, Vx, Vy, Vz);
    drawn = items;
    placeRing(selRing, state.selected && byCompany.get(state.selected));
    placeRing(sponsorRing, sponsor?.company && byCompany.get(sponsor.company));
  }

  function drawVectorEarth() {
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = '#0b1d3a';
    ctx.fill();
    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = 'rgba(148,163,184,0.12)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.beginPath();
    path(WORLD.land110);
    ctx.fillStyle = '#29415f';
    ctx.fill();
  }

  function drawItems(items) {
    items.sort((a, b) => (a.imp === Infinity) - (b.imp === Infinity) || b.imp - a.imp);
    // Leader lines from moved dots back to their true location.
    ctx.beginPath();
    for (const d of items) {
      if (d.lead === false) continue;
      const off = Math.hypot(d.x - d.ax, d.y - d.ay);
      if (off > d.r * 0.9) { ctx.moveTo(d.ax, d.ay); ctx.lineTo(d.x, d.y); }
    }
    ctx.strokeStyle = 'rgba(226,232,240,0.3)';
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // Glow (sprites) under everything.
    ctx.globalCompositeOperation = 'lighter';
    for (const d of items) {
      const color = d.company ? d.company.sectorInfo.color : SECTOR_BY_KEY.get(d.cluster.shares[0][0]).color;
      const g = d.r * (d.company ? 2.6 : 1.8);
      ctx.drawImage(glowSprite(color), d.x - g, d.y - g, g * 2, g * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const d of items) {
      if (d.company) {
        const c = d.company;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        if (c.sizeGroup === 'Unknown') {
          ctx.fillStyle = 'rgba(6,12,24,0.75)';
          ctx.fill();
          ctx.lineWidth = 1.7;
          ctx.strokeStyle = c.sectorInfo.color;
        } else {
          ctx.fillStyle = c.sectorInfo.color;
          ctx.fill();
          ctx.lineWidth = 0.8;
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        }
        ctx.stroke();
      } else {
        const cl = d.cluster;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(7,13,27,0.88)';
        ctx.fill();
        let a0 = -Math.PI / 2;
        const lw = Math.max(2.5, d.r * 0.24);
        ctx.lineWidth = lw;
        for (const [key, n] of cl.shares) {
          const a1 = a0 + (n / cl.count) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.r - lw / 2, a0, a1);
          ctx.strokeStyle = SECTOR_BY_KEY.get(key).color;
          ctx.stroke();
          a0 = a1;
        }
        ctx.fillStyle = '#fff';
        ctx.font = `650 ${d.r > 14 ? 11 : 9.5}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(cl.count >= 1000 ? compact.format(cl.count) : String(cl.count), d.x, d.y + 0.5);
      }
    }
  }

  function drawLabels(items, Vx, Vy, Vz) {
    // The banner and type chips float over the globe: keep labels out from under them.
    const base = overlay.getBoundingClientRect();
    const placed = ['#sponsor', '#quick-chips'].map((s) => document.querySelector(s))
      .filter((n) => n && !n.hidden && n.offsetParent)
      .map((n) => { const b = n.getBoundingClientRect(); return { x: b.left - base.left, y: b.top - base.top, w: b.width, h: b.height }; });
    const fits = (r) => {
      if (r.x < 4 || r.y < 4 || r.x + r.w > G.w - 4 || r.y + r.h > G.h - 4) return false;
      for (const q of placed) if (r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y) return false;
      return true;
    };
    // Dots are obstacles for labels (checked with a coarse grid).
    const CELL = 24;
    const grid = new Map();
    for (const d of items) {
      for (let gx = Math.floor((d.x - d.r) / CELL); gx <= Math.floor((d.x + d.r) / CELL); gx++) {
        for (let gy = Math.floor((d.y - d.r) / CELL); gy <= Math.floor((d.y + d.r) / CELL); gy++) {
          const k = gx * 10000 + gy;
          let a = grid.get(k);
          if (!a) grid.set(k, (a = []));
          a.push(d);
        }
      }
    }
    const hitsDot = (r, self) => {
      for (let gx = Math.floor(r.x / CELL); gx <= Math.floor((r.x + r.w) / CELL); gx++) {
        for (let gy = Math.floor(r.y / CELL); gy <= Math.floor((r.y + r.h) / CELL); gy++) {
          const a = grid.get(gx * 10000 + gy);
          if (a) for (const d of a) if (d !== self && d.x + d.r > r.x && d.x - d.r < r.x + r.w && d.y + d.r > r.y && d.y - d.r < r.y + r.h) return true;
        }
      }
      return false;
    };
    const labels = [];
    const maxLabels = G.w < 600 ? 35 : 110;
    const ranked = items.slice().sort((a, b) => b.imp - a.imp);
    for (const d of ranked) {
      if (labels.length >= maxLabels) break;
      const big = d.company ? d.company.sizeGroup === 'Giant' || d.imp === Infinity : true;
      const text = d.company ? d.company.name : `${d.cluster.seed.name} +${fmt.format(d.cluster.count - 1)}`;
      const font = `${big ? 650 : 500} ${big ? 12 : 11}px system-ui, sans-serif`;
      const w = measure(text, font);
      const r = { x: d.x + d.r + 4, y: d.y - 7, w: w + 2, h: 14 };
      if (!fits(r) || hitsDot(r, d)) {
        r.x = d.x - d.r - 4 - r.w;
        if (!fits(r) || hitsDot(r, d)) continue;
      }
      placed.push(r);
      labels.push({ text, x: r.x + 1, y: d.y, font, color: d.company ? '#f8fafc' : '#cbd5e1' });
    }
    // Country names in the space that is left, largest countries first.
    const R = G.base * G.k;
    const countryLabels = [];
    for (const [name, lon, lat, area] of WORLD.labels) {
      const size = Math.sqrt(area) * R;
      if (size < 34) continue;
      const a = lat * DEG, b = lon * DEG;
      if (Math.cos(a) * Math.cos(b) * Vx + Math.cos(a) * Math.sin(b) * Vy + Math.sin(a) * Vz < 0.2) continue;
      const p = projection([lon, lat]);
      if (!p) continue;
      const fs = Math.max(9.5, Math.min(16, size / 8));
      const text = name.toUpperCase();
      const font = `650 ${fs.toFixed(1)}px system-ui, sans-serif`;
      const w = measure(text, font) + text.length * 1.4;
      const r = { x: p[0] - w / 2, y: p[1] - fs / 2, w, h: fs };
      if (!fits(r)) continue;
      placed.push(r);
      countryLabels.push({ text, font, x: p[0], y: p[1] });
    }
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    const spacing = 'letterSpacing' in ctx;
    if (spacing) ctx.letterSpacing = '1.4px';
    for (const l of countryLabels) {
      ctx.font = l.font;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(2,8,22,0.7)';
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = 'rgba(220,232,255,0.82)';
      ctx.fillText(l.text, l.x, l.y);
    }
    if (spacing) ctx.letterSpacing = '0px';
    ctx.textAlign = 'left';
    for (const l of labels) {
      ctx.font = l.font;
      ctx.lineWidth = 3.4;
      ctx.strokeStyle = 'rgba(2,8,20,0.92)';
      ctx.strokeText(l.text, l.x, l.y);
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, l.x, l.y);
    }
  }

  function drawLinks(byCompany) {
    const s = state.selected;
    if (!s || !byCompany.has(s)) return;
    const a = byCompany.get(s);
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = s.sectorInfo.color;
    ctx.shadowColor = s.sectorInfo.color;
    ctx.shadowBlur = 6;
    for (const r of relatedOf(s)) {
      const b = byCompany.get(r);
      ctx.beginPath();
      if (b) {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
        if ((mx - G.w / 2 - G.ox) * nx + (my - G.h / 2 - G.oy) * ny < 0) { nx = -nx; ny = -ny; }
        const lift = Math.min(140, 14 + len * 0.25);
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(mx + nx * lift, my + ny * lift, b.x, b.y);
      } else if (matches(r)) {
        path({ type: 'LineString', coordinates: [[s.lon, s.lat], [r.lon, r.lat]] });
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function placeRing(node, d) {
    if (!d) { node.hidden = true; return; }
    node.hidden = false;
    const size = d.r * 2 + 12;
    node.style.width = node.style.height = `${size}px`;
    node.style.transform = `translate(${d.x - size / 2}px, ${d.y - size / 2}px)`;
  }

  /* ---------- Camera ---------- */
  function animate(r1, k1, duration, done) {
    const r0 = G.rot.slice(), k0 = G.k;
    const dl = ((r1[0] - r0[0] + 540) % 360) - 180;
    const hop = Math.min(0.45, Math.abs(dl) / 400 + Math.abs(r1[1] - r0[1]) / 300);
    overlaySel.interrupt('fly').transition('fly').duration(reducedMotion ? 0 : duration).ease(easeCubicInOut)
      .tween('fly', () => (t) => {
        G.rot = [r0[0] + dl * t, r0[1] + (r1[1] - r0[1]) * t, 0];
        // Pull back a little mid-flight on long trips, like a camera arc.
        G.k = Math.exp(Math.log(k0) + (Math.log(k1) - Math.log(k0)) * t) * (1 - hop * Math.sin(Math.PI * t));
        syncZoom();
        render();
      })
      .on('end', () => { if (done) done(); });
  }
  function flyToPoint(lon, lat, k) { G.auto = false; animate([-lon, -lat], k, 1200); }
  function flyTo(c, k) { flyToPoint(c.lon, c.lat, k ?? Math.max(G.k, 7)); }
  function reset() { animate([-10, -25], 1, 900, () => { G.auto = !reducedMotion; }); }
  function zoomBy(f) { overlaySel.transition().duration(reducedMotion ? 0 : 300).call(zoomer.scaleBy, f); }
  $('#zoom-in').addEventListener('click', () => zoomBy(1.8));
  $('#zoom-out').addEventListener('click', () => zoomBy(1 / 1.8));

  // Slow auto-rotation until the user interacts.
  let last = 0;
  timer((elapsed) => {
    const dt = Math.min(64, elapsed - last);
    last = elapsed;
    if (!G.auto || state.view !== 'globe' || document.hidden) return;
    G.rot[0] += dt * 0.0045;
    schedule();
  });

  function update() { schedule(); }
  function highlight() { if (state.selected) G.auto = false; schedule(); }

  return { resize, update, render: schedule, renderNow: render, highlight, flyTo, flyToPoint, reset, G, drawn: () => drawn, clustersAt, levelFor, earth };
})();

/* ================================================================== */
/* Groups (bubble) view                                                */
/* ================================================================== */
const groups = (() => {
  const svg = select('#bubbles');
  const linkLayer = svg.append('g').attr('class', 'links');
  const layer = svg.append('g');
  const crumbs = $('#breadcrumb');
  const empty = $('#groups-empty');
  const B = { w: 0, h: 0, nodes: [], hiddenCount: 0 };
  const COMPANY_CAP = 250;
  const TYPICAL = { Giant: 450, Large: 180, Medium: 60, Small: 20, Unknown: 90 };

  function resize() {
    const r = svg.node().getBoundingClientRect();
    B.w = r.width;
    B.h = r.height;
    svg.attr('viewBox', `0 0 ${B.w} ${B.h}`);
  }

  function nodesFor(pathArr) {
    const [sec, size] = pathArr;
    if (!sec) {
      const counts = new Map();
      visible.forEach((c) => counts.set(c.sector, (counts.get(c.sector) || 0) + 1));
      return SECTORS.filter((s) => counts.get(s.key)).map((s) => ({ kind: 'sector', id: `s:${s.key}`, label: s.name, sector: s.key, color: s.color, count: counts.get(s.key), value: counts.get(s.key) }));
    }
    if (!size) {
      const color = SECTOR_BY_KEY.get(sec).color;
      const counts = new Map();
      visible.forEach((c) => { if (c.sector === sec) counts.set(c.sizeGroup, (counts.get(c.sizeGroup) || 0) + 1); });
      return SIZES.filter((z) => counts.get(z.key)).map((z) => ({ kind: 'size', id: `z:${sec}:${z.key}`, label: z.key, sub: z.range, sector: sec, size: z.key, color, count: counts.get(z.key), value: counts.get(z.key) }));
    }
    const all = visible.filter((c) => c.sector === sec && c.sizeGroup === size).sort((a, b) => b.importance - a.importance);
    B.hiddenCount = Math.max(0, all.length - COMPANY_CAP);
    return all.slice(0, COMPANY_CAP).map((c) => ({
      kind: 'company', id: `c:${c.idx}`, label: c.name, company: c, color: c.sectorInfo.color,
      value: c.employees ? Math.sqrt(c.employees) : TYPICAL[c.sizeGroup]
    }));
  }

  function wrap(text, r, fs) {
    const maxChars = Math.max(4, Math.floor((r * 1.6) / (fs * 0.56)));
    const words = text.split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur + ' ' + w).trim().length <= maxChars) cur = (cur + ' ' + w).trim();
      else { if (cur) lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    const maxLines = Math.max(1, Math.floor((r * 1.3) / (fs * 1.15)));
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '…');
    }
    return lines.map((l) => (l.length > maxChars + 2 ? l.slice(0, maxChars) + '…' : l));
  }

  function renderCrumbs() {
    crumbs.replaceChildren();
    const parts = [{ label: `All types (${fmt.format(visible.length)})`, path: [] }];
    if (state.path[0]) {
      const s = SECTOR_BY_KEY.get(state.path[0]);
      parts.push({ label: `${s.name} (${fmt.format(visible.filter((c) => c.sector === s.key).length)})`, path: [s.key], color: s.color });
    }
    if (state.path[1]) {
      parts.push({ label: `${state.path[1]} (${fmt.format(visible.filter((c) => c.sector === state.path[0] && c.sizeGroup === state.path[1]).length)})`, path: state.path.slice() });
    }
    parts.forEach((p, i) => {
      if (i > 0) crumbs.append(el('span', 'sep', '›'));
      const last = i === parts.length - 1;
      const n = el(last ? 'span' : 'button', last ? 'crumb current' : 'crumb');
      if (p.color) n.append(swatch(p.color));
      n.append(document.createTextNode(p.label));
      if (last) n.setAttribute('aria-current', 'page');
      else {
        n.type = 'button';
        n.addEventListener('click', () => { state.path = p.path; render({ from: 'up' }); });
      }
      crumbs.append(n);
    });
  }

  function render(opts = {}) {
    if (!B.w) resize();
    while (state.path.length && nodesFor(state.path).length === 0) state.path = state.path.slice(0, -1);
    renderCrumbs();
    B.hiddenCount = 0;
    const nodes = nodesFor(state.path);
    empty.hidden = nodes.length > 0;
    const capNote = $('#groups-cap');
    capNote.hidden = !B.hiddenCount;
    capNote.textContent = B.hiddenCount ? `Showing the ${COMPANY_CAP} largest. ${fmt.format(B.hiddenCount)} more are in the List view.` : '';
    const level = state.path.length;
    const root = hierarchy({ children: nodes }).sum((d) => d.value || 0).sort((a, b) => b.value - a.value);
    pack().size([Math.max(10, B.w - 16), Math.max(10, B.h - 16)]).padding(level === 2 ? 3 : 10)(root);
    const leaves = (root.children || []).map((d) => ({ ...d.data, x: d.x + 8, y: d.y + 8, r: d.r }));
    B.nodes = leaves;

    const dur = opts.instant || reducedMotion ? 0 : 650;
    const from = opts.from && typeof opts.from === 'object' ? opts.from : null;
    const cx = B.w / 2, cy = B.h / 2;

    const sel = layer.selectAll('g.bubble').data(leaves, (d) => d.id);
    sel.exit().interrupt().transition().duration(dur * 0.6).style('opacity', 0)
      .attr('transform', (d) => (opts.from === 'up' ? `translate(${d.x},${d.y}) scale(0.4)` : `translate(${d.x + (d.x - cx) * 0.4},${d.y + (d.y - cy) * 0.4}) scale(1.3)`))
      .remove();

    const enter = sel.enter().append('g')
      .attr('class', (d) => `bubble ${d.kind}` + (d.kind === 'company' && d.company.sizeGroup === 'Unknown' ? ' hollow' : ''))
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-label', (d) => (d.kind === 'company' ? `${d.label}, ${d.company.sectorInfo.name}, ${d.company.sizeGroup}` : `${d.label}: ${d.count} companies`))
      .attr('transform', (d) => (from ? `translate(${from.x},${from.y}) scale(0.05)` : `translate(${d.x},${d.y}) scale(0.6)`))
      .style('opacity', 0);
    enter.append('circle').attr('class', 'glow');
    enter.append('circle').attr('class', 'body');
    enter.append('text').attr('class', 'label');
    enter.on('click', (ev, d) => activate(d))
      .on('keydown', (ev, d) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); activate(d); } })
      .on('pointerenter', (ev, d) => { if (ev.pointerType !== 'touch') nodeTip(ev, d); })
      .on('pointermove', moveTip)
      .on('pointerleave', hideTip);

    const all = enter.merge(sel);
    all.each(function (d) {
      const g = select(this);
      const hollow = d.kind === 'company' && d.company.sizeGroup === 'Unknown';
      g.select('.glow').attr('r', d.r).attr('fill', d.color);
      g.select('.body').attr('r', d.r).attr('fill', hollow ? 'rgba(7,11,20,0.6)' : d.color).attr('stroke', d.color).attr('stroke-dasharray', hollow ? '4 3' : null);
      const text = g.select('.label');
      text.selectAll('tspan').remove();
      const fs = Math.max(9, Math.min(d.kind === 'company' ? 15 : 20, d.r / (d.kind === 'company' ? 3.6 : 4.4)));
      if (d.r < 16) return;
      const lines = wrap(d.label, d.r, fs);
      const extra = d.kind === 'company'
        ? (d.r > 34 ? [employeesText(d.company, true)] : [])
        : [`${fmt.format(d.count)} ${d.count === 1 ? 'company' : 'companies'}`, ...(d.kind === 'size' && d.r > 50 ? [d.sub] : [])];
      const subFs = Math.max(9, fs * 0.72);
      for (let i = extra.length - 1; i >= 0; i--) if (extra[i].length * subFs * 0.55 > d.r * 1.75) extra.splice(i, 1);
      const lh = fs * 1.15;
      const y0 = -((lines.length + extra.length - 1) * lh) / 2;
      lines.forEach((l, i) => text.append('tspan').attr('x', 0).attr('y', y0 + i * lh).attr('class', 'main').style('font-size', `${fs}px`).text(l));
      extra.forEach((l, i) => text.append('tspan').attr('x', 0).attr('y', y0 + (lines.length + i) * lh).attr('class', 'sub').style('font-size', `${subFs}px`).text(l));
    });
    all.interrupt().transition().duration(dur).ease(easeCubicInOut).attr('transform', (d) => `translate(${d.x},${d.y})`).style('opacity', 1);
    highlight(dur);
  }

  function nodeTip(ev, d) {
    if (d.kind === 'company') return companyTip(ev.clientX, ev.clientY, d.company);
    const s = SECTOR_BY_KEY.get(d.sector);
    const lines = d.kind === 'sector'
      ? [s.name, `${fmt.format(d.count)} matching companies`, 'Click to see size groups']
      : [s.name, `${d.label}: ${d.sub}`, `${fmt.format(d.count)} matching · click to list`];
    showTip(ev.clientX, ev.clientY, d.label, d.color, lines);
  }

  function activate(d) {
    hideTip();
    if (d.kind === 'sector') { state.path = [d.sector]; render({ from: d }); }
    else if (d.kind === 'size') { state.path = [d.sector, d.size]; render({ from: d }); }
    else selectCompany(d.company);
  }

  function highlight(delay = 0) {
    const s = state.selected;
    const rel = new Set(relatedOf(s));
    layer.selectAll('g.bubble')
      .classed('selected', (d) => d.kind === 'company' && d.company === s)
      .classed('related', (d) => d.kind === 'company' && rel.has(d.company));
    const pos = new Map(B.nodes.filter((n) => n.kind === 'company').map((n) => [n.company, n]));
    const a = s && pos.get(s);
    const links = a ? [...rel].filter((r) => pos.has(r)).map((r) => {
      const b = pos.get(r);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.hypot(b.x - a.x, b.y - a.y) * 0.25;
      return { id: `${s.idx}-${r.idx}`, d: `M${a.x},${a.y}Q${mx},${my} ${b.x},${b.y}`, color: s.sectorInfo.color };
    }) : [];
    linkLayer.selectAll('path').data(links, (l) => l.id).join(
      (en) => en.append('path').attr('class', 'link').style('opacity', 0).call((p) => p.transition().delay(delay).duration(300).style('opacity', 1)),
      (up) => up,
      (ex) => ex.remove()
    ).attr('d', (l) => l.d).attr('stroke', (l) => l.color);
  }

  return { render, resize, highlight, B };
})();

/* ================================================================== */
/* List view: every matching company in a fast, sortable table         */
/* ================================================================== */
const list = (() => {
  const scroller = $('#list-scroll');
  const spacer = $('#list-spacer');
  const filterInput = $('#list-filter');
  const countEl = $('#list-count');
  const ROW = 44;
  let rows = [];
  let sortKey = 'importance', sortDir = -1;
  const pool = [];
  const normText = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const sorters = {
    importance: (a, b) => a.importance - b.importance,
    name: (a, b) => a.name.localeCompare(b.name),
    sector: (a, b) => a.sectorInfo.name.localeCompare(b.sectorInfo.name) || b.importance - a.importance,
    country: (a, b) => a.country.localeCompare(b.country) || b.importance - a.importance,
    employees: (a, b) => (a.employees ?? -1) - (b.employees ?? -1),
    founded: (a, b) => (a.founded ?? 9999) - (b.founded ?? 9999)
  };

  document.querySelectorAll('.list-cols button[data-sort]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.sort;
      if (sortKey === k) sortDir = -sortDir;
      else { sortKey = k; sortDir = ['name', 'sector', 'country', 'founded'].includes(k) ? 1 : -1; }
      document.querySelectorAll('.list-cols button[data-sort]').forEach((x) => x.setAttribute('aria-sort', x.dataset.sort === sortKey ? (sortDir > 0 ? 'ascending' : 'descending') : 'none'));
      refresh();
    });
  });
  let ft;
  filterInput.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(refresh, 120); });
  scroller.addEventListener('scroll', () => requestAnimationFrame(draw), { passive: true });

  function refresh() {
    const q = normText(filterInput.value.trim());
    rows = q ? visible.filter((c) => c._key.includes(q) || normText(c.city).includes(q) || normText(c.country).includes(q)) : visible.slice();
    const f = sorters[sortKey];
    rows.sort((a, b) => sortDir * f(a, b));
    spacer.style.height = `${rows.length * ROW}px`;
    countEl.textContent = `${fmt.format(rows.length)} companies`;
    draw();
  }

  function makeRow() {
    const r = el('div', 'lrow');
    r.setAttribute('role', 'row');
    r.tabIndex = 0;
    const cell = (cls) => { const c = el('span', cls); c.setAttribute('role', 'cell'); return c; };
    const name = cell('c-name');
    const sw = el('span', 'swatch');
    const nm = el('span', 'nm');
    name.append(sw, nm);
    const sec = cell('c-sector'), ctry = cell('c-country'), emp = cell('c-emp'), fnd = cell('c-founded');
    r.append(name, sec, ctry, emp, fnd);
    r.addEventListener('click', () => { if (r._c) selectCompany(r._c); });
    r.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && r._c) { ev.preventDefault(); selectCompany(r._c); } });
    r._parts = { sw, nm, sec, ctry, emp, fnd };
    spacer.append(r);
    return r;
  }

  function draw() {
    const top = scroller.scrollTop, h = scroller.clientHeight || 600;
    const first = Math.max(0, Math.floor(top / ROW) - 6);
    const last = Math.min(rows.length, Math.ceil((top + h) / ROW) + 6);
    const need = last - first;
    while (pool.length < need) pool.push(makeRow());
    pool.forEach((r, i) => {
      const c = rows[first + i];
      if (i >= need || !c) { r.hidden = true; r._c = null; return; }
      r.hidden = false;
      r._c = c;
      r.style.transform = `translateY(${(first + i) * ROW}px)`;
      const p = r._parts;
      const hollow = c.sizeGroup === 'Unknown';
      p.sw.className = 'swatch' + (hollow ? ' hollow' : '');
      p.sw.style.background = hollow ? 'transparent' : c.sectorInfo.color;
      p.sw.style.borderColor = c.sectorInfo.color;
      p.nm.textContent = c.name;
      p.sec.textContent = c.sectorInfo.short;
      p.ctry.textContent = `${c.city}, ${c.country}`;
      p.emp.textContent = c.employees ? `${fmt.format(c.employees)}${c.employeesYear ? ` (${c.employeesYear})` : ''}` : 'Unknown';
      p.fnd.textContent = c.founded ?? '—';
      r.classList.toggle('selected', c === state.selected);
      r.setAttribute('aria-selected', String(c === state.selected));
    });
  }

  function scrollTo(c) {
    let i = rows.indexOf(c);
    if (i < 0) { filterInput.value = ''; refresh(); i = rows.indexOf(c); }
    if (i >= 0) scroller.scrollTop = Math.max(0, i * ROW - scroller.clientHeight / 3);
    draw();
  }

  return { refresh, highlight: () => draw(), scrollTo, rows: () => rows };
})();

/* ================================================================== */
/* Company of the day (sponsored banner)                               */
/* ================================================================== */
function buildSponsorBanner() {
  const box = $('#sponsor');
  const body = $('#sponsor-body');
  let dismissed = false;
  try { dismissed = sessionStorage.getItem('sponsor-dismissed') === todayKey(); } catch { /* storage blocked */ }
  if (dismissed) { box.hidden = true; return; }
  body.replaceChildren();
  if (sponsor) {
    box.classList.add('active');
    body.append(el('strong', 'sp-name', sponsor.name));
    if (sponsor.tagline) body.append(el('span', 'sp-tag', sponsor.tagline));
    if (sponsor.company) {
      const b = el('button', 'sp-btn', 'Show on map');
      b.type = 'button';
      b.addEventListener('click', () => { setView('globe'); focusCompany(sponsor.company); });
      body.append(b);
    }
    if (sponsor.url) {
      const a = el('a', 'sp-btn', 'Visit ↗');
      a.href = sponsor.url;
      a.target = '_blank';
      a.rel = 'sponsored noopener noreferrer';
      body.append(a);
    }
  } else {
    box.classList.add('vacant');
    const contact = SPONSORS.contact || {};
    const text = typeof contact.text === 'string' && contact.text.trim() ? contact.text.trim().slice(0, 140) : 'This spot is available: feature your company here for a day.';
    body.append(el('span', 'sp-tag', text));
    const url = safeUrl(contact.url);
    if (url) {
      const a = el('a', 'sp-btn', 'Get featured ↗');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      body.append(a);
    }
  }
  box.hidden = false;
  $('#sponsor-close').addEventListener('click', () => {
    box.hidden = true;
    try { sessionStorage.setItem('sponsor-dismissed', todayKey()); } catch { /* storage blocked */ }
  });
}

/* ================================================================== */
/* View switching                                                      */
/* ================================================================== */
function setView(v) {
  if (state.view === v) return;
  state.view = v;
  hideTip();
  document.querySelectorAll('.view-switch button').forEach((b) => {
    const on = b.dataset.view === v;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  for (const name of ['globe', 'groups', 'list']) $(`#${name}-view`).classList.toggle('active', v === name);
  $('#legend').hidden = v !== 'globe';
  $('#quick-chips').hidden = v === 'list';
  if (v === 'groups') { groups.resize(); groups.render({ instant: true }); }
  else if (v === 'list') list.refresh();
  else { globe.resize(); globe.render(); }
  if (state.selected) renderPanel(state.selected);
}
document.querySelectorAll('.view-switch button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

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
  if (!hits.length) {
    results.append(el('li', 'none', 'No company found'));
  } else {
    hits.forEach((c, i) => {
      const li = el('li');
      li.id = `result-${i}`;
      li.setAttribute('role', 'option');
      li.append(swatch(c.sectorInfo.color), el('span', 'r-name', c.name), el('span', 'r-meta', `${c.sectorInfo.name} · ${c.city}, ${c.country}`));
      li.addEventListener('mousedown', (ev) => { ev.preventDefault(); choose(c); });
      results.append(li);
    });
  }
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
  if (coarsePointer) searchInput.blur();
  closeDrawer();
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

/* ================================================================== */
/* Mobile drawer, reset, keyboard, resize                              */
/* ================================================================== */
const drawer = $('#filters');
const backdrop = $('#backdrop');
function closeDrawer() { drawer.classList.remove('open'); backdrop.hidden = true; $('#filters-toggle').setAttribute('aria-expanded', 'false'); }
$('#filters-toggle').addEventListener('click', () => {
  const open = !drawer.classList.contains('open');
  drawer.classList.toggle('open', open);
  backdrop.hidden = !open;
  $('#filters-toggle').setAttribute('aria-expanded', String(open));
});
$('#filters-close').addEventListener('click', closeDrawer);
backdrop.addEventListener('click', closeDrawer);

$('#reset').addEventListener('click', () => {
  resetFilterState();
  state.path = [];
  searchInput.value = '';
  $('#list-filter').value = '';
  results.hidden = true;
  closePanel();
  applyFilters();
  globe.reset();
  toast('Map reset.');
});

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (drawer.classList.contains('open')) closeDrawer();
  else if (panel.classList.contains('open')) closePanel();
});

new ResizeObserver(() => {
  globe.resize();
  if (state.view === 'groups') { groups.resize(); groups.render({ instant: true }); }
  else groups.B.w = 0;
  if (state.view === 'list') list.highlight();
}).observe(stage);

/* ================================================================== */
/* Start                                                               */
/* ================================================================== */
buildFilters();
buildLegend();
buildSponsorBanner();
$('#data-note').textContent = `${fmt.format(companies.length)} companies in ${new Set(companies.map((c) => c.country)).size} countries. Employee numbers are approximate and labelled with the year they refer to; “Unknown” means no reliable figure.`;
globe.resize();
applyFilters();
document.body.classList.add('ready');

// Read-only hooks used by the automated browser tests.
window.__companiesMap = Object.freeze({
  state, companies, visible: () => visible, globe, groups, list, focusCompany, setView, selectCompany, sponsor
});
