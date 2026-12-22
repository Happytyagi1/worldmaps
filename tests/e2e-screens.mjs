// Layout on every kind of screen: small and large phones (portrait and landscape), tablets,
// laptops and big monitors. For each map page and size it checks that nothing scrolls sideways,
// the controls are on screen and do not cover each other, an open card fits, and touch targets
// are big enough on touch screens. Screenshots go to tests/screenshots/screens/.
// Usage: node tests/e2e-screens.mjs   (WIDE_FONT=1 to check with a wide font, as on some phones)
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { PAGES } from '../scripts/pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'tests', 'screenshots', 'screens');
mkdirSync(shots, { recursive: true });
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }

const touch = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const SCREENS = [
  ['small phone', { width: 320, height: 568, ...touch }],
  ['phone', { width: 360, height: 740, ...touch }],
  ['large phone', { width: 430, height: 932, ...touch }],
  ['phone landscape', { width: 740, height: 360, ...touch }],
  ['large phone landscape', { width: 932, height: 430, ...touch }],
  ['tablet portrait', { width: 768, height: 1024, ...touch }],
  ['tablet landscape', { width: 1024, height: 768, ...touch }],
  ['large tablet', { width: 1024, height: 1366, ...touch }],
  ['small laptop', { width: 1280, height: 720 }],
  ['laptop', { width: 1440, height: 900 }],
  ['full HD', { width: 1920, height: 1080 }],
  ['big monitor', { width: 2560, height: 1440 }]
];
// Controls that must be on screen and never overlap each other (#filters is the type list's
// panel, which scrolls when the list is longer than the screen).
const PARTS = ['.maps', 'h1', '#search-form', '#filters', '#sponsor', '#zoombar', '.support', '.credits', '.hint'];
// The home page scrolls under its floating coffee button, so only its top controls are checked.
const HOME_PARTS = ['h1', '#search-form', '#sponsor', '.support'];

let passed = 0;
const failures = [];
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
// The maps from src/maps/*.js and scripts/collections.mjs share two kinds (simple.js, collection.js):
// every size is checked on a sample of them here (small, dense, placed at birth, another source);
// tests/e2e-maps.mjs and tests/e2e-collections.mjs check every one of them on a desktop and a phone.
const SCREEN_SAMPLE = ['mountains', 'statues', 'youtubers', 'craters', 'battles', 'radio'];
const files = ['index.html', ...PAGES.filter((p) => p.listKey !== 'items' || SCREEN_SAMPLE.includes(p.key)).map((p) => p.out)].filter((f) => existsSync(path.join(root, f)));
for (const file of files) {
  console.log(file);
  for (const [name, viewport] of SCREENS) {
    const page = await browser.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    try {
      if (process.env.WIDE_FONT) await page.setBypassCSP(true);
      await page.setViewport(viewport);
      await page.goto(pathToFileURL(path.join(root, file)).href);
      await page.waitForFunction(() => document.body.classList.contains('ready'), { timeout: 30000 });
      // WIDE_FONT=1: a wide font everywhere, like some phones and Linux; layouts must still fit.
      if (process.env.WIDE_FONT) await page.addStyleTag({ content: '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; }' });
      await sleep(300);
      const r = await page.evaluate((parts) => {
        const vw = innerWidth, vh = innerHeight;
        const boxes = [];
        for (const sel of parts) {
          const n = document.querySelector(sel);
          if (!n) continue;
          const cs = getComputedStyle(n);
          const b = n.getBoundingClientRect();
          if (cs.display === 'none' || cs.visibility === 'hidden' || n.hidden || b.width === 0 || b.height === 0) continue;
          boxes.push({ sel, left: b.left, top: b.top, right: b.right, bottom: b.bottom });
        }
        const off = boxes.filter((b) => b.left < -1 || b.top < -1 || b.bottom > vh + 1 || b.right > vw + 1).map((b) => `${b.sel} ${JSON.stringify([Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)])}`);
        const hit = [];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) hit.push(`${a.sel} × ${b.sel}`);
        }
        // Touch targets (on touch screens): type chips, Find, zoom buttons.
        const small = [...document.querySelectorAll('#chips .chip, #filters a.chip, #find, #zoombar button, .maps a, #status .seg')]
          .map((n) => [n, n.getBoundingClientRect()]).filter(([, b]) => b.width && (b.height < 24 || b.width < 24)).map(([n, b]) => `${n.textContent.trim().slice(0, 12)} ${Math.round(b.width)}×${Math.round(b.height)}`);
        // The map links stay on one line (wider fonts must not wrap them onto a second).
        const links = [...document.querySelectorAll('#topbar .maps a')].map((a) => a.getBoundingClientRect().top);
        const wrapped = links.length > 1 && Math.max(...links) - Math.min(...links) > 2;
        return { overflow: document.documentElement.scrollWidth > vw + 1, off, hit, small, wrapped, seen: boxes.map((b) => b.sel) };
      }, file === 'index.html' ? HOME_PARTS : PARTS);
      assert(!r.overflow, 'page scrolls sideways');
      assert(!r.wrapped, 'map links wrap onto two lines');
      assert(!r.off.length, `off screen: ${r.off.join('; ')}`);
      assert(!r.hit.length, `overlapping: ${r.hit.join('; ')}`);
      assert(r.seen.includes('#search-form') && (file === 'index.html' || r.seen.includes('#filters')) && r.seen.includes('#sponsor'), `missing controls: only ${r.seen.join(' ')}`);
      if (viewport.hasTouch) assert(!r.small.length, `touch targets too small: ${r.small.join('; ')}`);
      await page.screenshot({ path: path.join(shots, `${file.replace('.html', '')}-${name.replace(/ /g, '-')}.png`) });
      // An open card fits on screen, with its close button reachable (the maps; the home page has no card).
      if (file !== 'index.html') {
      const c = await page.evaluate(() => {
        const m = window.__companiesMap;
        m.selectCompany(m.companies.slice().sort((a, b) => b.importance - a.importance)[0]);
        const cardEl = document.querySelector('#card');
        const card = cardEl.getBoundingClientRect(), x = document.querySelector('#card-close').getBoundingClientRect();
        // Nothing else drawn on top of the card (e.g. the type chips on phones).
        const probe = [[0.5, 0.95], [0.1, 0.9], [0.9, 0.9], [0.5, 0.5]].map(([fx, fy]) => document.elementFromPoint(card.left + fx * card.width, card.top + fy * card.height));
        const covered = probe.filter((n) => n && !cardEl.contains(n)).map((n) => n.id || n.className);
        const s = document.querySelector('#search-form').getBoundingClientRect();
        return { card: [card.left, card.top, card.right, card.bottom], x: [x.left, x.top, x.right, x.bottom], vw: innerWidth, vh: innerHeight, covered, coversSearch: card.top < s.bottom && card.bottom > s.top && card.left < s.right && card.right > s.left };
      });
      assert(c.card[0] >= -1 && c.card[1] >= -1 && c.card[2] <= c.vw + 1 && c.card[3] <= c.vh + 1, `card off screen ${JSON.stringify(c)}`);
      assert(c.x[1] >= 0 && c.x[3] <= c.vh && c.x[2] <= c.vw, `close button off screen ${JSON.stringify(c.x)}`);
      assert(!c.coversSearch, 'card covers the search box');
      assert(!c.covered.length, `drawn over the card: ${c.covered.join(', ')}`);
      await sleep(350); // let the card finish fading in
      await page.screenshot({ path: path.join(shots, `${file.replace('.html', '')}-${name.replace(/ /g, '-')}-card.png`) });
      }
      assert(!problems.length, problems.join('; '));
      passed++;
      console.log(`  ✓ ${name} ${viewport.width}×${viewport.height}`);
    } catch (err) {
      failures.push(`${file} ${name}`);
      console.log(`  ✗ ${name} ${viewport.width}×${viewport.height}\n      ${err.message}`);
    }
    await page.close();
  }
}
await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
