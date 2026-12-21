// Builds the single self-contained index.html from src/.
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { merge, mesh } from 'topojson-client';
import { loadCompanies, validate } from './data-lib.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// 1. Data -------------------------------------------------------------
const companies = loadCompanies();
const { errors, warnings, stats } = validate(companies, { geo: false });
warnings.forEach((w) => console.warn('warning:', w));
if (errors.length) {
  errors.forEach((e) => console.error('error:', e));
  process.exit(1);
}
// Pretty but compact: one company per line, easy to edit or replace.
const dataJson = '[\n' + companies.map((c) => '  ' + JSON.stringify(c)).join(',\n') + '\n]';

// 2. World shapes (rounded to 0.01° to keep the page small) -----------
const topo = JSON.parse(readFileSync(require.resolve('world-atlas/countries-110m.json'), 'utf8'));
const round = (v) => (Array.isArray(v) ? v.map(round) : Math.round(v * 100) / 100);
const land = merge(topo, topo.objects.countries.geometries);
const borders = mesh(topo, topo.objects.countries, (a, b) => a !== b);
const world = { land: { type: land.type, coordinates: round(land.coordinates) }, borders: { type: borders.type, coordinates: round(borders.coordinates) } };

// 3. App bundle and CSS -----------------------------------------------
const js = await esbuild.build({
  entryPoints: [path.join(root, 'src/app.js')],
  bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none'
});
const app = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
const css = (await esbuild.transform(read('src/styles.css'), { loader: 'css', minify: true })).code.trim();

// 4. Assemble with a strict Content-Security-Policy -------------------
const safeJson = (s) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const csp = [
  "default-src 'none'",
  `script-src ${sha(app)}`,
  `style-src ${sha(css)}`,
  "img-src 'none'",
  "connect-src 'none'",
  "font-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'"
].join('; ');

const fill = { CSP: csp, STYLE: css, DATA: safeJson(dataJson), WORLD: safeJson(JSON.stringify(world)), APP: app };
const html = read('src/index.template.html').replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in fill)) throw new Error(`Unknown placeholder ${m}`);
  return fill[k];
});
writeFileSync(path.join(root, 'index.html'), html);

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
console.log(`Built index.html: ${kb(html)} total (app ${kb(app)}, css ${kb(css)}, data ${kb(dataJson)}, world ${kb(JSON.stringify(world))})`);
console.log(`${stats.companies} companies, ${stats.countries} countries`);
