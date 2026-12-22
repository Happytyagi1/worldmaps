// The home page (index.html): the maps' layout, with a preview globe per map. Tabs pick the map,
// its types link straight into that map (#type=…), and the search box finds a map, a type, or
// opens a map searching for a name (#q=…). Built by scripts/build.mjs.
import { todaysSponsor, renderSponsor, renderSupport } from './sponsor-spot.js';

const $ = (sel) => document.querySelector(sel);
const readJson = (id) => { try { return JSON.parse(document.getElementById(id).textContent); } catch { return {}; } };
const MAPS = readJson('home-data').maps || [];
const SPONSORS = readJson('sponsors');
const fmt = new Intl.NumberFormat('en-US');
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Each map's address, as the page links to it (file name on disk, short address on the site).
const tabs = [...document.querySelectorAll('.maps [role=tab]')];
const hrefOf = new Map(tabs.map((t) => [t.dataset.map, document.querySelector(`#panel-${t.dataset.map} .open`).getAttribute('href')]));
const go = (key, hash) => { location.href = hrefOf.get(key) + (hash ? `#${hash}` : ''); };

/* Tabs: which map's globe and types are shown ------------------------- */
function pick(key, focus) {
  for (const t of tabs) {
    const on = t.dataset.map === key;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
    $(`#panel-${t.dataset.map}`).hidden = !on;
    $(`.globe[data-map="${t.dataset.map}"]`).classList.toggle('on', on);
  }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => pick(t.dataset.map));
  t.addEventListener('keydown', (ev) => {
    const d = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0;
    if (d) { ev.preventDefault(); pick(tabs[(i + d + tabs.length) % tabs.length].dataset.map, true); }
  });
});
pick(tabs[0]?.dataset.map);

/* Search: maps and types first, then "find <name> in <map>" ------------ */
const input = $('#search');
const list = $('#search-results');
let hits = [];
let active = -1;
function suggestions(q) {
  const out = [];
  for (const m of MAPS) {
    if (norm(m.name).includes(q) || norm(m.noun).includes(q)) out.push({ label: `${m.name} map`, meta: `${fmt.format(m.count)} ${m.noun}`, run: () => go(m.key) });
  }
  for (const m of MAPS) {
    for (const t of m.types) {
      if (norm(t.short).includes(q) || norm(t.name).includes(q)) out.push({ color: t.color, label: t.short, meta: `${m.name} · ${fmt.format(t.n)}`, run: () => go(m.key, `type=${t.key}`) });
    }
  }
  return out.slice(0, 7);
}
function runSearch() {
  const raw = input.value.trim().slice(0, 100);
  const q = norm(raw);
  list.replaceChildren();
  active = -1;
  hits = q ? suggestions(q) : [];
  if (q) for (const m of MAPS) hits.push({ label: `Find “${raw}” in ${m.name}`, meta: m.noun, find: true, run: () => go(m.key, `q=${encodeURIComponent(raw)}`) });
  hits.forEach((h, i) => {
    const li = document.createElement('li');
    li.id = `result-${i}`;
    li.setAttribute('role', 'option');
    if (h.find) li.className = 'find';
    if (h.color) { const d = document.createElement('span'); d.className = 'dot'; d.style.background = h.color; d.style.color = h.color; li.append(d); }
    const name = document.createElement('span'); name.className = 'r-name'; name.textContent = h.label;
    const meta = document.createElement('span'); meta.className = 'r-meta'; meta.textContent = h.meta;
    li.append(name, meta);
    li.addEventListener('mousedown', (ev) => { ev.preventDefault(); h.run(); });
    list.append(li);
  });
  list.hidden = !hits.length;
  input.setAttribute('aria-expanded', String(!list.hidden));
}
function setActive(i) {
  const items = list.querySelectorAll('li');
  if (!items.length) return;
  active = (i + items.length) % items.length;
  items.forEach((li, j) => li.setAttribute('aria-selected', String(j === active)));
  input.setAttribute('aria-activedescendant', items[active].id);
}
input.addEventListener('input', runSearch);
input.addEventListener('focus', () => { if (input.value) runSearch(); });
input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }, 120));
input.addEventListener('keydown', (ev) => {
  if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
  else if (ev.key === 'Escape') { list.hidden = true; input.blur(); }
});
$('#search-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  runSearch();
  // Enter: the highlighted row; otherwise a map or type that matches, else search the shown map.
  const shown = tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.dataset.map;
  const h = hits[active] || hits.find((x) => !x.find) || hits.find((x) => x.find && x.run && x.label.endsWith(MAPS.find((m) => m.key === shown)?.name));
  h?.run();
});

/* Sponsor of the day and the coffee link ------------------------------ */
renderSponsor($('#sponsor'), $('#sponsor-body'), SPONSORS, 'home', todaysSponsor(SPONSORS, 'home'), null);
renderSupport($('#support'), SPONSORS);
document.body.classList.add('ready');
