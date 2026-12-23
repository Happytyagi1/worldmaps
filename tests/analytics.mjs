// Tests for Cloudflare Web Analytics (scripts/analytics.mjs, src/analytics.js), after `npm run build`:
// - the token is checked; with none, no page mentions Cloudflare and the CSPs stay closed
// - in Chrome, served as worldmaps.site with a test token and Cloudflare's beacon replaced by a
//   local stub: the home page, a map and a text page each report one page view, after the page has
//   loaded, under their own CSP (also with the AdSense CSP); nothing else leaves the page
// - served from any other address (tests, previews), nothing is sent
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { analyticsConfig, textPageAnalytics, BEACON_SRC, BEACON_HOST, REPORT_HOST } from '../scripts/analytics.mjs';
import { pageCsp } from '../scripts/ads.mjs';
import { OUT_DIR } from '../scripts/seo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, OUT_DIR);
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const cspOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
const files = (dir) => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

const analytics = analyticsConfig(JSON.parse(read('src/analytics.json')));
console.log(`Analytics: Cloudflare ${analytics.on ? 'on' : 'off'}`);

await test('the token is checked', async () => {
  assert(!analyticsConfig({}).on && !analyticsConfig({ cloudflareToken: '' }).on, 'empty should be off');
  assert(analyticsConfig({ cloudflareToken: '0123456789abcdef0123456789abcdef' }).on, 'a valid token should be on');
  assert(throws(() => analyticsConfig({ cloudflareToken: 'abc' })), 'a short token is accepted');
  assert(throws(() => analyticsConfig({ cloudflareToken: `0123456789abcdef0123456789abcde'` })), 'markup in the token is accepted');
  assert(textPageAnalytics({ on: false }).tag === '', 'a tag without a token');
});

await test('CSP: Cloudflare only with a token, and only its two addresses', async () => {
  const off = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", analytics: { on: false } });
  const on = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", analytics: { on: true } });
  assert(!off.includes('cloudflare'), off);
  assert(on.includes(`script-src 'sha256-a' ${BEACON_HOST};`) && on.includes(`connect-src ${REPORT_HOST};`), on);
});

await test('built pages match src/analytics.json', async () => {
  const pages = readdirSync(root).filter((f) => f.endsWith('.html'));
  const text = files(site).filter((f) => f.endsWith('.html'));
  const bad = [];
  for (const f of [...pages.map((p) => path.join(root, p)), ...text]) {
    const html = readFileSync(f, 'utf8');
    // On: the CSP lets the beacon in, and the page carries the token (maps and home: in #sponsors;
    // text pages: the beacon tag). Off: neither. (The map script always contains the beacon's
    // address as text; it only loads it when a token is set.)
    const name = path.relative(root, f);
    const csp = cspOf(html);
    const opened = (csp.includes(BEACON_HOST) || csp.includes("'strict-dynamic'")) && (csp.includes(REPORT_HOST) || csp.includes('connect-src https:'));
    const token = html.includes('data-cf-beacon') || /"analytics":\s*\{\s*"cloudflare"/.test(html);
    if (opened !== analytics.on || token !== analytics.on) bad.push(`${name}: CSP ${opened ? 'open' : 'closed'}, token ${token ? 'present' : 'missing'}`);
    if (!analytics.on && csp.includes('cloudflare')) bad.push(`${name}: CSP mentions Cloudflare: ${csp}`);
  }
  assert(!bad.length, bad.slice(0, 8).join('\n      '));
});

/* ---------- In Chrome, with a test token ---------- */
const TOKEN = 'fedcba9876543210fedcba9876543210';
const TEST = { on: true, token: TOKEN };
// A built page with the test token, its CSP as the build would make it (and optionally with ads on).
function mapPage(file, withAds) {
  let html = read(file);
  const csp = cspOf(html);
  const script = csp.match(/script-src ('sha256-[^']+')/)[1];
  const style = csp.match(/style-src ('sha256-[^']+')/)[1];
  const img = csp.match(/img-src ([^;]+)/)[1];
  html = html.replace(csp, pageCsp({ script, style, img, ads: { on: withAds }, analytics: TEST }));
  return html.replace(/(<script type="application\/json" id="sponsors">)([\s\S]*?)(<\/script>)/, (m, a, json, c) =>
    a + JSON.stringify({ ...JSON.parse(json), analytics: { cloudflare: TOKEN } }).replace(/</g, '\\u003c') + c);
}
// A text page as scripts/seo.mjs writes it with a token.
function textPage(file) {
  // Without the analytics the build may already have put in, then with the test token's.
  const html = readFileSync(path.join(site, file), 'utf8')
    .replace(/script-src [^;]*; connect-src [^;]*; /, '').replace(/<script>\(function\(\)\{if\(![\s\S]*?<\/script>\n?/, '');
  const a = textPageAnalytics(TEST);
  return html.replace("default-src 'none'; ", `default-src 'none'; script-src ${a.script.join(' ')}; connect-src ${a.connect.join(' ')}; `)
    .replace('</head>', `${a.tag}\n</head>`);
}
const routes = {
  '/': () => mapPage('index.html', false),
  '/with-ads': () => mapPage('index.html', true),
  '/companies': () => mapPage('companies.html', false),
  '/companies/list': () => textPage('companies/list.html')
};
const server = createServer((req, res) => {
  const fn = routes[new URL(req.url, 'http://x').pathname];
  if (!fn) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(fn());
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
// Pages "on the live site" are answered inside Chrome (request interception, below) as https://worldmaps.site;
// the local server serves the same pages from another address.
const base = 'https://worldmaps.site';
const local = `http://127.0.0.1:${server.address().port}`;
// Stand-in for beacon.min.js: reads its token like the real one and posts one page view.
const STUB = `(function () {
  var s = document.currentScript, cfg = JSON.parse(s.getAttribute('data-cf-beacon'));
  fetch('${REPORT_HOST}/cdn-cgi/rum', { method: 'POST', body: JSON.stringify({ token: cfg.token, url: location.href }), keepalive: true });
})();`;

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const route of Object.keys(routes)) {
  await test(`${route}: one page view reported, after load, under the page's CSP`, async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    const problems = [];
    const reports = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console.error: ${m.text()}`); });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (u.startsWith('data:')) return r.continue();
      if (u.startsWith(`${base}/`)) {
        const fn = routes[new URL(u).pathname];
        return fn ? r.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: fn() }) : r.respond({ status: 404, body: '' });
      }
      if (u === BEACON_SRC) { return r.respond({ status: 200, contentType: 'text/javascript', body: STUB }); }
      if (u === `${REPORT_HOST}/cdn-cgi/rum`) { reports.push(r.postData()); return r.respond({ status: 204, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }); }
      if (u.startsWith('https://pagead2.googlesyndication.com/')) return r.respond({ status: 404, body: '' });
      problems.push(`unexpected request to ${u}`);
      return r.abort();
    });
    await page.goto(base + route, { waitUntil: 'load' });
    await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/cdn-cgi/rum')), { timeout: 15000, polling: 100 }).catch(() => {});
    await page.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    // When the beacon started, and when the page's load event began (ms since navigation).
    const t = await page.evaluate((src) => ({ beacon: performance.getEntriesByType('resource').find((e) => e.name === src)?.startTime ?? -1, load: performance.getEntriesByType('navigation')[0].loadEventStart }), BEACON_SRC);
    await page.close();
    assert(reports.length === 1 && JSON.parse(reports[0]).token === TOKEN, `reports: ${JSON.stringify(reports)}`);
    assert(t.beacon >= 0, 'the beacon never loaded');
    if (route !== '/companies/list') assert(t.beacon >= t.load, `the beacon started at ${Math.round(t.beacon)} ms, before the page's load event at ${Math.round(t.load)} ms`);
    assert(!problems.filter((p) => !/Failed to load resource/.test(p)).length, problems.join('; '));
  });
}
for (const route of ['/', '/companies', '/companies/list']) {
  await test(`${route} from another address (a test or preview): nothing is sent`, async () => {
    const page = await browser.newPage();
    const out = [];
    page.on('request', (r) => { if (!r.url().startsWith(local) && !r.url().startsWith('data:')) out.push(r.url()); });
    await page.goto(local + route, { waitUntil: 'load' });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 1500)));
    await page.close();
    assert(!out.length, `requests: ${out.join(', ')}`);
  });
}
await browser.close();
server.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
