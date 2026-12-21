// End-to-end tests for index.html in headless Chrome (puppeteer-core).
// Usage: node tests/e2e.mjs   (set CHROME_PATH if Chrome/Edge is not in a standard place)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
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

// Expected values are computed here, independently of the app code.
const html = readFileSync(file, 'utf8');
const data = JSON.parse(html.match(/<script type="application\/json" id="company-data">([\s\S]*?)<\/script>/)[1]);
const sizeOf = (c) => (c.employees == null ? c.size : c.employees >= 1e5 ? 'Giant' : c.employees >= 1e4 ? 'Large' : c.employees >= 1e3 ? 'Medium' : 'Small');
const count = (fn) => data.filter(fn).length;

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (err) { failures.push(name); console.log(`  ✗ ${name}\n      ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });

async function openPage(viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`); });
  page.on('request', (r) => { if (!r.url().startsWith('file:') && !r.url().startsWith('data:')) problems.push(`network request: ${r.url()}`); });
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.classList.contains('ready'));
  return { page, problems };
}
const countText = (page) => page.$eval('#count', (n) => n.textContent);
async function typeSearch(p, q) {
  await p.$eval('#search', (n) => { n.value = ''; n.focus(); });
  await p.type('#search', q);
}
const app = (page, fn, ...args) => page.evaluate(fn, ...args);

/* ---------------- Desktop ---------------- */
console.log('Desktop (1440×900)');
const { page, problems } = await openPage({ width: 1440, height: 900 });

await test('loads without errors, CSP violations or network requests', async () => {
  await sleep(400);
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0, `CSP violations: ${csp.join(', ')}`);
  assert(problems.length === 0, problems.join('\n'));
});

await test('shows live count of all companies', async () => {
  assert((await countText(page)) === `${data.length} of ${data.length} companies match`, await countText(page));
});

await test('data: sizes match employees, ≥12 per sector, ≥30 countries', async () => {
  const appSizes = await app(page, () => window.__companiesMap.companies.map((c) => [c.name, c.sizeGroup]));
  for (const [name, s] of appSizes) assert(sizeOf(data.find((c) => c.name === name)) === s, `${name} size ${s}`);
  const sectors = new Set(data.map((c) => c.sector));
  assert(sectors.size === 10, 'need 10 sectors');
  for (const s of sectors) assert(count((c) => c.sector === s) >= 12, `${s} has < 12`);
  assert(new Set(data.map((c) => c.country)).size >= 30, 'need 30 countries');
});

await test('globe draws land and visible dots', async () => {
  const r = await app(page, () => ({
    land: document.querySelector('.land').getAttribute('d')?.length || 0,
    dots: [...document.querySelectorAll('#globe g.dot')].filter((g) => g.style.display !== 'none').length
  }));
  assert(r.land > 1000, 'land path empty');
  assert(r.dots > 20, `only ${r.dots} visible dots`);
});

await test('dragging rotates the globe and wheel zooms', async () => {
  const before = await app(page, () => [...window.__companiesMap.globe.G.rot]);
  await page.mouse.move(900, 450);
  await page.mouse.down();
  await page.mouse.move(980, 470, { steps: 8 });
  await page.mouse.up();
  await sleep(100);
  const after = await app(page, () => [...window.__companiesMap.globe.G.rot]);
  assert(Math.abs(after[0] - before[0]) > 3, `rotation did not change (${before} → ${after})`);
  const k0 = await app(page, () => window.__companiesMap.globe.G.k);
  await page.mouse.wheel({ deltaY: -400 });
  await sleep(250);
  const k1 = await app(page, () => window.__companiesMap.globe.G.k);
  assert(k1 > k0, `zoom did not increase (${k0} → ${k1})`);
});

await test('clicking a dot opens the side panel', async () => {
  const name = await app(page, () => {
    const g = [...document.querySelectorAll('#globe g.dot')].find((n) => n.style.display !== 'none');
    g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return g.__data__.name;
  });
  await sleep(450);
  const title = await page.$eval('#panel-title', (n) => n.textContent);
  assert(title === name, `panel shows "${title}", expected "${name}"`);
  assert(await page.$eval('#panel', (n) => n.classList.contains('open')), 'panel not open');
});

await test('search by name flies to the company (Toyota → Japan)', async () => {
  await typeSearch(page, 'toyota');
  await page.waitForSelector('#search-results li[role=option]');
  await page.keyboard.press('Enter');
  await sleep(1400);
  const r = await app(page, () => ({ rot: window.__companiesMap.globe.G.rot, sel: window.__companiesMap.state.selected?.name }));
  assert(r.sel === 'Toyota Motor', `selected ${r.sel}`);
  const dl = (((r.rot[0] + 137.16) % 360) + 540) % 360 - 180;
  assert(Math.abs(dl) < 1 && Math.abs(r.rot[1] + 35.08) < 1, `rotation ${r.rot}`);
  assert((await page.$eval('#panel-title', (n) => n.textContent)) === 'Toyota Motor', 'panel title');
});

await test('search ignores accents (nestle → Nestlé) and handles no match', async () => {
  await typeSearch(page, 'nestle');
  const first = await page.$eval('#search-results li[role=option] .r-name', (n) => n.textContent);
  assert(first === 'Nestlé', first);
  await typeSearch(page, 'zzzzqx');
  const none = await page.$eval('#search-results li', (n) => n.textContent);
  assert(none === 'No company found', none);
  await page.keyboard.press('Escape');
});

await test('dots in the same city do not overlap (Tokyo, zoomed in)', async () => {
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Sony Group')); });
  await sleep(1400);
  const overlaps = await app(page, () => {
    const vis = window.__companiesMap.globe.items().filter((c) => c._vis);
    const bad = [];
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i], b = vis[j];
      if (Math.hypot(a._x - b._x, a._y - b._y) < a._r + b._r - 0.5) bad.push(`${a.name}/${b.name}`);
    }
    return { bad, tokyo: vis.filter((c) => c.city === 'Tokyo').length };
  });
  assert(overlaps.tokyo >= 10, `only ${overlaps.tokyo} Tokyo dots visible`);
  assert(overlaps.bad.length === 0, `overlapping: ${overlaps.bad.slice(0, 5).join(', ')}`);
  // Every Tokyo dot must be the top element at its own position (i.e. clickable).
  const unclickable = await app(page, () => {
    const svg = document.getElementById('globe').getBoundingClientRect();
    return window.__companiesMap.globe.items().filter((c) => c._vis && c.city === 'Tokyo').filter((c) => {
      const hit = document.elementFromPoint(svg.left + c._x, svg.top + c._y)?.closest('g.dot');
      return !hit || hit.__data__ !== c;
    }).map((c) => c.name);
  });
  assert(unclickable.length === 0, `not clickable: ${unclickable.join(', ')}`);
  await page.screenshot({ path: path.join(shots, 'desktop-globe-tokyo.png') });
});

await test('parent/subsidiary lines drawn when selected (Volkswagen → Audi, Porsche)', async () => {
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Volkswagen Group')); });
  await sleep(1400);
  const n = await page.$$eval('#globe .links path.link', (p) => p.filter((x) => x.getAttribute('d')).length);
  assert(n === 2, `${n} link lines`);
  const subs = await page.$$eval('#panel .related-list .link-btn', (b) => b.map((x) => x.textContent));
  assert(subs.includes('Audi') && subs.includes('Porsche'), subs.join(','));
  await page.screenshot({ path: path.join(shots, 'desktop-globe-links.png') });
  // Panel link to the parent works.
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Audi')); });
  await sleep(300);
  const parentBtn = await page.$$eval('#panel .facts .link-btn', (b) => b.map((x) => x.textContent));
  assert(parentBtn.includes('Volkswagen Group'), parentBtn.join(','));
});

await test('website link is safe (https, new tab, noopener noreferrer)', async () => {
  const a = await page.$eval('#panel .site-link', (n) => ({ href: n.href, rel: n.rel, target: n.target }));
  assert(a.href.startsWith('https://') && a.rel.includes('noopener') && a.rel.includes('noreferrer') && a.target === '_blank', JSON.stringify(a));
});

await test('sector filter (Finance only) updates count and globe', async () => {
  await page.click('#sectors-none');
  await page.$$eval('#sector-filters input', (ins) => ins.find((i) => i.value === 'Finance').click());
  const exp = count((c) => c.sector === 'Finance');
  assert((await countText(page)) === `${exp} of ${data.length} companies match`, await countText(page));
  const n = await page.$$eval('#globe g.dot', (g) => g.length);
  assert(n === exp, `globe has ${n} dots, expected ${exp}`);
  await page.click('#sectors-all');
});

await test('size filter (Giant off) updates count', async () => {
  await page.$$eval('#size-filters input', (ins) => ins.find((i) => i.value === 'Giant').click());
  const exp = count((c) => sizeOf(c) !== 'Giant');
  assert((await countText(page)) === `${exp} of ${data.length} companies match`, await countText(page));
  await page.$$eval('#size-filters input', (ins) => ins.find((i) => i.value === 'Giant').click());
});

await test('country filter (Japan) updates count', async () => {
  await page.select('#country-filter', 'Japan');
  const exp = count((c) => c.country === 'Japan');
  assert((await countText(page)) === `${exp} of ${data.length} companies match`, await countText(page));
});

await test('public/private filter combines with country (Japan + Private)', async () => {
  await page.$$eval('#own-filters button', (b) => b.find((x) => x.dataset.own === 'Private').click());
  const exp = count((c) => c.country === 'Japan' && c.ownership === 'Private');
  assert((await countText(page)) === `${exp} of ${data.length} companies match`, await countText(page));
  await page.select('#country-filter', '');
  const exp2 = count((c) => c.ownership === 'Private');
  assert((await countText(page)) === `${exp2} of ${data.length} companies match`, await countText(page));
});

await test('filters apply to the Groups view', async () => {
  await page.click('.view-switch button[data-view=groups]');
  await sleep(700);
  const sectorsWithPrivate = new Set(data.filter((c) => c.ownership === 'Private').map((c) => c.sector)).size;
  const n = await page.$$eval('#bubbles g.bubble.sector', (g) => g.length);
  assert(n === sectorsWithPrivate, `${n} sector bubbles, expected ${sectorsWithPrivate}`);
  const total = await page.$$eval('#bubbles g.bubble.sector', (g) => g.reduce((s, x) => s + x.__data__.count, 0));
  assert(total === count((c) => c.ownership === 'Private'), `bubble total ${total}`);
});

await test('Reset clears filters, selection and search', async () => {
  await page.click('#reset');
  await sleep(700);
  assert((await countText(page)) === `${data.length} of ${data.length} companies match`, await countText(page));
  assert(!(await page.$eval('#panel', (n) => n.classList.contains('open'))), 'panel still open');
  assert((await page.$eval('#search', (n) => n.value)) === '', 'search not cleared');
});

await test('Groups: drill All → Technology → Giant → company, breadcrumb back', async () => {
  const sectors = await page.$$eval('#bubbles g.bubble.sector', (g) => g.length);
  assert(sectors === 10, `${sectors} sector bubbles`);
  await page.$$eval('#bubbles g.bubble.sector', (g) => g.find((x) => x.__data__.sector === 'Technology').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(800);
  const sizes = await page.$$eval('#bubbles g.bubble.size', (g) => g.map((x) => x.__data__.size));
  const expSizes = new Set(data.filter((c) => c.sector === 'Technology').map(sizeOf));
  assert(sizes.length === expSizes.size, `size bubbles ${sizes}`);
  let crumbs = await page.$$eval('#breadcrumb .crumb', (c) => c.map((x) => x.textContent));
  assert(crumbs.length === 2 && crumbs[1].startsWith('Technology'), crumbs.join(' > '));
  await page.$$eval('#bubbles g.bubble.size', (g) => g.find((x) => x.__data__.size === 'Giant').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(800);
  const comps = await page.$$eval('#bubbles g.bubble.company', (g) => g.map((x) => x.__data__.label));
  const exp = count((c) => c.sector === 'Technology' && sizeOf(c) === 'Giant');
  assert(comps.length === exp, `${comps.length} company bubbles, expected ${exp}`);
  crumbs = await page.$$eval('#breadcrumb .crumb', (c) => c.map((x) => x.textContent));
  assert(crumbs.length === 3 && crumbs[2].startsWith('Giant'), crumbs.join(' > '));
  await page.screenshot({ path: path.join(shots, 'desktop-groups-tech-giant.png') });
  await page.$$eval('#bubbles g.bubble.company', (g) => g.find((x) => x.__data__.label === 'Microsoft').dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await sleep(400);
  assert((await page.$eval('#panel-title', (n) => n.textContent)) === 'Microsoft', 'panel title');
  await page.$$eval('#breadcrumb button.crumb', (b) => b[0].click());
  await sleep(800);
  assert((await page.$$eval('#bubbles g.bubble.sector', (g) => g.length)) === 10, 'did not return to All');
  await page.screenshot({ path: path.join(shots, 'desktop-groups-all.png') });
});

await test('Groups: keyboard activates a bubble', async () => {
  await page.$eval('#bubbles g.bubble.sector', (g) => g.focus());
  await page.keyboard.press('Enter');
  await sleep(800);
  const crumbs = await page.$$eval('#breadcrumb .crumb', (c) => c.length);
  assert(crumbs === 2, `${crumbs} crumbs`);
});

await test('Groups: search navigates to the company and draws parent lines', async () => {
  await typeSearch(page, 'Porsche');
  await page.keyboard.press('Enter');
  await sleep(900);
  const st = await app(page, () => window.__companiesMap.state.path);
  assert(st[0] === 'Automotive and transport' && st[1] === 'Large', st.join('>'));
  const sel = await page.$$eval('#bubbles g.bubble.selected', (g) => g.map((x) => x.__data__.label));
  assert(sel[0] === 'Porsche', sel.join(','));
  // Jaguar Land Rover and its parent Tata Motors are both Large automotive companies, so they share a level.
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Jaguar Land Rover')); });
  await sleep(900);
  const l2 = await page.$$eval('#bubbles .links path', (p) => p.length);
  assert(l2 === 1, `${l2} lines between Jaguar Land Rover and Tata Motors`);
});

await test('search for a filtered-out company clears filters', async () => {
  await page.click('#sectors-none');
  await typeSearch(page, 'Netflix');
  await page.keyboard.press('Enter');
  await sleep(900);
  assert((await countText(page)) === `${data.length} of ${data.length} companies match`, await countText(page));
  assert((await page.$eval('#panel-title', (n) => n.textContent)) === 'Netflix', 'panel title');
});

await test('switching back to Globe keeps working', async () => {
  await page.click('.view-switch button[data-view=globe]');
  await sleep(600);
  const vis = await page.$eval('#globe-view', (n) => getComputedStyle(n).visibility);
  assert(vis === 'visible', vis);
  await page.screenshot({ path: path.join(shots, 'desktop-globe.png') });
});

await test('performance: a globe frame with all dots renders in under 16 ms', async () => {
  await page.click('#reset');
  await sleep(1000);
  const ms = await app(page, () => {
    const g = window.__companiesMap.globe;
    g.G.auto = false;
    const t0 = performance.now();
    for (let i = 0; i < 60; i++) { g.G.rot[0] += 1.5; g.renderNow(); }
    return (performance.now() - t0) / 60;
  });
  console.log(`      (average ${ms.toFixed(2)} ms per frame)`);
  assert(ms < 16, `${ms.toFixed(1)} ms per frame`);
});

await test('no runtime errors during the desktop session', async () => {
  const csp = await page.evaluate(() => window.__csp);
  assert(csp.length === 0 && problems.length === 0, [...csp, ...problems].join('\n'));
});
await page.close();

/* ---------------- Phone ---------------- */
console.log('Phone (390×844, touch)');
const m = await openPage({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const mp = m.page;

await test('phone: no horizontal overflow and filters are in a drawer', async () => {
  const over = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert(!over, 'page overflows horizontally');
  const hidden = await mp.$eval('#filters', (n) => n.getBoundingClientRect().right <= 1);
  assert(hidden, 'filters drawer should start hidden');
  await mp.tap('#filters-toggle');
  await sleep(450);
  const shown = await mp.$eval('#filters', (n) => n.getBoundingClientRect().left >= -1);
  assert(shown, 'drawer did not open');
  await mp.screenshot({ path: path.join(shots, 'phone-filters.png') });
  await mp.tap('#filters-close');
  await sleep(400);
});

await test('phone: tapping a dot opens a bottom sheet', async () => {
  await mp.screenshot({ path: path.join(shots, 'phone-globe.png') });
  await mp.evaluate(() => { window.__companiesMap.globe.G.auto = false; });
  await sleep(500); // let any resize from the screenshot settle
  const pt = await mp.evaluate(() => {
    const svg = document.getElementById('globe').getBoundingClientRect();
    const c = window.__companiesMap.globe.items().find((d) => d._vis && d._x > 40 && d._x < svg.width - 60 && d._y > 40 && d._y < svg.height - 120);
    return { x: svg.left + c._x, y: svg.top + c._y, name: c.name };
  });
  await mp.touchscreen.tap(pt.x, pt.y);
  await sleep(500);
  const r = await mp.evaluate(() => ({ open: document.getElementById('panel').classList.contains('open'), title: document.getElementById('panel-title')?.textContent, top: document.getElementById('panel').getBoundingClientRect().top }));
  assert(r.open && r.title === pt.name, `panel ${JSON.stringify(r)} expected ${pt.name}`);
  assert(r.top > 844 * 0.3, `sheet top ${r.top}`);
  await mp.screenshot({ path: path.join(shots, 'phone-panel.png') });
});

await test('phone: groups view renders and tap drills down', async () => {
  await mp.tap('#panel-close');
  await mp.tap('.view-switch button[data-view=groups]');
  await sleep(700);
  const n = await mp.$$eval('#bubbles g.bubble.sector', (g) => g.length);
  assert(n === 10, `${n} bubbles`);
  const box = await mp.$eval('#bubbles g.bubble.sector', (g) => { const r = g.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await mp.touchscreen.tap(box.x, box.y);
  await sleep(800);
  assert((await mp.$$eval('#breadcrumb .crumb', (c) => c.length)) === 2, 'did not drill down');
  await mp.screenshot({ path: path.join(shots, 'phone-groups.png') });
});

await test('phone: no runtime errors', async () => {
  const csp = await mp.evaluate(() => window.__csp);
  assert(csp.length === 0 && m.problems.length === 0, [...csp, ...m.problems].join('\n'));
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
