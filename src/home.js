// The home page (index.html): a card per map, a search box that finds only maps (by name or
// category) and their types (opening that map showing only that type, #type=…); it does not search
// the items inside the maps. Then the sponsor of the day and the coffee link. Built by scripts/build.mjs.
import { todaysSponsor, renderSponsor, renderSupport } from './sponsor-spot.js';
import { startAnalytics } from './analytics.js';

const $ = (sel) => document.querySelector(sel);
const readJson = (id) => { try { return JSON.parse(document.getElementById(id).textContent); } catch { return {}; } };
const MAPS = readJson('home-data').maps || [];
const SPONSORS = readJson('sponsors');
const fmt = new Intl.NumberFormat('en-US');
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// Each map's address, as its card links to it (file name on disk, short address on the site).
const hrefOf = new Map([...document.querySelectorAll('a.map[data-map]')].map((a) => [a.dataset.map, a.getAttribute('href')]));
const go = (key, hash) => { location.href = hrefOf.get(key) + (hash ? `#${hash}` : ''); };

/* Search: maps (name or category) and their types only ---------------- */
const input = $('#search');
// Narrow phones: a shorter hint, so it is not cut off.
const fitHint = () => { input.placeholder = innerWidth < 420 ? 'Maps or types' : 'Search a map or a type'; };
fitHint();
addEventListener('resize', fitHint);
const list = $('#search-results');
let hits = [];
let active = -1;
function suggestions(q) {
  const out = [];
  for (const m of MAPS) {
    if (norm(m.name).includes(q) || norm(m.noun).includes(q) || (m.group && norm(m.group).includes(q))) out.push({ label: `${m.name} map`, meta: `${fmt.format(m.count)} ${m.noun}`, run: () => go(m.key) });
  }
  for (const m of MAPS) {
    for (const t of m.types) {
      if (norm(t.short).includes(q) || norm(t.name).includes(q)) out.push({ color: t.color, label: t.short, meta: `${m.name} · ${fmt.format(t.n)}`, run: () => go(m.key, `type=${t.key}`) });
    }
  }
  return out.slice(0, 8);
}
function runSearch() {
  const q = norm(input.value.slice(0, 100));
  list.replaceChildren();
  active = -1;
  hits = q ? suggestions(q) : [];
  if (q && !hits.length) {
    const li = document.createElement('li');
    li.className = 'none';
    li.textContent = 'No map or type matches';
    list.append(li);
  }
  hits.forEach((h, i) => {
    const li = document.createElement('li');
    li.id = `result-${i}`;
    li.setAttribute('role', 'option');
    if (h.color) { const d = document.createElement('span'); d.className = 'dot'; d.style.background = h.color; d.style.color = h.color; li.append(d); }
    const name = document.createElement('span'); name.className = 'r-name'; name.textContent = h.label;
    const meta = document.createElement('span'); meta.className = 'r-meta'; meta.textContent = h.meta;
    li.append(name, meta);
    li.addEventListener('mousedown', (ev) => { ev.preventDefault(); h.run(); });
    list.append(li);
  });
  list.hidden = !q;
  input.setAttribute('aria-expanded', String(!list.hidden));
}
function setActive(i) {
  const items = list.querySelectorAll('li[role=option]');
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
  // Enter: the highlighted row; otherwise the first map or type that matches.
  const h = hits[active] || hits[0];
  h?.run();
});

/* Sponsor of the day and the coffee link ------------------------------ */
renderSponsor($('#sponsor'), $('#sponsor-body'), SPONSORS, 'home', todaysSponsor(SPONSORS, 'home'), null);
renderSupport($('#support'), SPONSORS);
startAnalytics(SPONSORS.analytics);
document.body.classList.add('ready');
