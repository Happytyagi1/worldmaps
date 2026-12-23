// Tests for what search engines and AI assistants see (scripts/seo.mjs), after `npm run build`:
// - every text page in site/: one title, a description, its canonical address, one h1, valid JSON-LD,
//   no "undefined"/"NaN", internal links that lead somewhere, estimates marked as estimates
// - sitemap.xml lists exactly the pages that exist; robots.txt allows everyone and names the sitemap
// - the home page and every map carry a canonical address, share tags and valid JSON-LD
// - in Chrome (desktop and phone), served with the live site's addresses: no errors or CSP
//   violations, nothing wider than the screen, and a 404 page for unknown addresses
import { readFileSync, readdirSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PAGES } from '../scripts/pages.mjs';
import { SITE, OUT_DIR, pathOf, freshYear } from '../scripts/seo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, OUT_DIR);
const shots = path.join(root, 'tests', 'screenshots');
mkdirSync(shots, { recursive: true });
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

if (!existsSync(site)) { console.error(`${OUT_DIR}/ is missing: run npm run build`); process.exit(1); }
const built = PAGES.filter((p) => existsSync(path.join(root, p.out)));
const files = (dir) => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });
const htmlFiles = files(site).filter((f) => f.endsWith('.html') && path.basename(f) !== '404.html');
const urlOf = (f) => `/${path.relative(site, f).replace(/\\/g, '/').replace(/\.html$/, '')}`;
const known = new Set(['/', ...built.map(pathOf), ...htmlFiles.map(urlOf)]);
const text = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ');
const one = (html, re) => [...html.matchAll(re)].map((m) => m[1]);

console.log(`SEO: ${htmlFiles.length} text pages, ${built.length} maps`);

await test('every text page: title, description, canonical, one h1, JSON-LD, no broken values', async () => {
  const titles = new Map(), descs = new Map(), bad = [];
  for (const f of htmlFiles) {
    const html = readFileSync(f, 'utf8'), u = urlOf(f);
    const t = one(html, /<title>([^<]*)<\/title>/g), d = one(html, /<meta name="description" content="([^"]*)"/g);
    const canon = one(html, /<link rel="canonical" href="([^"]*)"/g), h1 = one(html, /<h1>([^<]*)<\/h1>/g);
    if (t.length !== 1 || !t[0].trim()) bad.push(`${u}: title`);
    if (d.length !== 1 || d[0].length < 40 || d[0].length > 170) bad.push(`${u}: description of ${d[0]?.length} chars`);
    if (canon.length !== 1 || canon[0] !== SITE + u) bad.push(`${u}: canonical ${canon}`);
    if (h1.length !== 1) bad.push(`${u}: ${h1.length} h1`);
    for (const j of one(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try { const o = JSON.parse(j); if (o['@context'] !== 'https://schema.org') bad.push(`${u}: JSON-LD context`); } catch { bad.push(`${u}: JSON-LD does not parse`); }
    }
    if (!html.includes('application/ld+json')) bad.push(`${u}: no JSON-LD`);
    if (/\b(undefined|NaN|null)\b|\[object/.test(text(html))) bad.push(`${u}: "undefined", "NaN" or "null" in the text`);
    if (u !== '/privacy' && !/<tbody>\n<tr>/.test(html)) bad.push(`${u}: empty table`);
    titles.set(t[0], [...(titles.get(t[0]) || []), u]);
    descs.set(d[0], [...(descs.get(d[0]) || []), u]);
  }
  for (const [t, us] of titles) if (us.length > 1) bad.push(`same title "${t}" on ${us.join(', ')}`);
  for (const [d, us] of descs) if (us.length > 1) bad.push(`same description on ${us.join(', ')}`);
  assert(!bad.length, bad.slice(0, 12).join('\n      '));
});

await test('every link on the text pages leads to a page that exists', async () => {
  const bad = [];
  for (const f of [...htmlFiles, path.join(site, '404.html')]) {
    for (const href of one(readFileSync(f, 'utf8'), /href="([^"]*)"/g)) {
      if (/^https:\/\/(en\.wikipedia\.org\/wiki\/|www\.wikidata\.org\/wiki\/Q\d+$|worldmaps\.site\/)/.test(href)) continue;
      // The privacy page links to Google's ad policies and settings, and to the contact address.
      if (urlOf(f) === '/privacy' && /^(https:\/\/(policies\.google\.com|adssettings\.google\.com|www\.aboutads\.info|www\.cloudflare\.com)\/|mailto:)/.test(href)) continue;
      const p = href.replace(/#.*$/, '');
      if (!href.startsWith('/') || !known.has(p)) bad.push(`${urlOf(f)} → ${href}`);
    }
  }
  assert(!bad.length, bad.slice(0, 12).join('\n      '));
});

await test('every map has a list page, and its type and country pages link from it', async () => {
  for (const page of built) {
    const f = path.join(site, `${pathOf(page).slice(1)}/list.html`);
    assert(existsSync(f), `${pathOf(page)}/list is missing`);
    const html = readFileSync(f, 'utf8');
    const sub = htmlFiles.map(urlOf).filter((u) => u.startsWith(`${pathOf(page)}/`) && !u.endsWith('/list'));
    const missing = sub.filter((u) => !html.includes(`href="${u}"`));
    assert(!missing.length, `${pathOf(page)}/list does not link to ${missing.slice(0, 5).join(', ')}`);
  }
});

await test('companies: every estimated value in a table is marked as an estimate', async () => {
  const page = PAGES.find((p) => p.key === 'companies');
  if (!page || !built.includes(page)) return;
  const data = JSON.parse(readFileSync(path.join(root, page.data), 'utf8'));
  const year = freshYear(data.generated || data.fetched);
  const top = data[page.listKey].filter((c) => c.valueYear >= year).sort((a, b) => (b.value || 0) - (a.value || 0) || String(a.name).localeCompare(String(b.name))).slice(0, 100);
  const est = top.filter((c) => String(c.valueKind || '').startsWith('est')).length;
  const html = readFileSync(path.join(site, 'companies/list.html'), 'utf8');
  const marked = (html.match(/<small class="est">estimate<\/small>/g) || []).length;
  assert(marked === est, `${est} estimates in the top 100, ${marked} marked`);
});

await test('net worth and company values: no figure older than 18 months is ranked', async () => {
  for (const key of ['people', 'companies']) {
    const page = PAGES.find((p) => p.key === key);
    if (!page || !built.includes(page)) continue;
    const html = readFileSync(path.join(site, `${key}/list.html`), 'utf8');
    const year = freshYear(JSON.parse(readFileSync(path.join(root, page.data), 'utf8')).generated);
    const years = [...html.matchAll(/<small>(?:reported|market value|net worth), (\d{4})<\/small>/g)].map((m) => Number(m[1]));
    assert(years.length >= 50, `${key}: only ${years.length} dated figures in the table`);
    const old = years.filter((y) => y < year);
    assert(!old.length, `${key}: ranked figures from ${[...new Set(old)].join(', ')}`);
    assert(/not ranked here/.test(html), `${key}: no note about the figures left out`);
  }
});

await test('lakes on a border are listed under every country they are in; list pages show the area', async () => {
  const page = PAGES.find((p) => p.key === 'lakes');
  if (!page || !built.includes(page)) return;
  const items = JSON.parse(readFileSync(path.join(root, page.data), 'utf8')).items;
  const shared = items.filter((c) => c.countries?.length > 1);
  assert(shared.length >= 20, `only ${shared.length} lakes in more than one country`);
  const canada = readFileSync(path.join(site, 'lakes/country/canada.html'), 'utf8');
  for (const n of ['Lake Superior', 'Lake Huron', 'Lake Erie', 'Lake Ontario']) assert(canada.includes(`>${n}</a>`), `${n} missing from Lakes in Canada`);
  const list = readFileSync(path.join(site, 'lakes/list.html'), 'utf8');
  assert(/<th scope="col">Area<\/th>/.test(list) && /\d km²/.test(list), 'no area column on the lakes list');
});

await test('list pages: key facts, questions, source and update date; a method page', async () => {
  const bad = [];
  for (const page of built) {
    const html = readFileSync(path.join(site, `${pathOf(page).slice(1)}/list.html`), 'utf8');
    if (!/<h2>Key facts<\/h2>/.test(html) || (html.match(/<dt>/g) || []).length < 2) bad.push(`${pathOf(page)}/list: facts or questions`);
    if (!/Data updated \d{1,2} [A-Z][a-z]+ 20\d\d/.test(html)) bad.push(`${pathOf(page)}/list: no update date`);
    if (!html.includes('"@type":"FAQPage"')) bad.push(`${pathOf(page)}/list: no FAQPage`);
  }
  const method = readFileSync(path.join(site, 'method.html'), 'utf8');
  if ((method.match(/<tr><td class="name">/g) || []).length !== built.length) bad.push('/method: not one row per map');
  assert(!bad.length, bad.slice(0, 12).join('\n      '));
});

await test('no thin pages: every type and country page ranks at least 10', async () => {
  const bad = htmlFiles.filter((f) => /[\\/](type|country)[\\/]/.test(f)).filter((f) => (readFileSync(f, 'utf8').match(/<td class="n">/g) || []).length < 10);
  assert(!bad.length, bad.slice(0, 8).map(urlOf).join(', '));
});

await test('sitemap.xml lists exactly the pages that exist; robots.txt and llms.txt', async () => {
  const xml = readFileSync(path.join(site, 'sitemap.xml'), 'utf8');
  const locs = one(xml, /<loc>([^<]*)<\/loc>/g).map((l) => l.replace(SITE, '') || '/');
  const extra = locs.filter((u) => !known.has(u)), missing = [...known].filter((u) => !locs.includes(u));
  assert(!extra.length && !missing.length && locs.length === new Set(locs).size, `extra ${extra.slice(0, 5)}, missing ${missing.slice(0, 5)}`);
  assert(/^<\?xml/.test(xml) && one(xml, /<lastmod>([^<]*)</g).every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), 'bad sitemap header or lastmod');
  const robots = readFileSync(path.join(site, 'robots.txt'), 'utf8');
  assert(robots.includes(`Sitemap: ${SITE}/sitemap.xml`) && !/Disallow:\s*\/\s*$/m.test(robots) && /User-agent: GPTBot/.test(robots) && /User-agent: ClaudeBot/.test(robots), robots);
  const llms = readFileSync(path.join(site, 'llms.txt'), 'utf8');
  assert(llms.startsWith('# World Maps\n') && built.every((p) => llms.includes(`${SITE}${pathOf(p)}/list`)), 'llms.txt misses a map');
  assert(readFileSync(path.join(site, '404.html'), 'utf8').includes('<meta name="robots" content="noindex">'), '404 page can be indexed');
});

await test('home page and maps: canonical, share tags and JSON-LD', async () => {
  for (const [file, u] of [['index.html', '/'], ...built.map((p) => [p.out, pathOf(p)])]) {
    const html = readFileSync(path.join(root, file), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    assert(head.includes(`<link rel="canonical" href="${SITE}${u}">`), `${file}: canonical`);
    assert(head.includes('<meta property="og:title"') && head.includes('<meta property="og:description"') && head.includes('<meta name="twitter:card"'), `${file}: share tags`);
    const ld = one(head, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
    assert(ld.length === 1, `${file}: ${ld.length} JSON-LD blocks`);
    const types = JSON.parse(ld[0])['@graph'].map((n) => n['@type']);
    assert(types.includes(file === 'index.html' ? 'WebSite' : 'Dataset'), `${file}: JSON-LD types ${types}`);
  }
  const home = readFileSync(path.join(root, 'index.html'), 'utf8');
  const missing = built.filter((p) => !home.includes(`href="${pathOf(p)}/list"`));
  assert(!missing.length, `home page does not link to the lists of ${missing.map((p) => p.key)}`);
});

/* ---------- In Chrome, served with the live site's addresses (as deploy/nginx.conf does) ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = null;
  if (/^\/[a-z0-9-]+(\/[a-z0-9-]+)*(\.(xml|txt|png))?$/.test(p) || p === '/') {
    const cands = p === '/' ? [path.join(root, 'index.html')] : [path.join(root, `${p.slice(1)}.html`), path.join(site, `${p.slice(1)}.html`), path.join(site, p.slice(1))];
    file = cands.find((f) => f.startsWith(root) && existsSync(f) && statSync(f).isFile() && (path.dirname(f) !== root || /\.html$/.test(f)));
  }
  if (!file) { res.writeHead(404, { 'Content-Type': TYPES['.html'] }); res.end(readFileSync(path.join(site, '404.html'))); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
const sample = [...new Set([
  ...built.map((p) => `${pathOf(p)}/list`), '/privacy',
  ...['/companies/type/technology', '/companies/country/japan', '/movies/country/india', '/people/country/united-states'].filter((u) => known.has(u))
])];
for (const [label, viewport] of [['desktop', { width: 1400, height: 900 }], ['phone', { width: 360, height: 760, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`console.${m.type()}: ${m.text()}`); });
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) problems.push(`request to ${r.url()}`); });
  await test(`${label}: ${sample.length} text pages load cleanly and fit the screen`, async () => {
    const bad = [];
    for (const u of sample) {
      problems.length = 0;
      const r = await page.goto(base + u, { waitUntil: 'load' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      if (r.status() !== 200) bad.push(`${u}: HTTP ${r.status()}`);
      if (over) bad.push(`${u}: wider than the screen`);
      if (problems.length) bad.push(`${u}: ${problems.join('; ')}`);
    }
    await page.goto(base + (known.has('/companies/type/technology') ? '/companies/type/technology' : sample[0]), { waitUntil: 'load' });
    await page.screenshot({ path: path.join(shots, `${label}-seo-list.png`) });
    assert(!bad.length, bad.join('\n      '));
  });
  await test(`${label}: an unknown address gets the 404 page`, async () => {
    const r = await page.goto(`${base}/no-such-page`, { waitUntil: 'load' });
    const h1 = await page.$eval('h1', (n) => n.textContent);
    assert(r.status() === 404 && h1 === 'Page not found', `${r.status()} ${h1}`);
  });
  await page.close();
}
await browser.close();
server.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
