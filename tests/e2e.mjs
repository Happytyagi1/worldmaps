// End-to-end tests for index.html in headless Chrome (puppeteer-core).
// Usage: node tests/e2e.mjs   (set CHROME_PATH if Chrome/Edge is not in a standard place)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'index.html');
const shots = path.join(root, 'tests', 'screenshots');
mkdirSync(shots, { recursive: true });

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }

// Expected values are computed here from the embedded data, independently of the app code.
const html = readFileSync(file, 'utf8');
const block = (id) => html.match(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`))[1];
const packed = JSON.parse(block('company-data'));
const data = packed.rows.map((r) => Object.fromEntries(packed.fields.map((f, i) => {
  let v = r[i];
  if (typeof v === 'number' && packed.dicts?.[f]) v = packed.dicts[f][v];
  if (f === 'website' && v && !/^[a-z]+:\/\//.test(v)) v = `https://${v}`;
  return [f, v];
})));
const SECTOR_KEYS = ['tech', 'finance', 'health', 'energy', 'consumer', 'industrial', 'auto', 'media', 'food', 'materials', 'other'];
const sizeOf = (c) => (c.employees == null ? 'Unknown' : c.employees >= 1e5 ? 'Giant' : c.employees >= 1e4 ? 'Large' : c.employees >= 1e3 ? 'Medium' : 'Small');
const count = (fn) => data.filter(fn).length;
const fmt = new Intl.NumberFormat('en-US');
const matchText = (n) => `${fmt.format(n)} of ${fmt.format(data.length)} companies match`;

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (err) { failures.push(name); console.log(`  ✗ ${name}\n      ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });

async function openPage(viewport, url = pathToFileURL(file).href) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    // Headless Chrome's software GL prints performance notes; they are not app errors.
    if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver Message|swiftshader/i.test(m.text())) problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) problems.push(`network request: ${r.url()}`); });
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.classList.contains('ready'));
  await page.waitForFunction(() => window.__companiesMap.globe.earth.textured, { timeout: 15000 }).catch(() => {});
  return { page, problems };
}
const countText = (page) => page.$eval('#count', (n) => n.textContent);
async function typeSearch(p, q) {
  await p.$eval('#search', (n) => { n.value = ''; n.focus(); });
  await p.type('#search', q);
}
const app = (page, fn, ...args) => page.evaluate(fn, ...args);
const stopSpin = (page) => app(page, () => { window.__companiesMap.globe.G.auto = false; });
// Wait until the globe stops moving (fly-to and panel-offset animations), so drawn positions are final.
async function waitStill(page, timeout = 8000) {
  const snap = () => app(page, () => { const g = window.__companiesMap.globe.G; return JSON.stringify([g.rot.map((v) => v.toFixed(3)), g.k.toFixed(3), g.ox?.toFixed(1), g.oy?.toFixed(1), window.__companiesMap.globe.drawn().length]); });
  const end = Date.now() + timeout;
  let prev = await snap();
  while (Date.now() < end) {
    await sleep(250);
    const cur = await snap();
    if (cur === prev) return;
    prev = cur;
  }
}
// Screen position (page coordinates) of a drawn globe item chosen by `pick`.
const drawnPoint = (page, pick) => app(page, (src) => {
  const g = window.__companiesMap.globe;
  const r = document.getElementById('overlay').getBoundingClientRect();
  const pick = new Function(`return (${src})`)();
  const d = g.drawn().find((x) => pick(x, r.width, r.height));
  return d && { x: r.left + d.x, y: r.top + d.y, name: d.company?.name ?? null, count: d.cluster?.count ?? 1 };
}, pick.toString());

/* ---------------- Desktop ---------------- */
console.log(`Desktop (1440×900), ${fmt.format(data.length)} companies`);
const { page, problems } = await openPage({ width: 1440, height: 900 });

await test('loads without errors, CSP violations or network requests', async () => {
  await sleep(400);
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0, `CSP violations: ${csp.join(', ')}`);
  assert(problems.length === 0, problems.join('\n'));
});

await test('WebGL Earth is drawn with the satellite texture', async () => {
  const e = await app(page, () => ({ ok: window.__companiesMap.globe.earth.ok, textured: window.__companiesMap.globe.earth.textured }));
  assert(e.ok && e.textured, JSON.stringify(e));
  // The centre of the globe must not be blank: sample the overlay screenshot.
  const shot = await page.screenshot({ clip: { x: 800, y: 420, width: 40, height: 40 }, encoding: 'base64' });
  assert(shot.length > 500, 'globe centre looks empty');
});

await test('data: valid sectors and sizes, ≥12 per type, ≥30 countries, known companies present', async () => {
  for (const c of data) {
    assert(SECTOR_KEYS.includes(c.sector), `${c.name}: sector ${c.sector}`);
    assert(c.employees == null ? c.size === 'Unknown' || ['Giant', 'Large', 'Medium', 'Small', 'Unknown'].includes(c.size) : sizeOf(c) === c.size, `${c.name}: size ${c.size} vs ${c.employees}`);
    assert(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180, `${c.name}: coordinates`);
  }
  for (const s of SECTOR_KEYS.filter((k) => k !== 'other')) assert(count((c) => c.sector === s) >= 12, `${s} has < 12`);
  assert(new Set(data.map((c) => c.country)).size >= 30, 'need 30 countries');
  for (const n of ['Toyota Motor', 'Microsoft', 'Nestlé', 'Saudi Aramco']) assert(data.some((c) => c.name === n), `${n} missing`);
  const appSizes = await app(page, () => window.__companiesMap.companies.slice(0, 2000).map((c) => [c.id, c.sizeGroup]));
  const byId = new Map(data.map((c) => [c.id, c]));
  for (const [id, s] of appSizes) assert(byId.get(id).size === s, `${id} size ${s}`);
});

await test('shows the live count of all companies', async () => {
  assert((await countText(page)) === matchText(data.length), await countText(page));
});

await test('zoomed out, nearby companies are grouped into numbered clusters', async () => {
  await stopSpin(page);
  const r = await app(page, () => {
    const d = window.__companiesMap.globe.drawn();
    return { items: d.length, clusters: d.filter((x) => x.cluster).length, inClusters: d.reduce((s, x) => s + (x.cluster ? x.cluster.count : 1), 0) };
  });
  assert(r.items > 10 && r.items < 600, `${r.items} items drawn`);
  if (data.length > 500) assert(r.clusters > 5 && r.inClusters > r.items * 2, JSON.stringify(r));
  await page.screenshot({ path: path.join(shots, 'desktop-globe.png') });
});

await test('dragging rotates the globe and wheel zooms', async () => {
  const before = await app(page, () => [...window.__companiesMap.globe.G.rot]);
  await page.mouse.move(900, 600);
  await page.mouse.down();
  await page.mouse.move(980, 620, { steps: 8 });
  await page.mouse.up();
  await sleep(100);
  const after = await app(page, () => [...window.__companiesMap.globe.G.rot]);
  assert(Math.abs(after[0] - before[0]) > 3, `rotation did not change (${before} → ${after})`);
  const k0 = await app(page, () => window.__companiesMap.globe.G.k);
  await page.mouse.wheel({ deltaY: -400 });
  await sleep(300);
  const k1 = await app(page, () => window.__companiesMap.globe.G.k);
  assert(k1 > k0, `zoom did not increase (${k0} → ${k1})`);
});

await test('clicking a single dot opens the company panel', async () => {
  await app(page, () => window.__companiesMap.globe.reset());
  await sleep(800);
  await stopSpin(page);
  await waitStill(page);
  const pt = await drawnPoint(page, (d, w, h) => d.company && d.x > 320 && d.x < w - 420 && d.y > 120 && d.y < h - 80);
  assert(pt, 'no single dot on screen');
  await page.mouse.click(pt.x, pt.y);
  await sleep(450);
  const title = await page.$eval('#panel-title', (n) => n.textContent);
  assert(title === pt.name, `panel shows "${title}", expected "${pt.name}"`);
  assert(await page.$eval('#panel', (n) => n.classList.contains('open')), 'panel not open');
  const facts = await page.$eval('#panel .facts', (n) => n.textContent);
  assert(/Employees/.test(facts) && /Founded/.test(facts), 'facts missing');
});

await test('clicking a cluster zooms in or lists its companies', async () => {
  await page.click('#panel-close');
  await waitStill(page);
  const pt = await drawnPoint(page, (d, w, h) => d.cluster && d.x > 320 && d.x < w - 420 && d.y > 120 && d.y < h - 80);
  assert(pt, 'no cluster on screen');
  const k0 = await app(page, () => window.__companiesMap.globe.G.k);
  await page.mouse.click(pt.x, pt.y);
  await sleep(1400);
  const r = await app(page, () => ({ k: window.__companiesMap.globe.G.k, open: document.getElementById('panel').classList.contains('open'), items: document.querySelectorAll('#panel .cluster-list .link-btn').length }));
  assert(r.k > k0 || (r.open && r.items > 0), JSON.stringify(r));
});

await test('zoomed in on Tokyo, same-city dots fan out without overlapping and each is clickable', async () => {
  await app(page, () => { const m = window.__companiesMap; const c = m.companies.find((x) => x.name === 'Sony Group'); m.focusCompany(c); m.globe.flyToPoint(c.lon, c.lat, 26); });
  await sleep(1000);
  await waitStill(page);
  const r = await app(page, () => {
    const d = window.__companiesMap.globe.drawn().filter((x) => x.company);
    const bad = [];
    for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) {
      const a = d[i], b = d[j];
      if (a.company === b.company) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.8) bad.push(`${a.company.name}/${b.company.name}`);
    }
    return { bad, tokyo: d.filter((x) => x.company.city === 'Tokyo').length, k: window.__companiesMap.globe.G.k };
  });
  assert(r.tokyo >= 10, `only ${r.tokyo} Tokyo dots (k=${r.k})`);
  assert(r.bad.length === 0, `overlapping: ${r.bad.slice(0, 5).join(', ')}`);
  const pt = await drawnPoint(page, (d, w, h) => d.company && d.company.city === 'Tokyo' && d.company.name !== 'Sony Group' && d.x > 300 && d.x < w - 420 && d.y > 120 && d.y < h - 60);
  assert(pt, 'no clickable Tokyo dot');
  await page.mouse.click(pt.x, pt.y);
  await sleep(400);
  assert((await page.$eval('#panel-title', (n) => n.textContent)) === pt.name, 'wrong company opened');
  await page.screenshot({ path: path.join(shots, 'desktop-globe-tokyo.png') });
});

await test('search by name flies to the company (Toyota → Japan)', async () => {
  await typeSearch(page, 'toyota motor');
  await page.waitForSelector('#search-results li[role=option]');
  await page.keyboard.press('Enter');
  await sleep(1600);
  const r = await app(page, () => ({ rot: [...window.__companiesMap.globe.G.rot], sel: { name: window.__companiesMap.state.selected?.name } }));
  const toyota = data.find((c) => c.name === 'Toyota Motor');
  assert(r.sel?.name === 'Toyota Motor', `selected ${r.sel?.name}`);
  const dl = (((r.rot[0] + toyota.lon) % 360) + 540) % 360 - 180;
  assert(Math.abs(dl) < 1 && Math.abs(r.rot[1] + toyota.lat) < 1, `rotation ${r.rot}`);
});

await test('search ignores accents (nestle → Nestlé) and handles no match', async () => {
  await typeSearch(page, 'nestle');
  await page.waitForFunction(() => [...document.querySelectorAll('#search-results .r-name')].some((n) => n.textContent === 'Nestlé'), { timeout: 3000 }).catch(() => {});
  const names = await page.$$eval('#search-results li[role=option] .r-name', (n) => n.map((x) => x.textContent));
  assert(names.includes('Nestlé'), names.join(', '));
  await typeSearch(page, 'zzzzqxqq');
  await sleep(200);
  const none = await page.$eval('#search-results li', (n) => n.textContent);
  assert(none === 'No company found', none);
  await page.keyboard.press('Escape');
});

await test('parent/subsidiary links shown for Volkswagen Group', async () => {
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Volkswagen Group')); });
  await sleep(1400);
  const subs = await page.$$eval('#panel .related-list .link-btn .lb-name', (b) => b.map((x) => x.textContent));
  assert(subs.includes('Audi') && subs.includes('Porsche'), subs.join(','));
  await page.screenshot({ path: path.join(shots, 'desktop-globe-links.png') });
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Audi')); });
  await sleep(400);
  const parent = await page.$$eval('#panel .facts .link-btn .lb-name', (b) => b.map((x) => x.textContent));
  assert(parent.includes('Volkswagen Group'), parent.join(','));
});

await test('website and source links are safe (https, new tab, noopener noreferrer)', async () => {
  const links = await page.$$eval('#panel a', (as) => as.map((n) => ({ href: n.href, rel: n.rel, target: n.target })));
  assert(links.length > 0, 'no links');
  for (const a of links) assert(/^https:\/\//.test(a.href) && a.rel.includes('noopener') && a.rel.includes('noreferrer') && a.target === '_blank', JSON.stringify(a));
});

await test('type chip: first click shows only that type, next click adds another', async () => {
  await page.click('#panel-close');
  await page.click('#quick-chips .qchip[data-sector=energy]');
  assert((await countText(page)) === matchText(count((c) => c.sector === 'energy')), await countText(page));
  const onlyEnergy = await app(page, () => window.__companiesMap.visible().every((c) => c.sector === 'energy'));
  assert(onlyEnergy, 'visible set includes other types');
  await sleep(300);
  await page.screenshot({ path: path.join(shots, 'desktop-energy-only.png') });
  await page.click('#quick-chips .qchip[data-sector=tech]');
  assert((await countText(page)) === matchText(count((c) => c.sector === 'energy' || c.sector === 'tech')), await countText(page));
  const drawnOk = await app(page, () => window.__companiesMap.globe.drawn().every((d) => (d.company ? [d.company] : d.cluster.members).every((c) => c.sector === 'energy' || c.sector === 'tech')));
  assert(drawnOk, 'globe shows other types');
  await page.click('#quick-chips .qchip.all');
  assert((await countText(page)) === matchText(data.length), await countText(page));
});

await test('sidebar "only" button and checkboxes filter types', async () => {
  await page.$$eval('#sector-filters .check', (rows) => rows.find((r) => r.querySelector('input').value === 'finance').querySelector('.only').click());
  assert((await countText(page)) === matchText(count((c) => c.sector === 'finance')), await countText(page));
  await page.$$eval('#sector-filters input', (ins) => ins.find((i) => i.value === 'health').click());
  assert((await countText(page)) === matchText(count((c) => c.sector === 'finance' || c.sector === 'health')), await countText(page));
  await page.click('#sectors-all');
});

await test('size filter (Giant off) updates count', async () => {
  await page.$$eval('#size-filters input', (ins) => ins.find((i) => i.value === 'Giant').click());
  assert((await countText(page)) === matchText(count((c) => c.size !== 'Giant')), await countText(page));
  await page.$$eval('#size-filters input', (ins) => ins.find((i) => i.value === 'Giant').click());
});

await test('country + private filters combine', async () => {
  await page.select('#country-filter', 'Japan');
  assert((await countText(page)) === matchText(count((c) => c.country === 'Japan')), await countText(page));
  await page.$$eval('#own-filters button', (b) => b.find((x) => x.dataset.own === 'Private').click());
  assert((await countText(page)) === matchText(count((c) => c.country === 'Japan' && c.ownership === 'Private')), await countText(page));
  await page.select('#country-filter', '');
  assert((await countText(page)) === matchText(count((c) => c.ownership === 'Private')), await countText(page));
  await page.click('#reset');
  await sleep(600);
  assert((await countText(page)) === matchText(data.length), 'reset did not clear filters');
});

await test('List view: filter, sort by employees, click a row', async () => {
  await page.click('.view-switch button[data-view=list]');
  await sleep(500);
  assert((await page.$eval('#list-count', (n) => n.textContent)) === `${fmt.format(data.length)} companies`, 'list count');
  const rowsInDom = await page.$$eval('#list-spacer .lrow:not([hidden])', (r) => r.length);
  assert(rowsInDom > 5 && rowsInDom < 80, `${rowsInDom} rows in DOM (should be virtualized)`);
  await page.click('.list-cols button[data-sort=employees]');
  await sleep(100);
  const top = await app(page, () => window.__companiesMap.list.rows().slice(0, 3).map((c) => c.employees));
  const maxEmp = Math.max(...data.map((c) => c.employees ?? 0));
  assert(top[0] === maxEmp && top[0] >= top[1] && top[1] >= top[2], `sorted ${top}`);
  await page.type('#list-filter', 'germany');
  await sleep(400);
  const n = await app(page, () => window.__companiesMap.list.rows().length);
  assert(n >= count((c) => c.country === 'Germany'), `${n} rows for germany`);
  await page.$eval('#list-spacer .lrow:not([hidden])', (r) => r.click());
  await sleep(300);
  assert(await page.$eval('#panel', (n) => n.classList.contains('open')), 'row click did not open panel');
  await page.screenshot({ path: path.join(shots, 'desktop-list.png') });
  // Scroll to the end: rows are recycled and still show data.
  await page.$eval('#list-filter', (n) => { n.value = ''; n.dispatchEvent(new Event('input')); });
  await sleep(300);
  await page.$eval('#list-scroll', (n) => { n.scrollTop = n.scrollHeight; });
  await sleep(200);
  const last = await page.$$eval('#list-spacer .lrow:not([hidden]) .nm', (r) => r.map((x) => x.textContent).filter(Boolean).length);
  assert(last > 3, 'no rows after scrolling to the end');
});

await test('Groups view: type → size → companies, capped with a note', async () => {
  await page.click('#panel-close');
  await page.click('.view-switch button[data-view=groups]');
  await sleep(800);
  const sectors = await page.$$eval('#bubbles g.bubble.sector', (g) => g.length);
  assert(sectors === new Set(data.map((c) => c.sector)).size, `${sectors} type bubbles`);
  await page.$$eval('#bubbles g.bubble.sector', (g) => g.find((x) => x.__data__.sector === 'tech').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(800);
  const sizes = await page.$$eval('#bubbles g.bubble.size', (g) => g.map((x) => x.__data__.size));
  assert(sizes.length === new Set(data.filter((c) => c.sector === 'tech').map((c) => c.size)).size, `size bubbles ${sizes}`);
  const target = ['Small', 'Medium', 'Large', 'Giant'].map((s) => [s, count((c) => c.sector === 'tech' && c.size === s)]).sort((a, b) => b[1] - a[1])[0];
  await page.$$eval('#bubbles g.bubble.size', (g, s) => g.find((x) => x.__data__.size === s).dispatchEvent(new MouseEvent('click', { bubbles: true })), target[0]);
  await sleep(900);
  const comps = await page.$$eval('#bubbles g.bubble.company', (g) => g.length);
  assert(comps === Math.min(250, target[1]), `${comps} company bubbles, expected ${Math.min(250, target[1])}`);
  const note = await page.$eval('#groups-cap', (n) => (n.hidden ? '' : n.textContent));
  if (target[1] > 250) assert(note.includes(fmt.format(target[1] - 250)), `cap note "${note}"`);
  await page.screenshot({ path: path.join(shots, 'desktop-groups.png') });
  await page.$eval('#bubbles g.bubble.company', (g) => g.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(400);
  assert(await page.$eval('#panel', (n) => n.classList.contains('open')), 'company bubble did not open panel');
  await page.$$eval('#breadcrumb button.crumb', (b) => b[0].click());
  await sleep(800);
  assert((await page.$$eval('#bubbles g.bubble.sector', (g) => g.length)) === sectors, 'did not return to All');
});

await test('search for a filtered-out company clears filters', async () => {
  await page.click('.view-switch button[data-view=globe]');
  await page.click('#sectors-none');
  await typeSearch(page, 'Netflix');
  await page.waitForSelector('#search-results li[role=option]');
  await page.keyboard.press('Enter');
  await sleep(1200);
  assert((await countText(page)) === matchText(data.length), await countText(page));
  assert((await page.$eval('#panel-title', (n) => n.textContent)) === 'Netflix', 'panel title');
});

await test('no-sponsor day shows a labelled "spot available" banner', async () => {
  const t = await page.$eval('#sponsor', (n) => ({ hidden: n.hidden, text: n.textContent }));
  assert(!t.hidden && /Sponsored/.test(t.text) && /available/i.test(t.text), JSON.stringify(t));
});

await test('performance: globe frames render fast at several zoom levels', async () => {
  await page.click('#reset');
  await sleep(1200);
  const res = await app(page, () => {
    const g = window.__companiesMap.globe;
    g.G.auto = false;
    const out = {};
    for (const k of [1, 4, 30]) {
      g.G.k = k; g.renderNow(); // warm the cluster cache for this level
      const t0 = performance.now();
      for (let i = 0; i < 30; i++) { g.G.rot[0] += 0.7; g.renderNow(); }
      out[k] = (performance.now() - t0) / 30;
    }
    g.G.k = 1; g.renderNow();
    return out;
  });
  console.log(`      (ms per frame: ${Object.entries(res).map(([k, v]) => `k=${k}: ${v.toFixed(1)}`).join(', ')})`);
  for (const [k, v] of Object.entries(res)) assert(v < 33, `k=${k}: ${v.toFixed(1)} ms per frame`);
});

await test('no runtime errors during the desktop session', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0 && problems.length === 0, [...csp, ...problems].join('\n'));
});
await page.close();

/* ---------------- Company of the day ---------------- */
console.log('Company of the day (sponsor scheduled for today)');
{
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sponsors = { contact: { text: 'Spot available', url: null }, schedule: [{ date: today, name: 'Toyota Motor', tagline: 'Test tagline <b>not html</b>', website: 'javascript:alert(1)' }] };
  const tmp = path.join(shots, 'sponsor-test.html');
  writeFileSync(tmp, html.replace(/(<script type="application\/json" id="sponsors">)[\s\S]*?(<\/script>)/, `$1${JSON.stringify(sponsors)}$2`));
  const s = await openPage({ width: 1440, height: 900 }, pathToFileURL(tmp).href);

  await test('banner shows the sponsor, labelled Sponsored, with safe links only', async () => {
    const b = await s.page.$eval('#sponsor', (n) => ({ hidden: n.hidden, text: n.textContent, html: n.innerHTML, links: [...n.querySelectorAll('a')].map((a) => ({ href: a.href, rel: a.rel })) }));
    assert(!b.hidden && b.text.includes('Toyota Motor') && b.text.includes('Sponsored'), JSON.stringify(b.text));
    assert(!b.html.includes('<b>not html</b>'), 'tagline was injected as HTML');
    for (const a of b.links) assert(a.href.startsWith('https://') && a.rel.includes('sponsored'), JSON.stringify(a));
    await s.page.screenshot({ path: path.join(shots, 'desktop-sponsor.png') });
  });
  await test('"Show on map" selects the sponsor and its panel is marked Sponsored', async () => {
    await s.page.click('#sponsor .sp-btn');
    await sleep(1500);
    assert((await s.page.$eval('#panel-title', (n) => n.textContent)) === 'Toyota Motor', 'panel title');
    assert(await s.page.$('#panel .sponsor-tag'), 'panel has no Sponsored tag');
  });
  await test('closing the banner hides it for the rest of the session', async () => {
    await s.page.click('#sponsor-close');
    await s.page.reload({ waitUntil: 'load' });
    await s.page.waitForFunction(() => document.body.classList.contains('ready'));
    assert(await s.page.$eval('#sponsor', (n) => n.hidden), 'banner came back');
  });
  await test('no runtime errors with a sponsor', async () => {
    const csp = await s.page.evaluate(() => window.__csp);
    assert(csp.length === 0 && s.problems.length === 0, [...csp, ...s.problems].join('\n'));
  });
  await s.page.close();
}

/* ---------------- Phone ---------------- */
console.log('Phone (390×844, touch)');
const m = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const mp = m.page;

await test('phone: no horizontal overflow, filters drawer opens', async () => {
  const over = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert(!over, 'page overflows horizontally');
  assert(await mp.$eval('#filters', (n) => n.getBoundingClientRect().right <= 1), 'drawer should start hidden');
  await mp.tap('#filters-toggle');
  await sleep(450);
  assert(await mp.$eval('#filters', (n) => n.getBoundingClientRect().left >= -1), 'drawer did not open');
  await mp.screenshot({ path: path.join(shots, 'phone-filters.png') });
  await mp.tap('#filters-close');
  await sleep(400);
});

await test('phone: Sponsored label stays visible in the banner', async () => {
  const vis = await mp.$eval('#sponsor .sp-label em', (n) => n.getBoundingClientRect().width > 0 && getComputedStyle(n).display !== 'none');
  assert(vis, 'Sponsored label hidden');
});

await test('phone: tapping a dot opens a bottom sheet', async () => {
  await stopSpin(mp);
  await mp.screenshot({ path: path.join(shots, 'phone-globe.png') });
  await waitStill(mp);
  const pt = await drawnPoint(mp, (d, w, h) => d.company && d.x > 40 && d.x < w - 60 && d.y > 60 && d.y < h - 140);
  assert(pt, 'no single dot visible on phone');
  await mp.touchscreen.tap(pt.x, pt.y);
  await sleep(500);
  const r = await mp.evaluate(() => ({ open: document.getElementById('panel').classList.contains('open'), title: document.getElementById('panel-title')?.textContent, top: document.getElementById('panel').getBoundingClientRect().top }));
  assert(r.open && r.title === pt.name, `panel ${JSON.stringify(r)} expected ${pt.name}`);
  assert(r.top > 844 * 0.3, `sheet top ${r.top}`);
  await mp.screenshot({ path: path.join(shots, 'phone-panel.png') });
});

await test('phone: list view fits the screen', async () => {
  await mp.tap('#panel-close');
  await mp.tap('.view-switch button[data-view=list]');
  await sleep(500);
  const over = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert(!over, 'list overflows');
  await mp.screenshot({ path: path.join(shots, 'phone-list.png') });
});

await test('phone: no runtime errors', async () => {
  const csp = await mp.evaluate(() => window.__csp);
  assert(csp.length === 0 && m.problems.length === 0, [...csp, ...m.problems].join('\n'));
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
