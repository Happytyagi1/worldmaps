// End-to-end tests of the optional live layers and other bodies, in headless Chrome (puppeteer-core):
// - day and night (KIND.daylight) on live-earth.html: the subsolar point for fixed times (set with
//   #t=…, for tests only) against independently computed values, the terminator line where it
//   should be, and the night side really darker on the WebGL globe;
// - the International Space Station (KIND.satellites): marker, ground track, movement, its card,
//   and its position against satellite.js run here in Node from the same TLE;
// - a Moon page (page.body, drafts/moon.html): its own texture and no borders or country names;
// - the other maps do not get any of it;
// on a desktop and on a phone (390 x 844).
// Usage: node tests/e2e-live.mjs   (after npm run build)
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';
import { twoline2satrec, propagate, gstime, eciToGeodetic } from '../src/sgp4.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'tests', 'screenshots', 'live');
mkdirSync(shots, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }
// A body page is published at the top level once it has data (data/moon.json), else built as a draft.
const bodyFile = (k) => (existsSync(path.join(root, `data/${k}.json`)) ? `${k}.html` : `drafts/${k}.html`);
const MOON = bodyFile('moon'), MARS = bodyFile('mars');
// The point (on a 5° grid, away from the poles) farthest from every site in a body's data, if any.
function emptySpot(file) {
  const data = path.join(root, `data/${path.basename(file, '.html')}.json`);
  const sites = existsSync(data) ? JSON.parse(readFileSync(data, 'utf8')).items : [];
  if (!sites.length) return [20, 10];
  const r = Math.PI / 180, dist = (a, b, c, d) => Math.acos(Math.min(1, Math.sin(a * r) * Math.sin(c * r) + Math.cos(a * r) * Math.cos(c * r) * Math.cos((b - d) * r)));
  let best = [0, 0], far = -1;
  for (let lat = -60; lat <= 60; lat += 5) for (let lon = -180; lon < 180; lon += 5) {
    const m = Math.min(...sites.map((x) => dist(lat, lon, x.lat, x.lon)));
    if (m > far) { far = m; best = [lat, lon]; }
  }
  return best;
}
for (const f of ['live-earth.html', MOON, MARS]) {
  if (!existsSync(path.join(root, f))) { console.error(`${f} is missing: run npm run build`); process.exit(1); }
}

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (err) { failures.push(name); console.log(`  ✗ ${name}\n      ${err.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEG = Math.PI / 180;
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// The subsolar point by another method than src/sun.js: right ascension against Greenwich mean
// sidereal time (Meeus, Astronomical Algorithms, ch. 12 and 25), so the two are independent.
function sunByGmst(date) {
  const jd = +date / 86400000 + 2440587.5, T = (jd - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const omega = (125.04 - 1934.136 * T) * DEG;
  const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * DEG;
  const eps = (23.439291 - 0.0130042 * T + 0.00256 * Math.cos(omega)) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / DEG;
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda)) / DEG;
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * T * T;
  return { lat: decl, lon: ((((ra - gmst) % 360) + 540) % 360) - 180 };
}

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
async function openPage(file, viewport, hash = '') {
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
  await page.goto(pathToFileURL(path.join(root, file)).href + hash, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.classList.contains('ready'), { timeout: 30000 });
  await page.waitForFunction(() => window.__companiesMap.globe.earth.textured, { timeout: 15000 }).catch(() => {});
  return { page, problems };
}
const app = (page, fn, ...args) => page.evaluate(fn, ...args);
// Stop the spin, face [lon, lat] at zoom k and draw one frame now.
const face = (page, lon, lat, k = 1) => app(page, (lon, lat, k) => {
  const g = window.__companiesMap.globe;
  g.G.auto = false; g.G.rot = [-lon, -lat, 0]; g.G.k = k; g.renderNow();
}, lon, lat, k);
// Screen position of [lon, lat] (CSS px), or null on the far side.
const screenOf = (page, lon, lat) => app(page, (lon, lat) => window.__companiesMap.globe.project({ dlon: lon, dlat: lat }), lon, lat);
// Pixels of the 2D overlay canvas (borders, labels, terminator, satellites) in a box around (x, y).
const overlayPixels = (page, x, y, r) => app(page, (x, y, r) => {
  const c = document.getElementById('overlay'), dpr = c.width / c.getBoundingClientRect().width;
  const d = c.getContext('2d').getImageData(Math.round((x - r) * dpr), Math.round((y - r) * dpr), Math.round(2 * r * dpr), Math.round(2 * r * dpr)).data;
  const px = [];
  for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2], d[i + 3]]);
  return px;
}, x, y, r);
// Mean brightness of a screenshot around (x, y) (CSS px): what the viewer sees, WebGL included.
async function brightness(page, x, y, r = 6) {
  const buf = await page.screenshot({ clip: { x: x - r, y: y - r, width: 2 * r, height: 2 * r } });
  const { data } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let s = 0;
  for (let i = 0; i < data.length; i += 3) s += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  return s / (data.length / 3);
}
const yellow = ([r, g, b, a]) => a > 60 && r > 150 && g > 120 && b < 140 && r > b + 60;

console.log('Day and night (live-earth.html)');
await test('the subsolar point for fixed times matches the known Sun position (to 0.5°)', async () => {
  // Known values: June solstice 2026 (21 June 08:24 UTC): declination +23.44°, equation of time
  // about -1.8 min, so at 12:00 UTC the Sun is overhead near 0.4° E.
  const cases = ['2026-06-21T12:00Z', '2026-03-20T12:00Z', '2026-12-21T00:00Z', '2026-11-03T06:30Z', '2030-08-01T18:45Z'];
  const { page, problems } = await openPage('live-earth.html', DESKTOP, `#t=${cases[0]}`);
  const s0 = await app(page, () => window.__companiesMap.live.sun());
  assert(Math.abs(s0.lat - 23.44) < 0.3, `declination on 21 June 2026: ${s0.lat}`);
  assert(angDiff(s0.lon, 0.45) < 0.5, `subsolar longitude at 12:00 UTC on 21 June 2026: ${s0.lon}`);
  assert(Math.abs(s0.eot + 1.8) < 0.5, `equation of time on 21 June 2026: ${s0.eot} min`);
  for (const t of cases) {
    await page.evaluate((t) => { location.hash = `t=${t}`; }, t);
    await sleep(150);
    const s = await app(page, () => window.__companiesMap.live.sun());
    const ref = sunByGmst(new Date(t));
    assert(Math.abs(s.lat - ref.lat) < 0.5 && angDiff(s.lon, ref.lon) < 0.5, `${t}: page ${s.lat.toFixed(2)}, ${s.lon.toFixed(2)}; reference ${ref.lat.toFixed(2)}, ${ref.lon.toFixed(2)}`);
  }
  const clock = await app(page, () => +window.__companiesMap.live.now());
  assert(Math.abs(clock - Date.parse(cases.at(-1))) < 60e3, `the clock runs from the time in the link: ${new Date(clock).toISOString()}`);
  assert(!problems.length, problems.join('; '));
  await page.close();
});

await test('the terminator line runs 90° from the subsolar point', async () => {
  const { page, problems } = await openPage('live-earth.html', DESKTOP, '#t=2026-06-21T12:00Z');
  const s = await app(page, () => window.__companiesMap.live.sun());
  // Face the equator 90° east of the subsolar point: the terminator crosses the middle of the globe.
  const lon = s.lon + 90;
  await face(page, lon, 0, 1.4);
  // On the terminator at latitude la, the angle from the subsolar point is 90°:
  // sin(la) sin(decl) + cos(la) cos(decl) cos(dLon) = 0.
  const onLine = (la) => s.lon + Math.acos(-Math.tan(s.lat * DEG) * Math.tan(la * DEG)) / DEG;
  const points = [[onLine(0), 0, true], [onLine(20), 20, true], [onLine(-20), -20, true], [onLine(0) - 25, 0, false], [onLine(0) + 25, 0, false]];
  for (const [lo, la, want] of points) {
    const p = await screenOf(page, lo, la);
    assert(p, `point ${lo}, ${la} is not on screen`);
    const hit = (await overlayPixels(page, p.x, p.y, 3)).some(yellow);
    assert(hit === want, `${want ? 'no' : 'a'} terminator line at ${lo.toFixed(1)}°, ${la}° (${p.x.toFixed(0)}, ${p.y.toFixed(0)})`);
  }
  await page.screenshot({ path: path.join(shots, 'terminator-desktop.png') });
  assert(!problems.length, problems.join('; '));
  await page.close();
});

await test('the night side is darker on the WebGL globe (same place, 12 hours apart)', async () => {
  const { page, problems } = await openPage('live-earth.html', DESKTOP, '#t=2026-06-21T12:00Z');
  assert(await app(page, () => window.__companiesMap.globe.earth.ok), 'no WebGL');
  // The Sahara: in daylight at 12:00 UTC, at night at 00:00 UTC.
  await face(page, 10, 22, 2);
  await sleep(100);
  const p = await screenOf(page, 10, 22);
  const day = await brightness(page, p.x + 40, p.y + 40, 12);
  await page.evaluate(() => { location.hash = 't=2026-06-22T00:00Z'; });
  await sleep(200);
  await face(page, 10, 22, 2);
  await sleep(100);
  const night = await brightness(page, p.x + 40, p.y + 40, 12);
  await page.screenshot({ path: path.join(shots, 'night-desktop.png') });
  assert(day > night * 1.8, `day ${day.toFixed(1)} vs night ${night.toFixed(1)}`);
  assert(!problems.length, problems.join('; '));
  await page.close();
});

await test('zoomed in (vector map) the night side is shaded too', async () => {
  const { page, problems } = await openPage('live-earth.html', DESKTOP, '#t=2026-06-22T00:00Z');
  // Zoomed in, the photo fades into the 2D vector map (canvas #land): it gets the night fill.
  const land = async () => app(page, () => {
    const c = document.getElementById('land');
    const d = c.getContext('2d').getImageData(c.width / 2 + 60, c.height / 2 + 60, 1, 1).data;
    return d[0] + d[1] + d[2];
  });
  await face(page, 10, 22, 40);
  const night = await land();
  await page.evaluate(() => { location.hash = 't=2026-06-21T12:00Z'; });
  await sleep(200);
  await face(page, 10, 22, 40);
  const day = await land();
  assert(day > night, `vector map: day ${day} vs night ${night}`);
  assert(!problems.length, problems.join('; '));
  await page.close();
});

console.log('International Space Station');
const tle = JSON.parse(readFileSync(path.join(root, 'data/tle.json'), 'utf8'));
await test('data/tle.json holds the ISS TLE, embedded in the page', async () => {
  const iss = tle.satellites.find((s) => s.catnr === 25544);
  assert(iss && /^1 25544U/.test(iss.tle1) && /^2 25544 /.test(iss.tle2), 'no ISS TLE');
  const html = readFileSync(path.join(root, 'live-earth.html'), 'utf8');
  assert(html.includes(iss.tle1) && html.includes(iss.tle2), 'the TLE is not in live-earth.html');
});

for (const [label, viewport] of [['desktop', DESKTOP], ['phone 390x844', PHONE]]) {
  await test(`${label}: the ISS marker exists, moves every second and matches SGP4 run in Node`, async () => {
    const { page, problems } = await openPage('live-earth.html', viewport);
    const a = (await app(page, () => window.__companiesMap.live.satellites()))[0];
    assert(a && a.name === 'International Space Station', `satellites: ${JSON.stringify(a)}`);
    assert(Number.isFinite(a.lat) && Math.abs(a.lat) <= 52 && a.alt > 300 && a.alt < 500 && a.speed > 26000 && a.speed < 29000, `implausible: ${JSON.stringify(a)}`);
    assert(a.track > 300, `ground track has ${a.track} points`);
    // The same instant in Node, straight from satellite.js.
    const rec = twoline2satrec(tle.satellites[0].tle1, tle.satellites[0].tle2);
    const d = new Date(a.t), pv = propagate(rec, d), g = eciToGeodetic(pv.position, gstime(d));
    assert(Math.abs(g.latitude / DEG - a.lat) < 0.05 && angDiff(g.longitude / DEG, a.lon) < 0.05, `page ${a.lat}, ${a.lon} vs Node ${g.latitude / DEG}, ${g.longitude / DEG}`);
    await sleep(2300);
    const b = (await app(page, () => window.__companiesMap.live.satellites()))[0];
    assert(b.t - a.t >= 1000 && (angDiff(a.lon, b.lon) > 0.03 || Math.abs(a.lat - b.lat) > 0.03), `did not move: ${a.lat},${a.lon} → ${b.lat},${b.lon}`);
    // Face it: the marker is drawn where the page says it is.
    await face(page, b.lon, b.lat, 1.2);
    const s = (await app(page, () => window.__companiesMap.live.satellites()))[0];
    const p = await screenOf(page, s.lon, s.lat);
    assert(p, 'ISS marker is not on screen');
    const px = await overlayPixels(page, p.x, p.y, 4);
    assert(px.filter(([r, g, b, al]) => al > 200 && r > 180 && g > 200 && b > 220).length >= 4, `no marker drawn at ${p.x}, ${p.y}`);
    // Click (or tap) it: its card.
    if (viewport.hasTouch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
    await page.waitForFunction(() => !document.getElementById('card').hidden, { timeout: 3000 });
    const text = await page.$eval('#card-body', (n) => n.textContent);
    for (const w of ['International Space Station', 'Latitude', 'Longitude', 'Altitude', 'Speed', 'TLE age', 'Accuracy drops as the TLE ages']) assert(text.includes(w), `card lacks "${w}": ${text}`);
    const lat1 = await page.$eval('#sat-facts dd', (n) => n.textContent);
    await sleep(2200);
    const lat2 = await page.$eval('#sat-facts dd', (n) => n.textContent);
    assert(lat1 !== lat2 || Math.abs(s.lat) > 50, `card does not update: ${lat1}`);
    // The card fits the screen and nothing scrolls sideways.
    const fit = await app(page, () => {
      const r = document.getElementById('card').getBoundingClientRect();
      return { r: [r.left, r.top, r.right, r.bottom], w: innerWidth, h: innerHeight, sw: document.documentElement.scrollWidth };
    });
    assert(fit.r[0] >= 0 && fit.r[2] <= fit.w + 0.5 && fit.r[3] <= fit.h + 0.5 && fit.sw <= fit.w, `card or page does not fit: ${JSON.stringify(fit)}`);
    await page.screenshot({ path: path.join(shots, `iss-${label.split(' ')[0]}.png`) });
    await page.click('#card-close');
    assert(await page.$eval('#card', (n) => n.hidden), 'card does not close');
    const csp = await app(page, () => window.__csp);
    assert(!csp.length && !problems.length, [...csp, ...problems].join('; '));
    await page.close();
  });
}

await test('performance: night shading, terminator and ISS track keep frames fast (same budget as tests/e2e.mjs)', async () => {
  const { page, problems } = await openPage('live-earth.html', DESKTOP, '#t=2026-06-22T00:00Z');
  const res = await app(page, () => {
    const g = window.__companiesMap.globe;
    g.G.auto = false;
    const out = {};
    for (const k of [1, 10, 60]) {
      g.G.k = k; g.G.rot = [-10, -22, 0]; g.renderNow();
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) { g.G.rot[0] += 0.02 / Math.sqrt(k); g.renderNow(); }
      out[k] = (performance.now() - t0) / 20;
    }
    return out;
  });
  console.log(`      (ms per frame: ${Object.entries(res).map(([k, v]) => `k=${k}: ${v.toFixed(1)}`).join(', ')})`);
  for (const [k, v] of Object.entries(res)) assert(v < 33, `k=${k}: ${v.toFixed(1)} ms per frame`);
  assert(!problems.length, problems.join('; '));
  await page.close();
});

console.log('Other bodies');
for (const [label, viewport] of [['desktop', DESKTOP], ['phone 390x844', PHONE]]) {
  await test(`${label}: the Moon page has the Moon texture and no borders, coastlines or country names`, async () => {
    const html = readFileSync(path.join(root, MOON), 'utf8');
    const block = (id) => html.match(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`))[1];
    assert(block('world-shapes').trim() === '{}', 'the Moon page carries Earth shapes');
    const moonTex = `data:image/webp;base64,${readFileSync(path.join(root, 'assets/moon.webp')).toString('base64')}`;
    assert(JSON.parse(block('earth-texture')) === moonTex, 'the Moon page does not use assets/moon.webp');
    const { page, problems } = await openPage(MOON, viewport);
    const live = await app(page, () => ({ body: window.__companiesMap.live.body, daylight: window.__companiesMap.live.daylight, sats: window.__companiesMap.live.satellites().length }));
    assert(live.body === 'moon' && !live.daylight && !live.sats, JSON.stringify(live));
    assert(await app(page, () => window.__companiesMap.globe.earth.textured), 'Moon texture did not load');
    // Zoomed out and zoomed in (where the Earth maps draw detailed borders and coasts), the 2D
    // overlay stays empty: nothing but the photo.
    // Facing the patch of the Moon farthest from any landing site or named feature, so only the
    // site bubbles could be drawn there, and none are near.
    const [qLat, qLon] = emptySpot(MOON);
    for (const k of [1, 2, 8]) {
      await face(page, qLat, qLon, k);
      const drawn = await app(page, () => {
        const c = document.getElementById('overlay');
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
        return n;
      });
      assert(drawn === 0, `zoom ${k}: ${drawn} pixels drawn over the Moon`);
      assert((await app(page, () => window.__companiesMap.globe.labels().length)) === 0, 'labels drawn');
    }
    // The photo still shows when zoomed in (there is no vector map under it on other bodies).
    const p = await screenOf(page, qLat, qLon);
    assert(await brightness(page, p.x, p.y, 10) > 15, 'the Moon photo fades out when zoomed in');
    await page.screenshot({ path: path.join(shots, `moon-${label.split(' ')[0]}.png`) });
    assert(!problems.length, problems.join('; '));
    await page.close();
  });
}
await test('the Mars page uses assets/mars.webp and no Earth shapes', async () => {
  const html = readFileSync(path.join(root, MARS), 'utf8');
  assert(html.includes(readFileSync(path.join(root, 'assets/mars.webp')).toString('base64').slice(0, 2000)), 'no Mars texture');
  assert(/id="world-shapes">\{\}<\/script>/.test(html), 'Earth shapes on the Mars page');
  const { page, problems } = await openPage(MARS, PHONE);
  assert(await app(page, () => window.__companiesMap.live.body === 'mars' && window.__companiesMap.globe.earth.textured), 'Mars page did not start');
  assert(!problems.length, problems.join('; '));
  await page.close();
});

console.log('The other maps are unchanged');
await test('companies, movies and people: no night shading, satellites or SGP4 code', async () => {
  for (const file of ['companies.html', 'movies.html', 'people.html']) {
    const html = readFileSync(path.join(root, file), 'utf8');
    assert(!html.includes('xlcof') && !html.includes('1 25544U'), `${file} carries the SGP4 code or a TLE`);
  }
  const { page, problems } = await openPage('people.html', DESKTOP, '#t=2026-06-22T00:00Z');
  const live = await app(page, () => ({ body: window.__companiesMap.live.body, daylight: window.__companiesMap.live.daylight, sun: window.__companiesMap.live.sun(), sats: window.__companiesMap.live.satellites().length, offset: +window.__companiesMap.live.now() - Date.now() }));
  assert(live.body === 'earth' && !live.daylight && !live.sun && !live.sats && Math.abs(live.offset) < 5000, JSON.stringify(live));
  assert(!problems.length, problems.join('; '));
  await page.close();
});

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
