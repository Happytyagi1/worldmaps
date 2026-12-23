// Tests for Google AdSense in the sponsor spot (scripts/ads.mjs, src/sponsor-spot.js), after `npm run build`:
// - the settings are checked; with them empty the pages keep the strict CSP and make no Google request
// - the built pages match src/sponsors.json (site tag, ads.txt, privacy page)
// - in Chrome (desktop and phone), with a test publisher and Google's ad script replaced by a stub
//   that is served locally: the ad shows in the spot under the page's CSP, labelled "Advertisement";
//   an unfilled ad or a script that fails to load gives the spot its usual text back; a booked
//   sponsor means no ad and no request to Google at all.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { adsConfig, pageCsp, adsMeta, adsTxt } from '../scripts/ads.mjs';
import { OUT_DIR } from '../scripts/seo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'tests', 'screenshots');
mkdirSync(shots, { recursive: true });
let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failures.push(name); console.log(`  ✗ ${name}\n      ${e.message}`); }
}
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

const sponsors = JSON.parse(readFileSync(path.join(root, 'src/sponsors.json'), 'utf8'));
const ads = adsConfig(sponsors);
const read = (f) => readFileSync(path.join(root, f), 'utf8');
const cspOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];

console.log(`Ads: AdSense ${ads.on ? 'on' : ads.client ? 'site tag only (no ad unit yet)' : 'off'}`);

await test('settings are checked', async () => {
  assert(!adsConfig({}).on && !adsConfig({ adsense: { client: '', slot: '' } }).client, 'empty settings should be off');
  assert(adsConfig({ adsense: { client: 'ca-pub-1234567890123456', slot: '1234567890' } }).on, 'valid settings should be on');
  assert(throws(() => adsConfig({ adsense: { client: 'pub-123' } })), 'a bad client id is accepted');
  assert(throws(() => adsConfig({ adsense: { client: 'ca-pub-1234567890123456', slot: '12ab' } })), 'a bad slot is accepted');
  assert(throws(() => adsConfig({ adsense: { slot: '1234567890' } })), 'a slot without a client is accepted');
  assert(throws(() => adsConfig({ adsense: { client: 'ca-pub-1"><script>' } })), 'markup in the client id is accepted');
  assert(adsTxt({ client: 'ca-pub-1234567890123456' }) === 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n', 'ads.txt line');
  assert(adsTxt({ client: '' }) === null && adsMeta({ client: '' }) === '', 'no site tag or ads.txt without a client');
});

await test('CSP: strict without ads; with ads, only what AdSense needs', async () => {
  const off = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", img: 'data:', ads: { on: false } });
  assert(off === "default-src 'none'; script-src 'sha256-a'; style-src 'sha256-b'; img-src data:; connect-src 'none'; font-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'", off);
  const on = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", img: 'data:', ads: { on: true } });
  assert(on.includes("script-src 'sha256-a' 'strict-dynamic' https:") && !/script-src[^;]*unsafe/.test(on), on);
  const home = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", ads: { on: false } });
  assert(home.includes("img-src 'none'"), home);
  const homeOn = pageCsp({ script: "'sha256-a'", style: "'sha256-b'", ads: { on: true } });
  assert(homeOn.includes('img-src https:;') && !homeOn.includes('none https'), homeOn);
  for (const c of [off, on, home, homeOn]) assert(!/(^|[ ;])(none|self)([ ;]|$)/.test(c), `unquoted keyword: ${c}`);
  assert(on.includes("object-src 'none'") && on.includes("base-uri 'none'") && on.includes("form-action 'none'") && on.includes('frame-src https:'), on);
});

await test('built pages match src/sponsors.json', async () => {
  const site = path.join(root, OUT_DIR);
  for (const f of ['index.html', 'companies.html', 'movies.html', 'people.html'].filter((x) => existsSync(path.join(root, x)))) {
    const html = read(f);
    const csp = cspOf(html);
    assert(html.includes('google-adsense-account') === Boolean(ads.client), `${f}: AdSense site tag ${ads.client ? 'missing' : 'present'}`);
    assert(csp.includes("'strict-dynamic'") === ads.on, `${f}: CSP ${csp}`);
    assert(!/(^|[ ;])(none|self)([ ;]|$)/.test(csp), `${f}: unquoted keyword in CSP: ${csp}`);
    // Without ads, the only outside addresses allowed are Cloudflare Web Analytics' two (tests/analytics.mjs).
    const other = csp.replace(/ https:\/\/(static\.)?cloudflareinsights\.com/g, '').replace(/connect-src;/, "connect-src 'none';");
    if (!ads.on) assert(!/https:/.test(other) && !/connect-src https:(;|\s|$)/.test(csp), `${f}: CSP opened without ads: ${csp}`);
    assert(!/<script[^>]+src=/.test(html), `${f}: loads a script from elsewhere`);
  }
  assert(existsSync(path.join(site, 'ads.txt')) === Boolean(ads.client), `ads.txt ${ads.client ? 'missing' : 'present'}`);
  const privacy = readFileSync(path.join(site, 'privacy.html'), 'utf8');
  assert(privacy.includes('<h1>Privacy</h1>') && privacy.includes(ads.client ? 'Google AdSense' : 'shows no third-party ads'), 'privacy page does not match the ad settings');
  assert(read('index.html').includes('href="/privacy"'), 'home page does not link to the privacy page');
});

/* ---------- In Chrome, with a test publisher ---------- */
// Each page as built, with a test ad unit in its sponsors block and the CSP the build makes for it.
const TEST = { client: 'ca-pub-0000000000000000', slot: '1234567890' };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function withTestAds(file, { booked = false } = {}) {
  let html = read(file);
  const csp = cspOf(html);
  const script = csp.match(/script-src ('sha256-[^']+')/)[1];
  const style = csp.match(/style-src ('sha256-[^']+')/)[1];
  const img = csp.match(/img-src ([^;]+)/)[1].replace(/ ?https:/, '').trim();
  html = html.replace(cspOf(html), pageCsp({ script, style, img, ads: { on: true } }));
  html = html.replace(/(<script type="application\/json" id="sponsors">)([\s\S]*?)(<\/script>)/, (m, a, json, c) => {
    const s = JSON.parse(json);
    s.adsense = TEST;
    s.schedule = booked ? [{ date: today(), name: 'Test Sponsor', tagline: 'A booked sponsor', website: 'https://example.com/' }] : [];
    return a + JSON.stringify(s).replace(/</g, '\\u003c') + c;
  });
  return html;
}
const pages = { '/': 'index.html', '/companies': 'companies.html' };
let booked = false;
const server = createServer((req, res) => {
  const f = pages[new URL(req.url, 'http://x').pathname];
  if (!f) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(withTestAds(f, { booked }));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// Stand-ins for Google: adsbygoogle.js fills (or leaves unfilled) every ad slot; the ad is an iframe.
const STUB = (status) => `(function () {
  function run() {
    document.querySelectorAll('ins.adsbygoogle:not([data-adsbygoogle-status])').forEach(function (ins) {
      ins.setAttribute('data-adsbygoogle-status', 'done');
      if (${JSON.stringify(status)} === 'filled') {
        var f = document.createElement('iframe');
        f.src = 'https://googleads.g.doubleclick.net/pagead/ads?client=' + ins.getAttribute('data-ad-client');
        f.style.width = '100%'; f.style.height = '100%'; f.style.border = '0';
        ins.appendChild(f);
      }
      ins.setAttribute('data-ad-status', ${JSON.stringify(status)});
    });
  }
  var q = window.adsbygoogle || [];
  window.adsbygoogle = { push: run, loaded: true };
  if (q.length) run();
})();`;
let mode = 'filled';
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

const spot = (page) => page.evaluate(() => {
  const box = document.querySelector('#sponsor');
  const ins = box.querySelector('ins.sp-ad');
  const r = ins?.getBoundingClientRect();
  const tag = box.querySelector('.sp-tag');
  const btn = box.querySelector('.sp-btn');
  const b = box.getBoundingClientRect();
  return {
    label: box.querySelector('.sp-label').textContent.trim(), aria: box.getAttribute('aria-label'),
    ad: ins ? { w: Math.round(r.width), h: Math.round(r.height), status: ins.dataset.adStatus, frame: Boolean(ins.querySelector('iframe')), fw: Math.round(ins.querySelector('iframe')?.getBoundingClientRect().width || 0), fh: Math.round(ins.querySelector('iframe')?.getBoundingClientRect().height || 0) } : null, box: Math.round(box.getBoundingClientRect().height),
    tagShown: Boolean(tag && tag.offsetParent !== null && getComputedStyle(tag).display !== 'none'),
    button: btn?.textContent, name: box.querySelector('.sp-name')?.textContent,
    inside: b.left >= 0 && b.right <= innerWidth + 1, over: document.documentElement.scrollWidth > innerWidth + 1
  };
});

for (const [label, viewport] of [['desktop', { width: 1400, height: 900 }], ['phone', { width: 360, height: 760, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]]) {
  for (const [route, file] of Object.entries(pages)) {
    const name = `${label} ${file}`;
    const page = await browser.newPage();
    await page.setViewport(viewport);
    const problems = [];
    const google = [];
    let loadedAt = 0;
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console.error: ${m.text()}`); });
    await page.setRequestInterception(true);
    page.on('request', (r) => {
      const u = r.url();
      if (u.startsWith(base) || u.startsWith('data:')) return r.continue();
      google.push({ u, t: Date.now() });
      if (u.startsWith('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=')) {
        if (mode === 'broken') return r.respond({ status: 404, body: '', headers: { 'Access-Control-Allow-Origin': '*' } });
        return r.respond({ status: 200, contentType: 'text/javascript', body: STUB(mode), headers: { 'Access-Control-Allow-Origin': '*' } });
      }
      if (u.startsWith('https://googleads.g.doubleclick.net/')) return r.respond({ status: 200, contentType: 'text/html', body: '<body style="margin:0;background:#1e3a5f;color:#fff;font:14px sans-serif;display:grid;place-items:center;height:100vh">Test ad</body>' });
      problems.push(`unexpected request to ${u}`);
      return r.abort();
    });
    const open = async () => {
      problems.length = 0; google.length = 0;
      await page.goto(base + route, { waitUntil: 'load' });
      loadedAt = Date.now();
      // The ad starts when the browser is idle (at most 3 s after load; longer on a slow machine):
      // wait until it has filled, gone, or (with a booked sponsor) the spot shows the sponsor.
      await page.waitForFunction(() => {
        const box = document.querySelector('#sponsor');
        const ins = box?.querySelector('ins.sp-ad');
        return box && !box.hidden && (box.classList.contains('active') || !ins || ins.dataset.adStatus === 'filled');
      }, { timeout: 15000, polling: 100 });
      if (booked) await page.evaluate(() => new Promise((r) => setTimeout(r, 3500))); // past the idle timeout: still no request
      await page.evaluate(() => new Promise((r) => setTimeout(r, 200)));
    };

    await test(`${name}: the ad shows in the spot, labelled, under the page's CSP`, async () => {
      booked = false; mode = 'filled';
      await open();
      const s = await spot(page);
      const want = label === 'phone' ? 50 : 100;
      assert(s.ad && s.ad.status === 'filled' && s.ad.frame, `no ad: ${JSON.stringify(s)}`);
      assert(s.ad.h === want && s.ad.w >= 280 && s.ad.w <= 340 && s.ad.fw === s.ad.w && s.ad.fh === s.ad.h, `ad is ${s.ad.w}×${s.ad.h} (frame ${s.ad.fw}×${s.ad.fh}), want about 300×${want}`);
      assert(s.label === 'Advertisement' && s.aria === 'Advertisement' && !s.tagShown && s.button === 'Advertise here', JSON.stringify(s));
      assert(s.inside && !s.over, `spot does not fit the screen: ${JSON.stringify(s)}`);
      assert(google.length && google[0].t >= loadedAt - 50, 'the ad script loaded before the page finished loading');
      assert(!problems.length, problems.join('; '));
      await page.screenshot({ path: path.join(shots, `${label}-ad-${path.basename(file, '.html')}.png`) });
    });

    await test(`${name}: no ad to show gives the spot its usual text back`, async () => {
      booked = false; mode = 'unfilled';
      await open();
      const s = await spot(page);
      assert(!s.ad && /^Sponsor of the day/.test(s.label) && s.aria !== 'Advertisement' && s.button === 'Contact us', JSON.stringify(s));
      assert(s.tagShown || label === 'phone', `usual text hidden: ${JSON.stringify(s)}`);
      assert(!problems.length, problems.join('; '));
    });

    await test(`${name}: a blocked ad script gives the spot its usual text back`, async () => {
      booked = false; mode = 'broken';
      await open();
      const s = await spot(page);
      assert(!s.ad && /^Sponsor of the day/.test(s.label) && s.button === 'Contact us', JSON.stringify(s));
      assert(!problems.length, problems.join('; '));
    });

    await test(`${name}: a booked sponsor shows instead, with no request to Google`, async () => {
      booked = true; mode = 'filled';
      await open();
      const s = await spot(page);
      assert(!s.ad && s.name === 'Test Sponsor' && /^Sponsor of the day/.test(s.label), JSON.stringify(s));
      assert(!google.length, `requests: ${google.map((g) => g.u).join(', ')}`);
      assert(!problems.length, problems.join('; '));
    });
    await page.close();
  }
}
await browser.close();
server.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
