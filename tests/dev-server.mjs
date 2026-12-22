// Checks the dev server (npm run dev must be running): the page loads without CSP errors,
// editing a source file rebuilds and reloads the page, and no other files are served.
// Usage: node tests/dev-server.mjs [http://localhost:5173]
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'http://localhost:5173';
const executablePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await puppeteer.launch({ executablePath, headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.evaluateOnNewDocument(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP ${e.violatedDirective}`)));
await page.goto(`${base}/companies`);
await page.waitForFunction(() => document.body.classList.contains('ready'));
await page.evaluate(() => { window.__beforeEdit = true; });

const css = path.join(root, 'src', 'styles.css');
const original = readFileSync(css, 'utf8');
let reloaded = false;
try {
  writeFileSync(css, `${original}\n/* dev-server test */\n`);
  await page.waitForFunction(() => !window.__beforeEdit && document.body.classList.contains('ready'), { timeout: 20000 });
  reloaded = true;
} catch { /* reported below */ } finally {
  writeFileSync(css, original);
}
await new Promise((r) => setTimeout(r, 1500));
const status = async (p) => (await fetch(base + p)).status;
const blocked = [await status('/package.json'), await status('/src/app.js'), await status('/%2e%2e/package.json')];
const pages = [await status('/'), await status('/movies.html'), await status('/people'), await status('/companies.html')];
await browser.close();

const ok = reloaded && errors.length === 0 && blocked.every((s) => s === 404) && pages.every((s) => s === 200);
console.log(JSON.stringify({ reloaded, errors, blocked }, null, 1));
console.log(ok ? 'Dev server OK' : 'Dev server check FAILED');
process.exit(ok ? 0 : 1);
