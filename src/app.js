// World Companies Map — application code.
// Bundled with only the d3 modules it needs into index.html by scripts/build.mjs.
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity } from 'd3-zoom';
import 'd3-transition';
import { geoOrthographic, geoPath, geoGraticule10, geoDistance } from 'd3-geo';
import { hierarchy, pack } from 'd3-hierarchy';
import { easeCubicInOut } from 'd3-ease';
import { timer } from 'd3-timer';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */
const SECTORS = [
  { name: 'Technology', color: '#38bdf8' },
  { name: 'Finance', color: '#facc15' },
  { name: 'Healthcare', color: '#fb7185' },
  { name: 'Energy and utilities', color: '#fb923c' },
  { name: 'Consumer goods and retail', color: '#c084fc' },
  { name: 'Industrial and manufacturing', color: '#2dd4bf' },
  { name: 'Automotive and transport', color: '#e2e8f0' },
  { name: 'Media and telecom', color: '#818cf8' },
  { name: 'Food and agriculture', color: '#4ade80' },
  { name: 'Materials and construction', color: '#d6a26c' }
];
const SECTOR_BY_NAME = new Map(SECTORS.map((s) => [s.name, s]));

const SIZES = [
  { key: 'Giant', range: '100,000 or more employees', r: 7 },
  { key: 'Large', range: '10,000 to 99,999 employees', r: 5.2 },
  { key: 'Medium', range: '1,000 to 9,999 employees', r: 3.9 },
  { key: 'Small', range: 'under 1,000 employees', r: 3 },
  { key: 'Unknown', range: 'employee count not known', r: 4.2 }
];
const SIZE_BY_KEY = new Map(SIZES.map((s) => [s.key, s]));
const OWNERSHIP = ['All', 'Public', 'Private'];

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
const fmt = new Intl.NumberFormat('en-US');

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */
function readJson(id) {
  const node = document.getElementById(id);
  try {
    return JSON.parse(node.textContent);
  } catch (err) {
    showFatal(`Could not read the ${id} block: ${err.message}`);
    throw err;
  }
}

function sizeFromEmployees(n) {
  if (n >= 100000) return 'Giant';
  if (n >= 10000) return 'Large';
  if (n >= 1000) return 'Medium';
  return 'Small';
}

function safeUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

const RAW = readJson('company-data');
const WORLD = readJson('world-shapes');

const companies = RAW.map((c, i) => {
  const hasEmployees = typeof c.employees === 'number' && c.employees > 0;
  const sizeGroup = hasEmployees
    ? sizeFromEmployees(c.employees)
    : SIZE_BY_KEY.has(c.size) ? c.size : 'Unknown';
  if (hasEmployees && c.size && c.size !== sizeGroup) {
    console.warn(`${c.name}: size "${c.size}" does not match ${c.employees} employees; using ${sizeGroup}.`);
  }
  return {
    ...c,
    id: i,
    employees: hasEmployees ? c.employees : null,
    sizeGroup,
    sectorInfo: SECTOR_BY_NAME.get(c.sector),
    url: safeUrl(c.website),
    children: [],
    parentObj: null
  };
}).filter((c) => {
  const ok = c.sectorInfo && Number.isFinite(c.lat) && Number.isFinite(c.lon);
  if (!ok) console.warn(`Skipping ${c.name}: unknown sector or missing coordinates.`);
  return ok;
});

const byName = new Map(companies.map((c) => [c.name, c]));
for (const c of companies) {
  if (c.parent && byName.has(c.parent) && c.parent !== c.name) {
    c.parentObj = byName.get(c.parent);
    c.parentObj.children.push(c);
  }
}
const relatedOf = (c) => (c ? [c.parentObj, ...c.children].filter(Boolean) : []);

/* ------------------------------------------------------------------ */
/* State and filtering                                                 */
/* ------------------------------------------------------------------ */
const defaultState = () => ({
  view: 'globe',
  sectors: new Set(SECTORS.map((s) => s.name)),
  sizes: new Set(SIZES.map((s) => s.key)),
  country: '',
  own: 'All',
  selected: null,
  path: []
});
const state = defaultState();
let visible = companies.slice();

function matches(c, skip) {
  return (skip === 'sector' || state.sectors.has(c.sector)) &&
    (skip === 'size' || state.sizes.has(c.sizeGroup)) &&
    (!state.country || c.country === state.country) &&
    (state.own === 'All' || c.ownership === state.own);
}

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */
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
function showFatal(msg) {
  const box = document.getElementById('fatal');
  if (box) { box.textContent = msg; box.hidden = false; }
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
  return short
    ? `≈${fmt.format(c.employees)} (${c.employeesYear ?? 'year unknown'})`
    : `≈ ${fmt.format(c.employees)} (approximate, ${c.employeesYear ?? 'year unknown'})`;
}

/* Tooltip ------------------------------------------------------------ */
function showTip(ev, title, color, lines, hollow) {
  tip.replaceChildren();
  tip.append(el('strong', null, title));
  for (const [i, line] of lines.entries()) {
    const row = el('div', i === 0 ? 'tip-sector' : 'tip-meta');
    if (i === 0 && color) row.append(swatch(color, hollow));
    row.append(document.createTextNode(line));
    tip.append(row);
  }
  tip.hidden = false;
  moveTip(ev);
}
function companyTip(ev, c) {
  showTip(ev, c.name, c.sectorInfo.color, [
    c.sector,
    `${c.sizeGroup === 'Unknown' ? 'Size unknown' : c.sizeGroup} · ${employeesText(c, true)} employees`,
    `${c.city}, ${c.country}`
  ], c.sizeGroup === 'Unknown');
}
function moveTip(ev) {
  if (tip.hidden) return;
  const r = stage.getBoundingClientRect();
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = ev.clientX - r.left + 14, y = ev.clientY - r.top + 14;
  if (x + tw > r.width - 8) x = ev.clientX - r.left - tw - 14;
  if (y + th > r.height - 8) y = ev.clientY - r.top - th - 14;
  tip.style.transform = `translate(${Math.max(4, x)}px, ${Math.max(4, y)}px)`;
}
function hideTip() { tip.hidden = true; }

/* ------------------------------------------------------------------ */
/* Filters UI                                                          */
/* ------------------------------------------------------------------ */
const sectorInputs = new Map();
const sectorCounts = new Map();
const sizeInputs = new Map();
const sizeCounts = new Map();

function buildFilters() {
  const sectorBox = $('#sector-filters');
  for (const s of SECTORS) {
    const label = el('label', 'check');
    const input = el('input');
    input.type = 'checkbox';
    input.checked = true;
    input.value = s.name;
    input.addEventListener('change', () => {
      input.checked ? state.sectors.add(s.name) : state.sectors.delete(s.name);
      applyFilters();
    });
    const n = el('span', 'n');
    label.append(input, swatch(s.color), el('span', 'lab', s.name), n);
    sectorBox.append(label);
    sectorInputs.set(s.name, input);
    sectorCounts.set(s.name, n);
  }
  $('#sectors-all').addEventListener('click', () => setAllSectors(true));
  $('#sectors-none').addEventListener('click', () => setAllSectors(false));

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
  const countries = [...new Set(companies.map((c) => c.country))].sort((a, b) => a.localeCompare(b));
  const all = el('option', null, `All countries (${countries.length})`);
  all.value = '';
  countrySel.append(all);
  for (const name of countries) {
    const o = el('option', null, `${name} (${companies.filter((c) => c.country === name).length})`);
    o.value = name;
    countrySel.append(o);
  }
  countrySel.addEventListener('change', () => { state.country = countrySel.value; applyFilters(); });

  const ownBox = $('#own-filters');
  for (const o of OWNERSHIP) {
    const b = el('button', null, o === 'All' ? 'All' : o);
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

function setAllSectors(on) {
  for (const [name, input] of sectorInputs) {
    input.checked = on;
    on ? state.sectors.add(name) : state.sectors.delete(name);
  }
  applyFilters();
}

function updateCounts() {
  $('#count').textContent = `${visible.length} of ${companies.length} companies match`;
  for (const s of SECTORS) {
    sectorCounts.get(s.name).textContent = companies.filter((c) => c.sector === s.name && matches(c, 'sector')).length;
  }
  for (const z of SIZES) {
    sizeCounts.get(z.key).textContent = companies.filter((c) => c.sizeGroup === z.key && matches(c, 'size')).length;
  }
}

function applyFilters() {
  visible = companies.filter((c) => matches(c));
  updateCounts();
  globe.update();
  groups.render({ instant: false });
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

/* ------------------------------------------------------------------ */
/* Legend                                                              */
/* ------------------------------------------------------------------ */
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
  const legend = $('#legend');
  const toggle = $('#legend-toggle');
  if (window.innerWidth < 760) legend.classList.add('collapsed');
  toggle.setAttribute('aria-expanded', String(!legend.classList.contains('collapsed')));
  toggle.addEventListener('click', () => {
    legend.classList.toggle('collapsed');
    toggle.setAttribute('aria-expanded', String(!legend.classList.contains('collapsed')));
  });
}

/* ------------------------------------------------------------------ */
/* Side panel                                                          */
/* ------------------------------------------------------------------ */
const panel = $('#panel');
const panelBody = $('#panel-body');

function relatedButton(r) {
  const b = el('button', 'link-btn');
  b.type = 'button';
  b.append(swatch(r.sectorInfo.color), document.createTextNode(r.name));
  if (!matches(r)) b.append(el('span', 'muted', ' (hidden by filters)'));
  b.addEventListener('click', () => focusCompany(r));
  return b;
}

function renderPanel(c) {
  panelBody.replaceChildren();
  const chip = el('div', 'sector-chip');
  chip.append(swatch(c.sectorInfo.color), document.createTextNode(c.sector));
  const h = el('h2', null, c.name);
  h.id = 'panel-title';
  panelBody.append(chip, h, el('p', 'industry', c.industry || 'Industry unknown'));
  panelBody.append(el('p', 'desc', c.description || 'No description available.'));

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

  if (c.parentObj) row('Parent company', relatedButton(c.parentObj));
  else row('Parent company', c.parent ? `${c.parent} (not in this map)` : 'None');

  if (c.children.length) {
    const box = el('div', 'related-list');
    c.children.forEach((k) => box.append(relatedButton(k)));
    row('Subsidiaries in this map', box);
  }
  row('Map position', `${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}° (HQ city)`);
  panelBody.append(dl);

  if (c.url) {
    const a = el('a', 'site-link', `Visit website — ${new URL(c.url).hostname.replace(/^www\./, '')} ↗`);
    a.href = c.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    panelBody.append(a);
  } else {
    panelBody.append(el('p', 'muted', 'Website: Unknown'));
  }
  if (!matches(c)) panelBody.append(el('p', 'muted note', 'This company is hidden by the current filters.'));
}

function selectCompany(c) {
  state.selected = c;
  if (!c) {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
  } else {
    renderPanel(c);
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    panel.scrollTop = 0;
  }
  globe.highlight();
  groups.highlight();
}

function focusCompany(c) {
  if (!matches(c)) {
    resetFilterState();
    applyFilters();
    toast(`Filters were cleared to show ${c.name}.`);
  }
  selectCompany(c);
  if (state.view === 'globe') globe.flyTo(c);
  else {
    state.path = [c.sector, c.sizeGroup];
    groups.render({});
  }
}

$('#panel-close').addEventListener('click', () => selectCompany(null));

/* ------------------------------------------------------------------ */
/* Globe view                                                          */
/* ------------------------------------------------------------------ */
const globe = (() => {
  const svg = select('#globe');
  const projection = geoOrthographic().clipAngle(90).precision(0.6);
  const path = geoPath(projection);
  const graticule = geoGraticule10();
  const G = { w: 0, h: 0, base: 200, k: 1, rot: [-10, -22, 0], auto: !reducedMotion, lastK: -1, ox: 0, oy: 0 };

  const atmo = svg.append('circle').attr('class', 'atmo');
  const sphere = svg.append('path').attr('class', 'sphere');
  const grat = svg.append('path').attr('class', 'graticule');
  const land = svg.append('path').attr('class', 'land');
  const borders = svg.append('path').attr('class', 'borders');
  const linkLayer = svg.append('g').attr('class', 'links');
  const leaders = svg.append('path').attr('class', 'leaders');
  const anchors = svg.append('path').attr('class', 'anchors');
  const dotLayer = svg.append('g').attr('class', 'dots');
  const ring = svg.append('circle').attr('class', 'sel-ring').attr('r', 0).style('display', 'none');

  const landShape = WORLD.land;
  const borderShape = WORLD.borders;
  let dots = dotLayer.selectAll('g.dot');
  let items = [];

  // Pan and zoom: changing scale zooms; dragging at the same scale rotates.
  const zoomer = d3zoom()
    .scaleExtent([0.75, 18])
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
  svg.call(zoomer).on('dblclick.zoom', null);

  function syncZoom() {
    const t = zoomIdentity.scale(G.k);
    svg.node().__zoom = t;
    G.prevT = t;
  }

  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; render(); });
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    G.w = r.width;
    G.h = r.height;
    G.base = Math.max(120, Math.min(G.w, G.h) * 0.42);
    svg.attr('viewBox', `0 0 ${G.w} ${G.h}`);
    schedule();
  }

  function radiusScale() { return Math.max(0.85, Math.min(1.9, 0.8 + 0.22 * Math.sqrt(G.k))); }

  function update() {
    items = visible;
    dots = dotLayer.selectAll('g.dot').data(items, (d) => d.id).join((enter) => {
      const g = enter.append('g')
        .attr('class', (d) => 'dot' + (d.sizeGroup === 'Unknown' ? ' hollow' : ''))
        .attr('role', 'button')
        .attr('aria-label', (d) => `${d.name}, ${d.sector}, ${d.city}`);
      g.append('circle').attr('class', 'halo').attr('fill', (d) => d.sectorInfo.color);
      g.append('circle').attr('class', 'core')
        .attr('fill', (d) => (d.sizeGroup === 'Unknown' ? 'transparent' : d.sectorInfo.color))
        .attr('stroke', (d) => (d.sizeGroup === 'Unknown' ? d.sectorInfo.color : null));
      g.append('circle').attr('class', 'hit');
      g.on('pointerenter', (ev, d) => { if (ev.pointerType !== 'touch') companyTip(ev, d); })
        .on('pointermove', moveTip)
        .on('pointerleave', hideTip)
        .on('click', (ev, d) => { ev.stopPropagation(); G.auto = false; hideTip(); selectCompany(d); });
      return g;
    });
    G.lastK = -1;
    schedule();
  }

  function layout() {
    const center = [-G.rot[0], -G.rot[1]];
    const rs = radiusScale();
    const gap = coarsePointer ? 6 : 2.5;
    const list = [];
    for (const c of items) {
      if (geoDistance([c.lon, c.lat], center) > Math.PI / 2 - 0.03) { c._vis = false; continue; }
      const p = projection([c.lon, c.lat]);
      const a = c.id * 2.399963; // golden-angle seed separates identical points deterministically
      c._vis = true;
      c._ax = p[0]; c._ay = p[1];
      c._x = p[0] + Math.cos(a) * 0.4;
      c._y = p[1] + Math.sin(a) * 0.4;
      c._r = SIZE_BY_KEY.get(c.sizeGroup).r * rs;
      list.push(c);
    }
    // Spread out overlapping dots so each one stays clickable.
    for (let it = 0; it < 60; it++) {
      let moved = false;
      list.sort((a, b) => a._x - b._x);
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          const min = a._r + b._r + gap;
          if (b._x - a._x > min) break;
          let dx = b._x - a._x, dy = b._y - a._y;
          const d2 = dx * dx + dy * dy;
          if (d2 < min * min) {
            const d = Math.sqrt(d2) || 0.01;
            const push = (min - d) / 2 / d + 0.001;
            dx *= push; dy *= push;
            a._x -= dx; a._y -= dy; b._x += dx; b._y += dy;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    return list;
  }

  function render() {
    // Keep the globe in the free area when the details panel covers part of the stage.
    let tx = 0, ty = 0;
    if (state.selected && panel.classList.contains('open')) {
      if (G.w > 760) tx = -Math.min(380, G.w) / 2;
      else ty = -Math.min(panel.offsetHeight, G.h * 0.64) / 2;
    }
    G.ox += (tx - G.ox) * (reducedMotion ? 1 : 0.18);
    G.oy += (ty - G.oy) * (reducedMotion ? 1 : 0.18);
    if (Math.abs(tx - G.ox) > 0.5 || Math.abs(ty - G.oy) > 0.5) schedule();
    else { G.ox = tx; G.oy = ty; }
    const cx = G.w / 2 + G.ox, cy = G.h / 2 + G.oy;
    projection.translate([cx, cy]).scale(G.base * G.k).rotate(G.rot);
    const R = G.base * G.k;
    atmo.attr('cx', cx).attr('cy', cy).attr('r', R * 1.09);
    sphere.attr('d', path({ type: 'Sphere' }));
    grat.attr('d', path(graticule));
    land.attr('d', path(landShape));
    borders.attr('d', path(borderShape));

    layout();
    const rs = radiusScale();
    if (rs !== G.lastK) {
      G.lastK = rs;
      const gap = coarsePointer ? 6 : 2.5;
      dots.each(function (d) {
        const r = SIZE_BY_KEY.get(d.sizeGroup).r * rs;
        const g = select(this);
        g.select('.halo').attr('r', r * 2.3);
        g.select('.core').attr('r', r);
        g.select('.hit').attr('r', r + gap / 2 + (coarsePointer ? 4 : 1));
      });
    }
    let lead = '', anc = '';
    dots.each(function (d) {
      if (!d._vis) { this.style.display = 'none'; return; }
      this.style.display = '';
      this.setAttribute('transform', `translate(${d._x.toFixed(1)},${d._y.toFixed(1)})`);
      if (Math.hypot(d._x - d._ax, d._y - d._ay) > d._r * 0.8) {
        lead += `M${d._ax.toFixed(1)},${d._ay.toFixed(1)}L${d._x.toFixed(1)},${d._y.toFixed(1)}`;
        anc += `M${(d._ax - 1.3).toFixed(1)},${d._ay.toFixed(1)}a1.3,1.3 0 1,0 2.6,0a1.3,1.3 0 1,0 -2.6,0`;
      }
    });
    leaders.attr('d', lead || null);
    anchors.attr('d', anc || null);
    drawSelection();
  }

  function drawSelection() {
    const s = state.selected;
    if (!s || !items.includes(s) || !s._vis) {
      ring.style('display', 'none');
    } else {
      ring.style('display', null).attr('cx', s._x).attr('cy', s._y).attr('r', s._r + 5)
        .attr('stroke', s.sectorInfo.color);
    }
    const rel = s && items.includes(s) ? relatedOf(s).filter((r) => items.includes(r)) : [];
    const links = rel.map((r) => {
      let d;
      if (s._vis && r._vis) {
        const mx = (s._x + r._x) / 2, my = (s._y + r._y) / 2;
        const dx = r._x - s._x, dy = r._y - s._y;
        const len = Math.hypot(dx, dy) || 1;
        const lift = Math.min(120, 12 + len * 0.25);
        // Bend the curve away from the globe's centre so it reads as an arc.
        let nx = -dy / len, ny = dx / len;
        if ((mx - G.w / 2 - G.ox) * nx + (my - G.h / 2 - G.oy) * ny < 0) { nx = -nx; ny = -ny; }
        d = `M${s._x},${s._y}Q${mx + nx * lift},${my + ny * lift} ${r._x},${r._y}`;
      } else {
        d = path({ type: 'LineString', coordinates: [[s.lon, s.lat], [r.lon, r.lat]] });
      }
      return { id: `${s.id}-${r.id}`, d, color: s.sectorInfo.color };
    }).filter((l) => l.d);
    linkLayer.selectAll('path').data(links, (l) => l.id).join('path')
      .attr('class', 'link').attr('d', (l) => l.d).attr('stroke', (l) => l.color);
  }

  function highlight() {
    const s = state.selected;
    const rel = new Set(relatedOf(s));
    dots.classed('selected', (d) => d === s).classed('related', (d) => rel.has(d));
    if (s) G.auto = false;
    drawSelection();
    schedule();
  }

  function flyTo(c, kTarget) {
    G.auto = false;
    const r0 = G.rot.slice();
    const k0 = G.k;
    const dl = ((-c.lon - r0[0] + 540) % 360) - 180;
    const k1 = kTarget ?? Math.max(G.k, 2.6);
    const p1 = -c.lat;
    svg.interrupt('fly').transition('fly').duration(reducedMotion ? 0 : 1100).ease(easeCubicInOut)
      .tween('fly', () => (t) => {
        G.rot = [r0[0] + dl * t, r0[1] + (p1 - r0[1]) * t, 0];
        G.k = k0 + (k1 - k0) * t;
        syncZoom();
        render();
      });
  }

  function reset() {
    svg.interrupt('fly');
    const r0 = G.rot.slice(), k0 = G.k;
    const target = [-10, -22];
    const dl = ((target[0] - r0[0] + 540) % 360) - 180;
    svg.transition('fly').duration(reducedMotion ? 0 : 900).ease(easeCubicInOut)
      .tween('fly', () => (t) => {
        G.rot = [r0[0] + dl * t, r0[1] + (target[1] - r0[1]) * t, 0];
        G.k = k0 + (1 - k0) * t;
        syncZoom();
        render();
      })
      .on('end', () => { G.auto = !reducedMotion; });
  }

  function zoomBy(f) {
    svg.transition().duration(reducedMotion ? 0 : 300).call(zoomer.scaleBy, f);
  }

  // Slow auto-rotation until the user interacts.
  let last = 0;
  timer((elapsed) => {
    const dt = elapsed - last;
    last = elapsed;
    if (!G.auto || state.view !== 'globe' || document.hidden) return;
    G.rot[0] += dt * 0.004;
    schedule();
  });

  $('#zoom-in').addEventListener('click', () => zoomBy(1.6));
  $('#zoom-out').addEventListener('click', () => zoomBy(1 / 1.6));

  return { resize, update, render: schedule, renderNow: render, highlight, flyTo, reset, G, items: () => items };
})();

/* ------------------------------------------------------------------ */
/* Groups (bubble) view                                                */
/* ------------------------------------------------------------------ */
const groups = (() => {
  const svg = select('#bubbles');
  const linkLayer = svg.append('g').attr('class', 'links');
  const layer = svg.append('g');
  const crumbs = $('#breadcrumb');
  const empty = $('#groups-empty');
  const B = { w: 0, h: 0, nodes: [] };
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
      return SECTORS.map((s) => {
        const count = visible.filter((c) => c.sector === s.name).length;
        return { kind: 'sector', id: `s:${s.name}`, label: s.name, sector: s.name, color: s.color, count, value: count };
      }).filter((n) => n.count > 0);
    }
    if (!size) {
      const color = SECTOR_BY_NAME.get(sec).color;
      return SIZES.map((z) => {
        const count = visible.filter((c) => c.sector === sec && c.sizeGroup === z.key).length;
        return { kind: 'size', id: `z:${sec}:${z.key}`, label: z.key, sub: z.range, sector: sec, size: z.key, color, count, value: count };
      }).filter((n) => n.count > 0);
    }
    return visible.filter((c) => c.sector === sec && c.sizeGroup === size).map((c) => ({
      kind: 'company', id: `c:${c.id}`, label: c.name, company: c, color: c.sectorInfo.color,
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
    const parts = [{ label: `All sectors (${visible.length})`, path: [] }];
    if (state.path[0]) {
      parts.push({ label: `${state.path[0]} (${visible.filter((c) => c.sector === state.path[0]).length})`, path: [state.path[0]], color: SECTOR_BY_NAME.get(state.path[0]).color });
    }
    if (state.path[1]) {
      parts.push({ label: `${state.path[1]} (${visible.filter((c) => c.sector === state.path[0] && c.sizeGroup === state.path[1]).length})`, path: state.path.slice() });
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
    // Step back up if the current level has become empty after filtering.
    while (state.path.length && nodesFor(state.path).length === 0) state.path = state.path.slice(0, -1);
    renderCrumbs();
    const nodes = nodesFor(state.path);
    empty.hidden = nodes.length > 0;
    const level = state.path.length;
    const root = hierarchy({ children: nodes }).sum((d) => d.value || 0).sort((a, b) => b.value - a.value);
    const pad = level === 2 ? 4 : 10;
    pack().size([Math.max(10, B.w - 16), Math.max(10, B.h - 16)]).padding(pad)(root);
    const leaves = (root.children || []).map((d) => ({ ...d.data, x: d.x + 8, y: d.y + 8, r: d.r }));
    B.nodes = leaves;

    const dur = opts.instant || reducedMotion ? 0 : 650;
    const from = opts.from && typeof opts.from === 'object' ? opts.from : null;
    const cx = B.w / 2, cy = B.h / 2;

    const sel = layer.selectAll('g.bubble').data(leaves, (d) => d.id);
    sel.exit().interrupt().transition().duration(dur * 0.6).style('opacity', 0)
      .attr('transform', function (d) {
        const dx = (d.x - cx) * 0.4, dy = (d.y - cy) * 0.4;
        return opts.from === 'up' ? `translate(${d.x},${d.y}) scale(0.4)` : `translate(${d.x + dx},${d.y + dy}) scale(1.3)`;
      }).remove();

    const enter = sel.enter().append('g')
      .attr('class', (d) => `bubble ${d.kind}` + (d.kind === 'company' && d.company.sizeGroup === 'Unknown' ? ' hollow' : ''))
      .attr('role', 'button')
      .attr('tabindex', 0)
      .attr('aria-label', (d) => (d.kind === 'company'
        ? `${d.label}, ${d.company.sector}, ${d.company.sizeGroup}`
        : `${d.label}: ${d.count} companies`))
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
      g.select('.body').attr('r', d.r)
        .attr('fill', hollow ? 'rgba(7,11,20,0.6)' : d.color)
        .attr('stroke', d.color)
        .attr('stroke-dasharray', hollow ? '4 3' : null);
      const text = g.select('.label');
      text.selectAll('tspan').remove();
      const fs = Math.max(9, Math.min(d.kind === 'company' ? 15 : 20, d.r / (d.kind === 'company' ? 3.6 : 4.4)));
      if (d.r < 16) return;
      const lines = wrap(d.label, d.r, fs);
      const extra = d.kind === 'company'
        ? (d.r > 34 ? [employeesText(d.company, true)] : [])
        : [`${d.count} ${d.count === 1 ? 'company' : 'companies'}`, ...(d.kind === 'size' && d.r > 50 ? [d.sub] : [])];
      const subFs = Math.max(9, fs * 0.72);
      for (let i = extra.length - 1; i >= 0; i--) if (extra[i].length * subFs * 0.55 > d.r * 1.75) extra.splice(i, 1);
      const total = lines.length + extra.length;
      const lh = fs * 1.15;
      let y0 = -((total - 1) * lh) / 2;
      lines.forEach((l, i) => text.append('tspan').attr('x', 0).attr('y', y0 + i * lh).attr('class', 'main').style('font-size', `${fs}px`).text(l));
      extra.forEach((l, i) => text.append('tspan').attr('x', 0).attr('y', y0 + (lines.length + i) * lh)
        .attr('class', 'sub').style('font-size', `${subFs}px`).text(l));
    });
    all.interrupt().transition().duration(dur).ease(easeCubicInOut)
      .attr('transform', (d) => `translate(${d.x},${d.y})`)
      .style('opacity', 1);

    highlight(dur);
  }

  function nodeTip(ev, d) {
    if (d.kind === 'company') return companyTip(ev, d.company);
    const lines = d.kind === 'sector'
      ? [d.sector, `${d.count} matching companies`, 'Click to see size groups']
      : [d.sector, `${d.label}: ${d.sub}`, `${d.count} matching ${d.count === 1 ? 'company' : 'companies'} · click to list`];
    showTip(ev, d.label, d.color, lines);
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
      return { id: `${s.id}-${r.id}`, d: `M${a.x},${a.y}Q${mx},${my} ${b.x},${b.y}`, color: s.sectorInfo.color };
    }) : [];
    linkLayer.selectAll('path').data(links, (l) => l.id).join(
      (en) => en.append('path').attr('class', 'link').style('opacity', 0)
        .call((p) => p.transition().delay(delay).duration(300).style('opacity', 1)),
      (up) => up,
      (ex) => ex.remove()
    ).attr('d', (l) => l.d).attr('stroke', (l) => l.color);
  }

  return { render, resize, highlight, B };
})();

/* ------------------------------------------------------------------ */
/* View switching                                                      */
/* ------------------------------------------------------------------ */
let legendWasOpen = false;
function setView(v) {
  if (state.view === v) return;
  state.view = v;
  hideTip();
  document.querySelectorAll('.view-switch button').forEach((b) => {
    const on = b.dataset.view === v;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('#globe-view').classList.toggle('active', v === 'globe');
  $('#groups-view').classList.toggle('active', v === 'groups');
  const legend = $('#legend');
  if (v === 'groups') { legendWasOpen = !legend.classList.contains('collapsed'); legend.classList.add('collapsed'); }
  else if (legendWasOpen) legend.classList.remove('collapsed');
  $('#legend-toggle').setAttribute('aria-expanded', String(!legend.classList.contains('collapsed')));
  if (v === 'groups') { groups.resize(); groups.render({ instant: true }); }
  else globe.render();
}
document.querySelectorAll('.view-switch button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */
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
  if (!q) { results.hidden = true; searchInput.setAttribute('aria-expanded', 'false'); return; }
  hits = companies
    .filter((c) => c._key.includes(q))
    .sort((a, b) => (b._key.startsWith(q) - a._key.startsWith(q)) || a.name.localeCompare(b.name))
    .slice(0, 8);
  if (!hits.length) {
    results.append(el('li', 'none', 'No company found'));
  } else {
    hits.forEach((c, i) => {
      const li = el('li');
      li.id = `result-${i}`;
      li.setAttribute('role', 'option');
      li.append(swatch(c.sectorInfo.color), el('span', 'r-name', c.name), el('span', 'r-meta', `${c.sector} · ${c.country}`));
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
searchInput.addEventListener('input', runSearch);
searchInput.addEventListener('focus', () => { if (searchInput.value) { searchInput.select(); runSearch(); } });
searchInput.addEventListener('blur', () => setTimeout(() => { results.hidden = true; }, 120));
searchInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
  else if (ev.key === 'Enter') {
    ev.preventDefault();
    const c = hits[active >= 0 ? active : 0];
    if (c && !results.hidden) choose(c);
  } else if (ev.key === 'Escape') { results.hidden = true; searchInput.blur(); }
});

/* ------------------------------------------------------------------ */
/* Mobile drawer, reset, keyboard, resize                              */
/* ------------------------------------------------------------------ */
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
  results.hidden = true;
  selectCompany(null);
  applyFilters();
  globe.reset();
  toast('Map reset.');
});

document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  if (drawer.classList.contains('open')) closeDrawer();
  else if (state.selected) selectCompany(null);
});

new ResizeObserver(() => {
  globe.resize();
  if (state.view === 'groups') { groups.resize(); groups.render({ instant: true }); }
  else groups.B.w = 0;
}).observe(stage);

/* ------------------------------------------------------------------ */
/* Start                                                               */
/* ------------------------------------------------------------------ */
buildFilters();
buildLegend();
globe.resize();
applyFilters();
document.body.classList.add('ready');

// Read-only hooks used by the automated browser tests.
window.__companiesMap = Object.freeze({
  state, companies, visible: () => visible, globe, groups, focusCompany, setView, selectCompany
});
