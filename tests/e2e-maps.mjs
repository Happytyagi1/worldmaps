// End-to-end tests for movies.html, people.html, the maps from src/maps/*.js and the home page (index.html) in headless Chrome
// (puppeteer-core). The shared globe, zoom bar, search and sponsor code is tested in depth by
// tests/e2e.mjs on companies.html; this checks what differs on these pages, and that each one works on its own.
// Usage: node tests/e2e-maps.mjs
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PAGES, GROUPS, fillCount } from '../scripts/pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'tests', 'screenshots');
mkdirSync(shots, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }

// The embedded data, decoded here independently of the app code.
function pageData(file) {
  const html = readFileSync(path.join(root, file), 'utf8');
  const block = (id) => html.match(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`))[1];
  const packed = JSON.parse(block('map-data'));
  const rows = packed.rows.map((r) => Object.fromEntries(packed.fields.map((f, i) => {
    let v = r[i];
    if (typeof v === 'number' && packed.dicts?.[f]) v = packed.dicts[f][v];
    return [f, v];
  })));
  return { html, rows, sponsors: JSON.parse(block('sponsors')) };
}

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (err) { failures.push(name); console.log(`  ✗ ${name}\n      ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = new Intl.NumberFormat('en-US');

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
async function openPage(file, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver Message|swiftshader/i.test(m.text())) problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) problems.push(`network request: ${r.url()}`); });
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(pathToFileURL(path.join(root, file)).href, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.classList.contains('ready'), { timeout: 30000 });
  await page.waitForFunction(() => window.__companiesMap.globe.earth.textured, { timeout: 15000 }).catch(() => {});
  return { page, problems };
}
const app = (page, fn, ...args) => page.evaluate(fn, ...args);
async function waitStill(page, timeout = 8000) {
  const snap = () => app(page, () => { const g = window.__companiesMap.globe.G; return JSON.stringify([g.rot.map((v) => v.toFixed(4)), g.k.toFixed(3)]); });
  const end = Date.now() + timeout;
  let prev = await snap();
  while (Date.now() < end) { await sleep(250); const cur = await snap(); if (cur === prev) return; prev = cur; }
}
async function find(page, q) {
  await page.$eval('#search', (n) => { n.value = ''; n.focus(); });
  await page.type('#search', q);
  await page.waitForSelector('#search-results li[role=option]', { timeout: 3000 });
  await page.keyboard.press('Enter');
  await sleep(300);
  await waitStill(page);
  return page.$eval('#card-body', (n) => n.textContent).catch(() => '');
}
const overlaps = (page) => app(page, () => {
  const D = Math.PI / 180;
  const cs = window.__companiesMap.companies.filter((c) => c.placed).map((c) => {
    const la = c.dlat * D, lo = c.dlon * D;
    return { c, v: [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], r: c.wr * D };
  }).sort((a, b) => a.v[0] - b.v[0]);
  const maxR = Math.max(...cs.map((x) => x.r));
  let n = 0;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length && cs[j].v[0] - cs[i].v[0] < 2 * maxR; j++) {
    const a = cs[i], b = cs[j];
    if (Math.hypot(a.v[0] - b.v[0], a.v[1] - b.v[1], a.v[2] - b.v[2]) < (a.r + b.r) * 0.995) n++;
  }
  return n;
});

// Checks every page gets.
async function common(file, { page, problems }, d, expect) {
  await test(`${file}: loads without errors, CSP violations or network requests`, async () => {
    const csp = await app(page, () => window.__csp);
    assert(!csp.length, `CSP: ${csp.join('; ')}`);
    assert(!problems.length, problems.join('; '));
    const meta = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (n) => n.content);
    // connect-src: nothing, or only Cloudflare Web Analytics' report address when visitor counts are on.
    assert(/default-src 'none'/.test(meta) && /connect-src ('none'|https:\/\/cloudflareinsights\.com);/.test(meta) && !/unsafe/.test(meta), meta);
    assert(await app(page, () => window.__companiesMap.globe.gpuDots), 'no GPU dots');
  });
  await test(`${file}: title, a link home, and every item on the globe`, async () => {
    const r = await app(page, () => ({
      h1: document.querySelector('h1').textContent, title: document.title,
      nav: [...document.querySelectorAll('.maps a')].map((a) => [a.getAttribute('href'), a.textContent, a.getAttribute('aria-current')]),
      n: window.__companiesMap.companies.length, count: document.querySelector('#count').textContent
    }));
    assert(r.h1 === expect.h1 && r.title === expect.title, `${r.h1} / ${r.title}`);
    assert(JSON.stringify(r.nav) === JSON.stringify([['index.html', 'Home', null]]), `nav: ${JSON.stringify(r.nav)}`);
    assert(r.n === d.rows.length && r.n >= expect.min, `${r.n} items on the globe, ${d.rows.length} in the data`);
    assert(r.count === `${fmt.format(d.rows.length)} shown`, r.count);
  });
  await test(`${file}: no two bubbles overlap; bigger value, bigger bubble`, async () => {
    assert((await overlaps(page)) === 0, 'bubbles overlap');
    const pairs = await app(page, () => window.__companiesMap.companies.map((c) => [c.value, c.wr]).sort((a, b) => a[0] - b[0]));
    for (let i = 1; i < pairs.length; i++) assert(pairs[i][1] >= pairs[i - 1][1], `size not increasing at ${pairs[i][0]}`);
    // Only where values really differ: Nobel laureates have one prize or two.
    if (pairs.at(-1)[0] >= pairs[0][0] * 10) assert(pairs.at(-1)[1] > pairs[0][1] * 3, 'sizes barely differ');
  });
  await test(`${file}: type filter shows only that type, then all`, async () => {
    const key = await page.$eval('#chips .chip[data-sector]', (b) => b.dataset.sector);
    await page.click(`#chips .chip[data-sector="${key}"]`);
    const r = await app(page, (k) => ({ ok: window.__companiesMap.visible().every((c) => c.sector === k), n: window.__companiesMap.visible().length }), key);
    assert(r.ok && r.n === d.rows.filter((c) => c.sector === key).length, JSON.stringify(r));
    await page.click('#chips .chip.all');
    assert((await app(page, () => window.__companiesMap.visible().length)) === d.rows.length, 'All did not reset');
  });
  await test(`${file}: sponsored spot, Contact us and coffee link`, async () => {
    const r = await app(page, () => ({
      label: document.querySelector('.sp-label').textContent,
      contact: document.querySelector('#sponsor a.sp-btn')?.getAttribute('href'),
      coffee: document.querySelector('#support').textContent
    }));
    assert(r.label.includes(expect.sponsor) && r.label.includes('Sponsored'), r.label);
    assert(r.contact === d.sponsors.contact.url, `contact ${r.contact}`);
    assert(/Buy me a coffee/.test(r.coffee), r.coffee);
  });
  await test(`${file}: fast: ready quickly, frames render fast far away and zoomed in`, async () => {
    const ready = await app(page, () => performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd);
    const ms = await app(page, async () => {
      const g = window.__companiesMap.globe, out = [];
      for (const k of [1, 20, 200]) {
        g.G.auto = false; g.G.k = k; g.renderNow();
        const t0 = performance.now();
        for (let i = 0; i < 10; i++) { g.G.rot[0] += 0.3; g.renderNow(); }
        out.push((performance.now() - t0) / 10);
      }
      g.G.k = 1; g.renderNow();
      return out;
    });
    console.log(`      (ready in ${Math.round(ready)} ms; ms per frame at zoom 1, 20, 200: ${ms.map((x) => x.toFixed(1)).join(', ')})`);
    assert(ready < 15000, `slow to start: ${ready} ms`);
    assert(ms.every((x) => x < 40), `slow frames: ${ms}`);
  });
  await test(`${file}: zoomed in, names are written inside bubbles`, async () => {
    // Zoom in, and further in if small bubbles leave no room for names yet.
    let n = 0;
    for (const zoom of [expect.zoomAt[2], expect.zoomAt[2] * 4, expect.zoomAt[2] * 16]) {
      await app(page, (p) => { window.__companiesMap.globe.G.auto = false; window.__companiesMap.globe.flyToPoint(p[0], p[1], p[2]); }, [expect.zoomAt[0], expect.zoomAt[1], zoom]);
      await sleep(300);
      await waitStill(page);
      n = await app(page, () => window.__companiesMap.globe.labels().length);
      if (n >= (expect.minNames ?? 10)) break;
    }
    assert(n >= (expect.minNames ?? 10), `only ${n} names`);
    await page.screenshot({ path: path.join(shots, `${file.replace('.html', '')}-zoomed.png`) });
  });
}
async function linksSafe(page, file, otherLinks = false) {
  await test(`${file}: card links are https Wikipedia/Wikidata links in a new tab, no opener`, async () => {
    const links = await page.$$eval('#card a', (as) => as.map((a) => ({ href: a.href, target: a.target, rel: a.rel })));
    assert(links.length >= 1, 'no links');
    for (const a of links) assert((/^https:\/\/(en\.wikipedia\.org|www\.wikidata\.org)\//.test(a.href) || (otherLinks && a.href.startsWith('https://'))) && a.target === '_blank' && /noopener/.test(a.rel) && /noreferrer/.test(a.rel), JSON.stringify(a));
  });
}

/* ---------------- Movies ---------------- */
{
  const file = 'movies.html', d = pageData(file);
  console.log(`Movies (1440×900), ${fmt.format(d.rows.length)} films`);
  const s = await openPage(file, { width: 1440, height: 900 });
  await common(file, s, d, { h1: 'Movie map', title: fillCount(PAGES.find((x) => x.key === 'movies').text.TITLE, d.rows.length), min: 5000, sponsor: 'Sponsor of the day', zoomAt: [-118.24, 34.05, 160] });
  const { page } = s;
  await test('movies: Released / Upcoming filter', async () => {
    const up = d.rows.filter((c) => c.status === 'upcoming').length;
    assert(up >= 20, `only ${up} upcoming films`);
    await page.click('#status .seg[data-status="upcoming"]');
    let r = await app(page, () => ({ n: window.__companiesMap.visible().length, all: window.__companiesMap.visible().every((c) => c.status === 'upcoming') }));
    assert(r.all && r.n === up, JSON.stringify(r));
    await page.click('#status .seg[data-status="released"]');
    r = await app(page, () => window.__companiesMap.visible().every((c) => c.status === 'released'));
    assert(r, 'released filter');
    await page.click('#status .seg[data-status="released"]');
    assert((await app(page, () => window.__companiesMap.visible().length)) === d.rows.length, 'second click did not show both');
  });
  await test('movies: data is consistent (upcoming have no box office, estimates labelled)', async () => {
    for (const m of d.rows) {
      if (m.status === 'upcoming') assert(m.valueKind !== 'box-office', `${m.name} upcoming with box office`);
      if (m.valueKind === 'box-office') assert(m.value >= 1e3 && m.value <= 3.2e9, `${m.name} box office ${m.value}`);
    }
    const kinds = new Set(d.rows.map((m) => m.valueKind));
    assert(kinds.has('box-office') && kinds.has('est-coverage'), [...kinds].join());
  });
  await test('movies: Find "Titanic" opens its card with box office', async () => {
    const text = await find(page, 'Titanic');
    assert(/Titanic/.test(text) && /Box office≈ US\$/.test(text) && /United States/.test(text), text.slice(0, 300));
  });
  await test('movies: placed where the story is set, else where filmed, else the country (spread out)', async () => {
    const set = d.rows.filter((m) => m.sLat != null).length, filmed = d.rows.filter((m) => m.sLat == null && m.fLat != null).length;
    assert(set >= 1000 && filmed >= 500, `${set} with a setting, ${filmed} with only a filming location`);
    const r = await app(page, () => {
      const cs = window.__companiesMap.companies, D = 1; // degrees
      const off = (c, la, lo) => Math.hypot(c.dlat - la, (c.dlon - lo) * Math.cos(la * Math.PI / 180));
      const bad = cs.filter((c) => {
        const p = c.sLat != null ? [c.sLat, c.sLon] : c.fLat != null ? [c.fLat, c.fLon] : [c.lat, c.lon];
        return off(c, p[0], p[1]) > 3 * D;
      }).map((c) => c.name);
      const cells = new Set(cs.map((c) => `${Math.round(c.dlat)},${Math.round(c.dlon)}`)).size;
      const m = window.__companiesMap;
      m.selectCompany(cs.find((c) => c.setIn));
      const a = document.querySelector('#card-body').textContent;
      m.selectCompany(cs.find((c) => !c.setIn && c.filmed));
      const b = document.querySelector('#card-body').textContent;
      m.selectCompany(cs.find((c) => !c.setIn && !c.filmed));
      const far = cs.map((c) => { const p = c.sLat != null ? [c.sLat, c.sLon] : c.fLat != null ? [c.fLat, c.fLon] : [c.lat, c.lon]; return off(c, p[0], p[1]); });
      return { bad: bad.slice(0, 5), nBad: bad.length, max: Math.max(...far), cells, a, b, c: document.querySelector('#card-body').textContent };
    });
    // Big clusters (Los Angeles, New York) push their outer films a few degrees away; never far.
    assert(r.nBad < d.rows.length * 0.03 && r.max < 8, `${r.nBad} films over 3° from their place (max ${r.max.toFixed(1)}°): ${r.bad.join(', ')}`);
    assert(r.cells > 500, `films on only ${r.cells} 1° cells`);
    assert(/Story set in/.test(r.a) && /where the story is set/.test(r.a), r.a.slice(0, 400));
    assert(/Filmed in/.test(r.b) && /where it was filmed/.test(r.b), r.b.slice(0, 400));
    assert(/film centre of/.test(r.c) && /not known/.test(r.c), r.c.slice(0, 400));
  });
  await linksSafe(page, file);
  await test('movies: an estimated size says "estimate"; an upcoming film says when', async () => {
    const t = await app(page, () => {
      const m = window.__companiesMap;
      m.selectCompany(m.companies.find((c) => c.valueKind === 'est-coverage'));
      const a = document.querySelector('#card-body').textContent;
      m.selectCompany(m.companies.find((c) => c.status === 'upcoming'));
      return [a, document.querySelector('#card-body').textContent];
    });
    assert(/Size \(estimate\)/.test(t[0]) && /box office not known/.test(t[0]), t[0]);
    assert(/Upcoming/.test(t[1]) && /Not released yet/.test(t[1]), t[1]);
  });
  await test('movies: no runtime errors', async () => assert(!s.problems.length, s.problems.join('; ')));
  await page.close();
}

/* ---------------- People ---------------- */
{
  const file = 'people.html', d = pageData(file);
  console.log(`Billionaires (1440×900), ${fmt.format(d.rows.length)} people`);
  const s = await openPage(file, { width: 1440, height: 900 });
  await common(file, s, d, { h1: 'Billionaires map', title: fillCount(PAGES.find((x) => x.key === 'people').text.TITLE, d.rows.length), min: 700, sponsor: 'Sponsor of the day', zoomAt: [-74, 40.72, 60] });
  const { page } = s;
  await test('people: only billionaires, each with a reported figure (nothing estimated)', async () => {
    for (const p of d.rows) {
      assert(p.value >= 1e9, `${p.name}: ${p.value} is under US$1 billion`);
      assert(p.value > 0 && !('valueKind' in p && /est/.test(p.valueKind)), `${p.name}: ${p.value} ${p.valueKind}`);
      assert(['residence', 'birthplace', 'citizenship'].includes(p.placeKind), `${p.name}: ${p.placeKind}`);
    }
    assert(!(await page.$eval('#card-body', (n) => /estimate/i.test(n.textContent)).catch(() => false)), 'estimate shown');
  });
  await test('people: Find "Elon Musk" opens a card with his reported net worth', async () => {
    const text = await find(page, 'Elon Musk');
    assert(/Elon Musk/.test(text) && /Net worth≈ US\$[\d.]+ billion as reported/.test(text) && !/estimate/i.test(text), text.slice(0, 300));
  });
  await linksSafe(page, file);
  await test('people: places are city level (no street addresses)', async () => {
    for (const p of d.rows) assert(!/\d{2,}\s+\w+\s+(street|st\.|road|avenue|ave)/i.test(p.city || ''), `${p.name}: ${p.city}`);
  });
  await test('people: no runtime errors', async () => assert(!s.problems.length, s.problems.join('; ')));
  await page.close();
}

/* ---------------- The maps defined in src/maps/*.js ---------------- */
// The same checks as the movies and billionaires maps, plus: Find opens the card of the biggest
// item, with its real value and safe links; the phone layout fits.
// Maps of the Moon and Mars (page.body) have no countries and one size: tests/e2e-live.mjs checks them.
for (const p of PAGES.filter((x) => x.listKey === 'items' && !x.body)) {
  const file = p.out, d = pageData(file);
  console.log(`${p.navName} (1440×900), ${fmt.format(d.rows.length)} ${p.noun}`);
  const s = await openPage(file, { width: 1440, height: 900 });
  // Zoom into the 2° cell with the most items, so names have room to show.
  const cells = new Map();
  for (const c of d.rows) { const k = `${Math.round(c.lat / 2) * 2},${Math.round(c.lon / 2) * 2}`; cells.set(k, (cells.get(k) || 0) + 1); }
  // The middle of that cell's items (the cell's centre can be open water, e.g. Lake Ontario).
  const denseKey = [...cells].sort((a, b) => b[1] - a[1])[0][0];
  const inCell = d.rows.filter((c) => `${Math.round(c.lat / 2) * 2},${Math.round(c.lon / 2) * 2}` === denseKey);
  const dense = [inCell.reduce((t, c) => t + c.lat, 0) / inCell.length, inCell.reduce((t, c) => t + c.lon, 0) / inCell.length];
  // Collection maps (scripts/collections.mjs) can be small (17 empires) and sparse; maps from
  // other sources link to their own records (GBIF, The Economist, a station's website).
  const small = p.makeKind && d.rows.length < 500;
  await common(file, s, d, { h1: p.text.H1, title: fillCount(p.text.TITLE, d.rows.length), min: p.makeKind ? 10 : 100, sponsor: 'Sponsor of the day', zoomAt: [dense[1], dense[0], 40], minNames: small ? 1 : 3, otherLinks: d.rows.some((c) => c.link) });
  const top = d.rows.slice().sort((a, b) => b.value - a.value)[0];
  await test(`${file}: Find "${top.name}" opens its card with its value`, async () => {
    const page = s.page;
    await page.click('#search', { clickCount: 3 });
    await page.type('#search', top.name);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('#card').hidden, { timeout: 8000 });
    const r = await page.$eval('#card', (n) => ({ h: n.querySelector('h2').textContent, text: n.textContent }));
    assert(r.h === top.name, `card shows ${r.h}`);
    assert(r.text.includes(p.text.TYPES_LABEL) || r.text.length > 40, r.text.slice(0, 200));
  });
  await linksSafe(s.page, file, d.rows.some((c) => c.link));
  await test(`${file}: only real values, every type known, places on Earth`, async () => {
    const keys = new Set(p.types.map((t) => t.key));
    for (const c of d.rows) {
      assert(c.value > 0 && keys.has(c.sector) && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180, JSON.stringify(c));
    }
  });
  await test(`${file}: no runtime errors`, async () => assert(!s.problems.length, s.problems.join('; ')));
  await s.page.close();
}

/* ---------------- Phone ---------------- */
console.log('Phone (390×844)');
for (const file of ['movies.html', 'people.html', ...PAGES.filter((x) => x.listKey === 'items').map((x) => x.out)]) {
  const s = await openPage(file, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await test(`${file}: phone layout fits, nothing overlaps the sponsor or search`, async () => {
    const r = await app(s.page, () => {
      const b = (q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r && { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      return { over: document.documentElement.scrollWidth > innerWidth, nav: b('.maps'), search: b('#search-form'), sponsor: b('#sponsor'), chips: b('#chips') };
    });
    assert(!r.over, 'page overflows horizontally');
    assert(r.nav.bottom <= r.search.top + 1 && r.search.bottom <= r.sponsor.top + 1, `stacking ${JSON.stringify(r)}`);
    assert(r.chips.top > 600, `chips at ${r.chips.top}`);
    await s.page.screenshot({ path: path.join(shots, `${file.replace('.html', '')}-phone.png`) });
  });
  await test(`${file}: phone, no runtime errors`, async () => assert(!s.problems.length, s.problems.join('; ')));
  await s.page.close();
}

// Links from the home page: #type= shows only that type, #q= runs the search.
{
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 900 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(pathToFileURL(path.join(root, 'people.html')).href + '#type=tech', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__companiesMap);
  await test('people.html#type=tech: only tech billionaires shown', async () => {
    const r = await page.evaluate(() => ({ keys: [...window.__companiesMap.state.sectors], n: window.__companiesMap.visible().length }));
    assert(JSON.stringify(r.keys) === '["tech"]' && r.n === pageData('people.html').rows.filter((c) => c.sector === 'tech').length, JSON.stringify(r));
  });
  await page.goto(pathToFileURL(path.join(root, 'people.html')).href + '#q=Elon%20Musk', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__companiesMap);
  await test('people.html#q=Elon Musk: opens his card', async () => {
    await page.waitForFunction(() => !document.querySelector('#card').hidden, { timeout: 8000 });
    assert(/Elon Musk/.test(await page.$eval('#card-body', (n) => n.textContent)), 'card not opened');
    assert(!problems.length, problems.join('; '));
  });
  await page.close();
}

// Home page: a plain text card per map with its real count, a search box (maps and their
// types only), and the same sponsor spot and coffee link as the maps.
for (const [label, viewport] of [['desktop', { width: 1400, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`); });
  page.on('request', (r) => { if (!r.url().startsWith('file:')) problems.push(`network request: ${r.url()}`); });
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'load' });
  const d = { sponsors: JSON.parse(await page.$eval('#sponsors', (n) => n.textContent)) };
  await test(`index.html (${label}): loads without errors, CSP violations or network requests`, async () => {
    const fits = await page.$eval('#search', (n) => { const c = document.createElement('canvas').getContext('2d'); const cs = getComputedStyle(n); c.font = `${cs.fontSize} ${cs.fontFamily}`; return c.measureText(n.placeholder).width <= n.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); });
    assert(fits, 'search hint text is cut off');
    const r = await page.evaluate(() => ({ csp: window.__csp, over: document.documentElement.scrollWidth > innerWidth, ready: document.body.classList.contains('ready') }));
    assert(!r.csp.length, `CSP: ${r.csp.join('; ')}`);
    assert(!problems.length, problems.join('; '));
    assert(r.ready, 'script did not run');
    assert(!r.over, 'page overflows horizontally');
    const meta = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (n) => n.content);
    assert(/default-src 'none'/.test(meta) && /script-src 'sha256-/.test(meta) && !/unsafe/.test(meta), meta);
  });
  await test(`index.html (${label}): a plain card per map, in groups, with its count and no pictures`, async () => {
    const groups = await page.$$eval('section.group > h2', (h) => h.map((x) => x.textContent));
    assert(JSON.stringify(groups) === JSON.stringify(GROUPS.filter((g) => PAGES.some((p) => p.group === g))), `groups: ${groups}`);
    const cards = await page.evaluate(() => [...document.querySelectorAll('a.map')].map((a) => ({
      href: a.getAttribute('href'), h2: a.querySelector('h3').textContent, count: a.querySelector('.count').textContent,
      pics: a.querySelectorAll('svg, img, canvas').length, w: a.getBoundingClientRect().width
    })));
    assert(!(await page.$('p.lead')), 'the intro text under the title is back');
    const expected = GROUPS.flatMap((g) => PAGES.filter((p) => p.group === g)).map((p) => [p.out, p.navName]);
    assert(JSON.stringify(cards.map((c) => [c.href, c.h2])) === JSON.stringify(expected), JSON.stringify(cards.map((c) => c.href)));
    for (const c of cards) {
      const n = pageData(c.href).rows.length;
      assert(c.count.startsWith(fmt.format(n) + ' '), `${c.href}: "${c.count}", ${n} in the data`);
      assert(c.pics === 0, `${c.href}: card has ${c.pics} pictures`);
      assert(c.w > 200, `${c.href}: card only ${c.w}px wide`);
    }
    assert(!(await page.$('[role=tab]')), 'map tabs are back');
  });
  await test(`index.html (${label}): search finds only maps and types, not names inside a map`, async () => {
    await page.click('#search');
    await page.type('#search', 'tech');
    const r = await page.$$eval('#search-results li', (l) => l.map((x) => x.textContent));
    assert(r.some((x) => x.startsWith('Tech') && x.includes('Companies')) && !r.some((x) => x.startsWith('Find')), JSON.stringify(r));
    await page.$eval('#search', (n) => { n.value = ''; });
    await page.type('#search', 'Toyota');
    const none = await page.$$eval('#search-results li', (l) => l.map((x) => [x.textContent, x.getAttribute('role')]));
    assert(JSON.stringify(none) === '[["No map or type matches",null]]', JSON.stringify(none));
    await page.$eval('#search', (n) => { n.value = ''; });
    await page.type('#search', 'movie');
    const maps = await page.$$eval('#search-results li', (l) => l.map((x) => x.textContent));
    assert(maps[0]?.startsWith('Movies map'), JSON.stringify(maps));
    // Every result row is on top (not under the sponsor bar), and the hint text fits the box.
    const covered = await page.evaluate(() => [...document.querySelectorAll('#search-results li')].filter((li) => { const b = li.getBoundingClientRect(); const n = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !n || !li.contains(n); }).map((li) => li.textContent));
    assert(!covered.length, `results covered: ${covered.join(' | ')}`);
    await page.$eval('#search', (n) => { n.value = ''; });
    await page.keyboard.press('Escape');
    assert(await page.$eval('#search-results', (n) => n.hidden), 'results still open');
  });
  await test(`index.html (${label}): sponsor of the day, Contact us and coffee link`, async () => {
    const r = await page.evaluate(() => ({
      label: document.querySelector('.sp-label').textContent, text: document.querySelector('#sponsor').textContent,
      contact: document.querySelector('#sponsor a.sp-btn')?.getAttribute('href'), coffee: document.querySelector('#support').textContent
    }));
    assert(r.label.includes('Sponsor of the day') && r.label.includes('Sponsored') && /sponsor World Maps/.test(r.text), JSON.stringify(r));
    assert(r.contact === d.sponsors.contact.url, `contact ${r.contact}`);
    assert(/Buy me a coffee/.test(r.coffee), r.coffee);
  });
  if (label === 'desktop') {
    await test('index.html: clicking a card opens that map', async () => {
      await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('a.map[href="movies.html"]')]);
      assert(page.url().endsWith('/movies.html'), page.url());
    });
    await test('index.html: searching a type opens its map showing only that type', async () => {
      await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'load' });
      await page.click('#search');
      await page.type('#search', 'finance');
      const i = await page.$$eval('#search-results li', (l) => l.findIndex((x) => x.textContent.startsWith('Finance') && x.textContent.includes('Companies')));
      assert(i >= 0, 'no "Finance · Companies" row');
      await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(`#result-${i}`)]);
      await page.waitForFunction(() => window.__companiesMap);
      const keys = await page.evaluate(() => [...window.__companiesMap.state.sectors]);
      assert(page.url().endsWith('/companies.html#type=finance') && JSON.stringify(keys) === '["finance"]', `${page.url()} ${keys}`);
    });
    await test('index.html: Enter on a name that matches no map stays on the home page', async () => {
      await page.goto(pathToFileURL(path.join(root, 'index.html')).href, { waitUntil: 'load' });
      await page.click('#search');
      await page.type('#search', 'Toyota');
      await page.keyboard.press('Enter');
      await new Promise((r) => setTimeout(r, 300));
      assert(page.url().endsWith('/index.html'), page.url());
    });
  }
  await page.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
