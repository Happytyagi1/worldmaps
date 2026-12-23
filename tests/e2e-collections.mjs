// End-to-end tests for the "collection" maps (scripts/collections.mjs) in headless Chrome: each
// page loads without errors, CSP violations or network requests, shows every entry, filters by
// type (and status), opens a card whose facts match the embedded data, and fits a phone screen.
// The shared globe code is tested in depth by tests/e2e.mjs.
// Usage: node tests/e2e-collections.mjs [key …]
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { COLLECTIONS, EXTERNAL } from '../scripts/collections.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'
].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) { console.error('No Chrome/Edge found; set CHROME_PATH.'); process.exit(1); }

const only = process.argv.slice(2);
const pages = [...COLLECTIONS, ...EXTERNAL.map((d) => ({ ...d, external: true }))].filter((d) => existsSync(path.join(root, `${d.key}.html`)) && (!only.length || only.includes(d.key)));

function pageData(file) {
  const html = readFileSync(path.join(root, file), 'utf8');
  const packed = JSON.parse(html.match(/<script type="application\/json" id="map-data">([\s\S]*?)<\/script>/)[1]);
  const rows = packed.rows.map((r) => Object.fromEntries(packed.fields.map((f, i) => {
    let v = r[i];
    if (typeof v === 'number' && packed.dicts?.[f]) v = packed.dicts[f][v];
    return [f, v];
  })));
  return { html, rows };
}

let passed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); } catch (err) { failures.push(name); console.log(`  ✗ ${name}\n      ${err.message}`); }
}
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
async function open(file, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [], requests = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver Message|swiftshader/i.test(m.text())) problems.push(`console.${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('request', (r) => { if (!/^(file|data|about):/.test(r.url())) requests.push(r.url()); });
  await page.goto(pathToFileURL(path.join(root, file)).href, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__companiesMap && document.body.classList.contains('ready'), { timeout: 20000 });
  return { page, problems, requests };
}

for (const def of pages) {
  const file = `${def.key}.html`;
  const d = pageData(file);
  console.log(`\n${file} (${d.rows.length} entries)`);
  const { page, problems, requests } = await open(file, { width: 1400, height: 900 });
  await test(`${def.key}: loads without errors, CSP violations or network requests`, async () => {
    assert(!problems.length, problems.join('; '));
    assert(!requests.length, `requests: ${requests.join(', ')}`);
    const csp = await page.$eval('meta[http-equiv="Content-Security-Policy"]', (m) => m.content);
    // connect-src: nothing, or only Cloudflare Web Analytics' report address when visitor counts are on.
    assert(/default-src 'none'/.test(csp) && /connect-src ('none'|https:\/\/cloudflareinsights\.com);/.test(csp) && !/unsafe/.test(csp), csp);
  });
  await test(`${def.key}: every entry is on the globe, and every entry has real data`, async () => {
    const n = await page.evaluate(() => window.__companiesMap.companies.length);
    assert(n === d.rows.length, `${n} on the globe, ${d.rows.length} in the data`);
    for (const c of d.rows) {
      assert((def.external ? c.id.startsWith(`${def.key}-`) || /^[a-z]+-/.test(c.id) : /^Q\d+$/.test(c.id)) && c.name && c.country && c.value > 0, `bad row ${JSON.stringify(c).slice(0, 200)}`);
      if (c.valueKind === 'coverage') assert(c.value === c.wikipedia, `${c.name}: coverage size ${c.value} is not its Wikipedia count ${c.wikipedia}`);
    }
  });
  await test(`${def.key}: type filter shows only that type, then all`, async () => {
    const top = d.rows[0].sector;
    const r = await page.evaluate((k) => {
      const m = window.__companiesMap;
      m.setSectors([k]);
      const shown = m.visible().map((c) => c.sector);
      m.setSectors(m.companies.map((c) => c.sector).filter((v, i, a) => a.indexOf(v) === i));
      return { shown, all: m.visible().length };
    }, top);
    assert(r.shown.length === d.rows.filter((c) => c.sector === top).length && r.shown.every((s) => s === top), `filter ${top}: ${r.shown.length}`);
    assert(r.all === d.rows.length, `all: ${r.all}`);
  });
  await test(`${def.key}: the biggest entry's card shows its facts, place and size, with https links`, async () => {
    const c = d.rows[0];
    await page.evaluate((id) => { const m = window.__companiesMap; m.selectCompany(m.companies.find((x) => x.id === id)); }, c.id);
    const r = await page.evaluate(() => ({
      text: document.querySelector('#card-body').textContent,
      links: [...document.querySelectorAll('#card-body a')].map((a) => ({ href: a.href, target: a.target, rel: a.rel }))
    }));
    assert(r.text.includes(c.name) && r.text.includes(c.country), r.text.slice(0, 300));
    for (const [label, value] of c.facts || []) assert(r.text.includes(label) && r.text.includes(value), `missing fact ${label}: ${value}`);
    assert(/Bubble size/.test(r.text), 'no size explanation');
    if (c.valueKind === 'typical') assert(/not known: shown at a typical size/.test(r.text), 'typical size not labelled');
    if (def.external) {
      if (c.link) assert(r.links.some((a) => a.href === c.link.url), 'no source link');
      assert(r.text.includes(def.credit.slice(0, 30)), 'no source credit');
      assert(!/Source unknown/.test(r.text), 'says source unknown');
    } else assert(r.links.some((a) => a.href === `https://www.wikidata.org/wiki/${c.id}`), 'no Wikidata link');
    for (const a of r.links) assert(a.href.startsWith('https://') && a.target === '_blank' && /noopener/.test(a.rel), JSON.stringify(a));
    if (!def.external) for (const a of r.links) assert(/^https:\/\/(en\.wikipedia\.org|www\.wikidata\.org)\//.test(a.href), a.href);
  });
  if (def.status) {
    await test(`${def.key}: ${def.status.label} filter`, async () => {
      const key = d.rows[0].status;
      const n = await page.evaluate((k) => { const m = window.__companiesMap; m.setStatus([k]); const n = m.visible().length; m.setStatus(m.companies.map((c) => c.status).filter((v, i, a) => a.indexOf(v) === i)); return n; }, key);
      assert(n === d.rows.filter((c) => c.status === key).length, `${key}: ${n}`);
    });
  }
  await test(`${def.key}: no runtime errors`, async () => assert(!problems.length, problems.join('; ')));
  await page.close();

  const phone = await open(file, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await test(`${def.key}: phone layout fits the screen, no errors`, async () => {
    const r = await phone.page.evaluate(() => ({ w: document.documentElement.scrollWidth, h1: document.querySelector('h1')?.getBoundingClientRect().right ?? 0 }));
    assert(r.w <= 390, `page is ${r.w}px wide`);
    assert(!phone.problems.length, phone.problems.join('; '));
  });
  await phone.page.close();
}

await browser.close();
console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? `:\n  ${failures.join('\n  ')}` : ''}`);
if (!pages.length) { console.error('No collection pages built.'); process.exit(1); }
process.exit(failures.length ? 1 : 0);
