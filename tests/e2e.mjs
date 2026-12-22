// End-to-end tests for companies.html in headless Chrome (puppeteer-core).
// Usage: node tests/e2e.mjs   (set CHROME_PATH if Chrome/Edge is not in a standard place)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'companies.html');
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
const packed = JSON.parse(block('map-data'));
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
const app = (page, fn, ...args) => page.evaluate(fn, ...args);
const countText = (page) => page.$eval('#count', (n) => n.textContent);
const cardTitle = (page) => page.$eval('#card-title', (n) => n.textContent).catch(() => null);
const cardOpen = (page) => page.$eval('#card', (n) => !n.hidden);
async function typeSearch(p, q) {
  await p.$eval('#search', (n) => { n.value = ''; n.focus(); });
  await p.type('#search', q);
}
// Wait until the camera has stopped moving.
async function waitStill(page, timeout = 8000) {
  const snap = () => app(page, () => { const g = window.__companiesMap.globe.G; return JSON.stringify([g.rot.map((v) => v.toFixed(4)), g.k.toFixed(3)]); });
  const end = Date.now() + timeout;
  let prev = await snap();
  while (Date.now() < end) {
    await sleep(250);
    const cur = await snap();
    if (cur === prev) return;
    prev = cur;
  }
}
async function flyTo(page, lon, lat, k) {
  await app(page, (lon, lat, k) => window.__companiesMap.globe.flyToPoint(lon, lat, k), lon, lat, k);
  await sleep(300);
  await waitStill(page);
}
// Page position of a visible, clickable bubble chosen by pick(c, x, y, r), clear of the floating UI.
const bubble = (page, pick) => app(page, (src) => {
  const m = window.__companiesMap, g = m.globe;
  const pickFn = new Function(`return (${src})`)();
  const o = document.getElementById('overlay').getBoundingClientRect();
  const ui = ['#topbar', '#sponsor', '#card', '#filters'].map((q) => document.querySelector(q)).filter((n) => n && !n.hidden).map((n) => n.getBoundingClientRect());
  const free = (x, y) => !ui.some((b) => x > b.left - 10 && x < b.right + 10 && y > b.top - 10 && y < b.bottom + 10);
  for (const c of m.visible()) {
    const p = g.project(c);
    if (!p) continue;
    const r = g.radiusPx(c), x = o.left + p.x, y = o.top + p.y;
    if (x < 30 || y < 30 || x > o.width - 30 || y > o.height - 30 || !free(x, y)) continue;
    if (g.hitTest(x, y) !== c) continue;
    if (pickFn(c, x, y, r)) return { x, y, r, name: c.name };
  }
  return null;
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

await test('WebGL Earth with texture; company dots drawn on the GPU', async () => {
  const e = await app(page, () => ({ ok: window.__companiesMap.globe.earth.ok, textured: window.__companiesMap.globe.earth.textured, gpu: window.__companiesMap.globe.gpuDots }));
  assert(e.ok && e.textured && e.gpu, JSON.stringify(e));
  await page.screenshot({ path: path.join(shots, 'desktop-globe.png') });
});

await test('data: valid types and sizes, ≥12 per type, ≥30 countries, known companies present', async () => {
  for (const c of data) {
    assert(SECTOR_KEYS.includes(c.sector), `${c.name}: sector ${c.sector}`);
    assert(c.employees == null || sizeOf(c) === c.size, `${c.name}: size ${c.size} vs ${c.employees}`);
    assert(Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180, `${c.name}: coordinates`);
  }
  for (const s of SECTOR_KEYS.filter((k) => k !== 'other')) assert(count((c) => c.sector === s) >= 12, `${s} has < 12`);
  assert(new Set(data.map((c) => c.country)).size >= 30, 'need 30 countries');
  for (const n of ['Toyota Motor', 'Microsoft', 'Nestlé', 'Saudi Aramco']) assert(data.some((c) => c.name === n), `${n} missing`);
  assert((await app(page, () => window.__companiesMap.companies.length)) === data.length, 'app lost companies');
});

await test('left: type filter lists every type with its count; right: company of the day', async () => {
  const rows = await page.$$eval('#chips .chip', (b) => b.map((x) => [x.dataset.sector || '*', x.querySelector('.n')?.textContent]));
  assert(rows[0][0] === '*' && rows[0][1] === fmt.format(data.length), JSON.stringify(rows[0]));
  for (const [k, n] of rows.slice(1)) assert(n === fmt.format(count((c) => c.sector === k)), `${k}: ${n}`);
  const f = await page.$eval('#filters', (n) => n.getBoundingClientRect().left);
  const s = await page.$eval('#sponsor', (n) => n.getBoundingClientRect().right);
  assert(f < 100 && s > 1300, `filters at ${f}, sponsor ends at ${s}`);
  assert((await countText(page)) === `${fmt.format(data.length)} shown`, await countText(page));
});

await test('no two bubbles overlap at their true size', async () => {
  const r = await app(page, () => {
    const D = Math.PI / 180;
    const cs = window.__companiesMap.companies.map((c) => {
      const la = c.dlat * D, lo = c.dlon * D;
      return { c, v: [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], r: c.wr * D };
    }).sort((a, b) => a.v[0] - b.v[0]);
    const maxR = Math.max(...cs.map((x) => x.r));
    const bad = [];
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length && cs[j].v[0] - cs[i].v[0] < 2 * maxR; j++) {
      const a = cs[i], b = cs[j];
      if (Math.hypot(a.v[0] - b.v[0], a.v[1] - b.v[1], a.v[2] - b.v[2]) < (a.r + b.r) * 0.995) bad.push(`${a.c.name}/${b.c.name}`);
    }
    let maxKm = 0;
    for (const { c } of cs) maxKm = Math.max(maxKm, Math.hypot(c.dlat - c.lat, (c.dlon - c.lon) * Math.cos(c.lat * D)) * 111);
    return { bad: bad.slice(0, 5), n: bad.length, maxKm };
  });
  assert(r.n === 0, `${r.n} overlaps, e.g. ${r.bad.join(', ')}`);
  assert(r.maxKm < 250, `a bubble was moved ${r.maxKm.toFixed(0)} km from its HQ`);
});

await test('bubble size follows market value / net worth (estimated when unknown)', async () => {
  const r = await app(page, () => {
    const cs = window.__companiesMap.companies;
    const pairs = cs.map((c) => [c.value, c.wr]).sort((a, b) => a[0] - b[0]);
    const by = (n) => { const c = cs.find((x) => x.name === n); return { value: c.value, valueKind: c.valueKind }; };
    const kinds = {};
    for (const c of cs) kinds[c.valueKind] = (kinds[c.valueKind] || 0) + 1;
    return { pairs, missing: cs.filter((c) => !(c.value > 0)).length, kinds, ms: by('Microsoft'), apple: by('Apple'),
      maxWr: Math.max(...cs.map((c) => c.wr)), minWr: Math.min(...cs.map((c) => c.wr)) };
  });
  assert(r.missing === 0, `${r.missing} companies without a value`);
  for (let i = 1; i < r.pairs.length; i++) assert(r.pairs[i][1] >= r.pairs[i - 1][1], `size not increasing at $${r.pairs[i][0]}`);
  assert(r.kinds.market > 100 && r.kinds.equity > 300, JSON.stringify(r.kinds));
  assert(r.ms.valueKind === 'market' && r.ms.value > 5e11 && r.ms.value < 2e13, `Microsoft ${r.ms.value} ${r.ms.valueKind}`);
  assert(r.apple.value > 5e11, `Apple ${r.apple.value}`);
  assert(r.maxWr > r.minWr * 6, `sizes too similar: ${r.minWr}..${r.maxWr}`);
});

await test('card shows the value, and says "estimate" when it is one', async () => {
  const pick = async (kind) => app(page, (k) => {
    const m = window.__companiesMap, c = m.companies.find((x) => x.valueKind === k);
    m.selectCompany(c);
    return { kind: c.valueKind, text: document.querySelector('#card-body').textContent };
  }, kind);
  const market = await pick('market');
  assert(/Value/.test(market.text) && /market value/.test(market.text) && !/estimate/i.test(market.text.split('Values in US$')[0]), market.text);
  const equity = await pick('equity');
  assert(/net worth/.test(equity.text), equity.text);
  for (const k of ['est-revenue', 'est-employees', 'est-type']) {
    const est = await pick(k);
    assert(/Value \(estimate\)/.test(est.text) && /≈ US\$\d/.test(est.text) && /Estimates are not reported/.test(est.text), `${k}: ${est.text}`);
  }
  await page.click('#card-close');
});

await test('zoomed out: no names; zoomed in: names written inside bubbles', async () => {
  await app(page, () => { window.__companiesMap.globe.G.auto = false; });
  const far = await app(page, () => window.__companiesMap.globe.labels().length);
  assert(far === 0, `${far} names shown zoomed out`);
  await flyTo(page, 139.72, 35.68, 60);
  const near = await app(page, () => {
    const g = window.__companiesMap.globe, names = new Set(g.labels());
    const shown = window.__companiesMap.visible().filter((c) => names.has(c.name));
    return { n: names.size, minR: Math.min(...shown.map((c) => g.radiusPx(c))) };
  });
  assert(near.n >= 20, `only ${near.n} names in Tokyo`);
  assert(near.minR >= 12, `a name was drawn in a ${near.minR.toFixed(1)} px bubble`);
  await page.screenshot({ path: path.join(shots, 'desktop-tokyo.png') });
});

await test('clicking a bubble opens its company card', async () => {
  const pt = await bubble(page, (c, x, y, r) => r > 14);
  assert(pt, 'no bubble to click');
  await page.mouse.click(pt.x, pt.y);
  await sleep(300);
  assert(await cardOpen(page), 'card not open');
  assert((await cardTitle(page)) === pt.name, `card shows ${await cardTitle(page)}, expected ${pt.name}`);
  const facts = await page.$eval('#card .facts', (n) => n.textContent);
  assert(/Employees/.test(facts) && /Founded/.test(facts), 'facts missing');
  await page.screenshot({ path: path.join(shots, 'desktop-card.png') });
  await page.click('#card-close');
  assert(!(await cardOpen(page)), 'card did not close');
});

await test('type filter: first click shows only that type, next click adds one, "All" resets', async () => {
  await page.click('#chips .chip[data-sector=energy]');
  assert((await countText(page)) === `${fmt.format(count((c) => c.sector === 'energy'))} shown`, await countText(page));
  assert(await app(page, () => window.__companiesMap.visible().every((c) => c.sector === 'energy')), 'other types visible');
  await page.click('#chips .chip[data-sector=tech]');
  assert((await countText(page)) === `${fmt.format(count((c) => c.sector === 'energy' || c.sector === 'tech'))} shown`, await countText(page));
  // Filtered-out bubbles cannot be clicked.
  const hiddenHit = await app(page, () => {
    const m = window.__companiesMap, g = m.globe, o = document.getElementById('overlay').getBoundingClientRect();
    const hidden = m.companies.filter((c) => c.sector === 'finance').map((c) => ({ c, p: g.project(c) })).find((x) => x.p && x.p.x > 300 && x.p.x < 1100 && x.p.y > 100 && x.p.y < 800);
    return hidden ? g.hitTest(o.left + hidden.p.x, o.top + hidden.p.y)?.sector ?? null : 'none';
  });
  assert(hiddenHit !== 'finance', 'a hidden finance bubble was clickable');
  await page.screenshot({ path: path.join(shots, 'desktop-filtered.png') });
  await page.click('#chips .chip.all');
  assert((await countText(page)) === `${fmt.format(data.length)} shown`, await countText(page));
});

await test('Find: Toyota flies there, opens the card and shows its name', async () => {
  await typeSearch(page, 'toyota motor');
  await page.waitForSelector('#search-results li[role=option]');
  await page.keyboard.press('Enter');
  await sleep(300);
  await waitStill(page);
  assert((await cardTitle(page)) === 'Toyota Motor', `card ${await cardTitle(page)}`);
  const r = await app(page, () => {
    const m = window.__companiesMap, c = m.companies.find((x) => x.name === 'Toyota Motor');
    return { named: m.globe.labels().includes('Toyota Motor'), rot: [...m.globe.G.rot], c: [c.dlon, c.dlat] };
  });
  const dl = (((r.rot[0] + r.c[0]) % 360) + 540) % 360 - 180;
  assert(Math.abs(dl) < 0.5 && Math.abs(r.rot[1] + r.c[1]) < 0.5, `camera ${r.rot} vs ${r.c}`);
  assert(r.named, 'Toyota name not shown in its bubble');
});

await test('Find ignores accents (nestle → Nestlé) and handles no match', async () => {
  await typeSearch(page, 'nestle');
  await page.waitForFunction(() => [...document.querySelectorAll('#search-results .r-name')].some((n) => n.textContent === 'Nestlé'), { timeout: 3000 }).catch(() => {});
  const names = await page.$$eval('#search-results li[role=option] .r-name', (n) => n.map((x) => x.textContent));
  assert(names.includes('Nestlé'), names.join(', '));
  await typeSearch(page, 'zzzzqxqq');
  await sleep(200);
  assert((await page.$eval('#search-results li', (n) => n.textContent)) === 'No company found', 'no-match text');
  await page.keyboard.press('Escape');
});

await test('card links: parent and subsidiaries (Volkswagen Group → Audi, Porsche)', async () => {
  await app(page, () => { const m = window.__companiesMap; m.focusCompany(m.companies.find((c) => c.name === 'Volkswagen Group')); });
  await sleep(300);
  await waitStill(page);
  const subs = await page.$$eval('#card .related .link-btn', (b) => b.map((x) => x.textContent));
  assert(subs.includes('Audi') && subs.includes('Porsche'), subs.join(','));
  await page.$$eval('#card .related .link-btn', (b) => b.find((x) => x.textContent === 'Audi').click());
  await sleep(300);
  await waitStill(page);
  assert((await cardTitle(page)) === 'Audi', 'did not open Audi');
  const parent = await page.$$eval('#card .facts .link-btn', (b) => b.map((x) => x.textContent));
  assert(parent.includes('Volkswagen Group'), parent.join(','));
});

await test('card links are safe (https, new tab, noopener noreferrer)', async () => {
  const links = await page.$$eval('#card a', (as) => as.map((n) => ({ href: n.href, rel: n.rel, target: n.target })));
  assert(links.length > 0, 'no links');
  for (const a of links) assert(/^https:\/\//.test(a.href) && a.rel.includes('noopener') && a.rel.includes('noreferrer') && a.target === '_blank', JSON.stringify(a));
});

await test('company of the day: labelled Sponsored and cannot be closed', async () => {
  const t = await page.$eval('#sponsor', (n) => ({ hidden: n.hidden, text: n.textContent, buttons: [...n.querySelectorAll('button, a')].map((b) => b.textContent.trim()) }));
  assert(!t.hidden && /Sponsored/.test(t.text) && /This spot is available: feature your company/.test(t.text), JSON.stringify(t));
  assert(!/here for a day/.test(t.text), 'old text');
  assert(t.buttons.length === 1 && t.buttons[0] === 'Contact us', `banner controls: ${t.buttons}`);
});

await test('labels cannot be highlighted by accident; a click on the map clears a selection', async () => {
  // Double-clicking or dragging over the title and filter must not select them.
  const h1 = await page.$eval('#topbar h1', (n) => { const b = n.getBoundingClientRect(); return { x: b.left + 20, y: b.top + b.height / 2, r: b.right - 10 }; });
  await page.mouse.click(h1.x, h1.y, { clickCount: 2 });
  await page.mouse.move(h1.x, h1.y);
  await page.mouse.down();
  await page.mouse.move(h1.r, h1.y + 400, { steps: 6 });
  await page.mouse.up();
  const sel = await app(page, () => window.getSelection().toString());
  assert(sel.trim() === '', `selected: "${sel.slice(0, 60)}"`);
  // A selection made some other way (e.g. in the card) is cleared by clicking the globe.
  await app(page, () => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#sponsor')); const s = window.getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.mouse.click(800, 820);
  await sleep(100);
  assert(await app(page, () => window.getSelection().isCollapsed), 'selection not cleared by a click on the map');
  await page.keyboard.press('Escape');
  await app(page, () => { const g = window.__companiesMap; if (g.state.selected) document.querySelector('#card-close')?.click(); });
});

await test('zoom bar: + and − zoom, dragging the track sets the zoom, the handle follows', async () => {
  await app(page, () => { const g = window.__companiesMap.globe; g.G.auto = false; g.zoomTo(2, 1); });
  await waitStill(page);
  const k = () => app(page, () => window.__companiesMap.globe.G.k);
  const thumbY = () => page.$eval('#zoom-thumb', (n) => n.getBoundingClientRect().top);
  const bar = await page.$eval('#zoombar', (n) => { const b = n.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, hidden: n.hidden }; });
  assert(!bar.hidden && bar.x > 1000 && bar.y > 400, `zoom bar at ${JSON.stringify(bar)}`);
  const k0 = await k(), y0 = await thumbY();
  // Wait for the zoom to reach a value (a slow machine may not start the animation at once).
  const reach = (target) => page.waitForFunction((t) => Math.abs(window.__companiesMap.globe.G.k - t) < 0.02, { timeout: 8000 }, target).catch(() => {});
  await page.click('#zoom-in');
  await reach(k0 * 2);
  const k1 = await k(), y1 = await thumbY();
  assert(Math.abs(k1 / k0 - 2) < 0.05, `+ went from ${k0} to ${k1}`);
  assert(y1 < y0 - 3, `handle did not move up (${y0} → ${y1})`);
  await page.click('#zoom-out');
  await reach(k0);
  assert(Math.abs((await k()) - k0) < 0.05, 'zoom out did not return');
  const t = await page.$eval('#zoom-track', (n) => { const b = n.getBoundingClientRect(); return { x: b.left + b.width / 2, top: b.top, h: b.height }; });
  await page.mouse.click(t.x, t.top + 2);
  assert((await k()) > 400, `top of track gives k=${await k()}`);
  await page.mouse.move(t.x, t.top + t.h * 0.2);
  await page.mouse.down();
  await page.mouse.move(t.x, t.top + t.h + 30, { steps: 4 }); // past the end: pointer capture keeps the drag
  await page.mouse.up();
  assert((await k()) < 1, `dragging to the bottom gives k=${await k()}`);
  assert(await page.$eval('#zoom-out', (n) => n.disabled), 'zoom out should be disabled at the farthest zoom');
  await page.focus('#zoom-track');
  await page.keyboard.press('ArrowUp');
  await waitStill(page);
  assert((await k()) > 1, 'arrow key did not zoom');
  await app(page, () => window.__companiesMap.globe.zoomTo(1, 1));
  await waitStill(page);
});

await test('performance: frames render fast from far away to deep zoom', async () => {
  await page.click('#card-close').catch(() => {});
  const res = await app(page, () => {
    const g = window.__companiesMap.globe;
    g.G.auto = false;
    const out = {};
    for (const k of [1, 10, 60, 300]) {
      g.G.k = k; g.G.rot = [-139.7, -35.7, 0]; g.renderNow();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) { g.G.rot[0] += 0.02 / Math.sqrt(k); g.renderNow(); }
      out[k] = (performance.now() - t0) / 20;
    }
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

/* ---------------- Vacant spot with a contact address ---------------- */
console.log('Company of the day (vacant, contact address set)');
for (const url of ['mailto:ads@example.com', 'https://example.com/advertise', 'javascript:alert(1)']) {
  // The same page also tests the "Buy me a coffee" link with that url (https only).
  const tmp = path.join(shots, 'contact-test.html');
  writeFileSync(tmp, html.replace(/(<script type="application\/json" id="sponsors">)[\s\S]*?(<\/script>)/, `$1${JSON.stringify({ contact: { url }, support: { url }, schedule: [] })}$2`));
  const s = await openPage({ width: 1440, height: 900 }, pathToFileURL(tmp).href);
  await test(`"Contact us" with ${url.split(':')[0]}`, async () => {
    const r = await s.page.$eval('#sponsor', (n) => {
      const a = n.querySelector('a.sp-btn'), b = n.querySelector('button.sp-btn');
      return { text: n.textContent, href: a?.href, target: a?.target, rel: a?.rel, disabled: b?.disabled };
    });
    assert(/feature your company/.test(r.text) && /Contact us/.test(r.text), r.text);
    if (url.startsWith('javascript')) assert(!r.href && r.disabled, `unsafe url used: ${JSON.stringify(r)}`);
    else if (url.startsWith('mailto')) assert(r.href === url && !r.target, JSON.stringify(r));
    else assert(r.href === url && r.target === '_blank' && r.rel.includes('noopener'), JSON.stringify(r));
    const c = await s.page.$eval('#support', (n) => { const b = n.getBoundingClientRect(); return { text: n.textContent, href: n.getAttribute('href'), off: n.classList.contains('off'), hidden: n.hidden, x: b.left, y: b.bottom }; });
    assert(!c.hidden && /Buy me a coffee/.test(c.text) && c.x < 40 && c.y > 900 - 60, `coffee link ${JSON.stringify(c)}`);
    if (url.startsWith('https')) assert(c.href === url && !c.off, JSON.stringify(c));
    else assert(!c.href && c.off, `coffee link accepted ${url}`);
  });
  await s.page.close();
}

/* ---------------- Company of the day with a sponsor ---------------- */
console.log('Company of the day (sponsor scheduled for today)');
{
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sponsors = { contact: { text: 'Spot available', url: null }, schedule: [{ date: today, name: 'Toyota Motor', tagline: 'Test tagline <b>not html</b>', website: 'javascript:alert(1)' }] };
  const tmp = path.join(shots, 'sponsor-test.html');
  writeFileSync(tmp, html.replace(/(<script type="application\/json" id="sponsors">)[\s\S]*?(<\/script>)/, `$1${JSON.stringify(sponsors)}$2`));
  const s = await openPage({ width: 1440, height: 900 }, pathToFileURL(tmp).href);

  await test('shows the sponsor on the right, labelled Sponsored, with safe links only', async () => {
    const b = await s.page.$eval('#sponsor', (n) => ({ hidden: n.hidden, text: n.textContent, html: n.innerHTML, links: [...n.querySelectorAll('a')].map((a) => ({ href: a.href, rel: a.rel })) }));
    assert(!b.hidden && b.text.includes('Toyota Motor') && b.text.includes('Sponsored'), JSON.stringify(b.text));
    assert(!b.html.includes('<b>not html</b>'), 'tagline was injected as HTML');
    for (const a of b.links) assert(a.href.startsWith('https://') && a.rel.includes('sponsored'), JSON.stringify(a));
    await s.page.screenshot({ path: path.join(shots, 'desktop-sponsor.png') });
  });
  await test('"Show on map" flies to the sponsor; its card is marked Sponsored', async () => {
    await s.page.click('#sponsor .sp-btn');
    await sleep(300);
    await waitStill(s.page);
    assert((await cardTitle(s.page)) === 'Toyota Motor', 'card title');
    assert(await s.page.$('#card .sponsor-tag'), 'card has no Sponsored tag');
    const box = await s.page.$eval('#card', (n) => { const r = n.getBoundingClientRect(); return { top: r.top, left: r.left }; });
    const sp = await s.page.$eval('#sponsor', (n) => { const r = n.getBoundingClientRect(); return { bottom: r.bottom, left: r.left, right: r.right }; });
    assert(box.top >= sp.bottom - 1, `card covers the sponsor (card top ${box.top}, sponsor bottom ${sp.bottom}, sponsor ${sp.left}-${sp.right}, card ${box.left})`);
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

await test('phone: no horizontal overflow; types row, search and sponsor visible', async () => {
  assert(!(await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)), 'page overflows horizontally');
  const r = await mp.evaluate(() => {
    const box = (q) => document.querySelector(q).getBoundingClientRect();
    return { chips: box('#chips').bottom, search: box('#search').top, sponsored: getComputedStyle(document.querySelector('#sponsor .sp-label em')).display };
  });
  assert(r.chips > 844 - 80 && r.search < 120 && r.sponsored !== 'none', JSON.stringify(r));
  const zb = await mp.$eval('#zoombar', (n) => { const b = n.getBoundingClientRect(); return { right: b.right, bottom: b.bottom, hidden: n.hidden }; });
  assert(!zb.hidden && zb.right <= 390 && zb.bottom < 844 - 70, `phone zoom bar ${JSON.stringify(zb)}`);
  await mp.screenshot({ path: path.join(shots, 'phone-globe.png') });
});

await test('phone: tapping a bubble opens a bottom sheet', async () => {
  await app(mp, () => { window.__companiesMap.globe.G.auto = false; });
  await flyTo(mp, 139.72, 35.68, 120);
  const pt = await bubble(mp, (c, x, y, r) => r > 10);
  assert(pt, 'no bubble to tap');
  await mp.touchscreen.tap(pt.x, pt.y);
  await sleep(500);
  const r = await mp.evaluate(() => ({ open: !document.getElementById('card').hidden, title: document.getElementById('card-title')?.textContent, top: document.getElementById('card').getBoundingClientRect().top }));
  assert(r.open && r.title === pt.name, `card ${JSON.stringify(r)} expected ${pt.name}`);
  assert(r.top > 844 * 0.35, `sheet top ${r.top}`);
  await mp.screenshot({ path: path.join(shots, 'phone-card.png') });
});

await test('phone: no runtime errors', async () => {
  const csp = await mp.evaluate(() => window.__csp);
  assert(csp.length === 0 && m.problems.length === 0, [...csp, ...m.problems].join('\n'));
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
