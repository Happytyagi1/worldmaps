// Builds the single self-contained index.html from src/, data/ and assets/.
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { feature, merge, mesh } from 'topojson-client';
import { geoArea, geoCentroid } from 'd3-geo';
import { validateDataset } from './data-lib.mjs';
import { prettyCountry } from './sectors.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// 1. Companies --------------------------------------------------------
const FIELDS = ['id', 'name', 'sector', 'industry', 'employees', 'employeesYear', 'size', 'city', 'country', 'lat', 'lon',
  'founded', 'ownership', 'website', 'parent', 'description', 'wikipedia', 'checked',
  'value', 'valueYear', 'valueKind', 'revenue', 'revenueYear'];
const dataFile = path.join(root, 'data/companies.json');
if (!existsSync(dataFile)) { console.error('data/companies.json is missing: run node scripts/process-data.mjs'); process.exit(1); }
const { companies } = JSON.parse(readFileSync(dataFile, 'utf8'));
const { errors, warnings } = validateDataset(companies);
warnings.slice(0, 20).forEach((w) => console.warn('warning:', w));
if (warnings.length > 20) console.warn(`… ${warnings.length - 20} more warnings`);
if (errors.length) { errors.slice(0, 50).forEach((e) => console.error('error:', e)); process.exit(1); }
// Repeated text fields are stored as indexes into lookup tables ("dicts"), and "https://" is
// dropped from websites (the page adds it back). See the format notes in the page template.
const DICT_FIELDS = ['sector', 'industry', 'size', 'city', 'country', 'ownership', 'valueKind'];
const dicts = Object.fromEntries(DICT_FIELDS.map((f) => {
  const freq = new Map();
  for (const c of companies) if (c[f] != null) freq.set(c[f], (freq.get(c[f]) || 0) + 1);
  return [f, [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a))];
}));
const dictIndex = Object.fromEntries(DICT_FIELDS.map((f) => [f, new Map(dicts[f].map((v, i) => [v, i]))]));
const cell = (c, f) => {
  const v = c[f] ?? null;
  if (f === 'checked') return c.checked ? 1 : 0;
  if (v == null) return null;
  if (dictIndex[f]) return dictIndex[f].get(v);
  if (f === 'website') return v.replace(/^https:\/\//, '');
  return v;
};
const rows = companies.map((c) => FIELDS.map((f) => cell(c, f)));
const dataJson = `{"fields":${JSON.stringify(FIELDS)},\n"dicts":${JSON.stringify(dicts)},\n"rows":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}`;

// 2. World shapes -----------------------------------------------------
const round = (d) => (v) => (Array.isArray(v) ? v.map(round(d)) : Math.round(v * 10 ** d) / 10 ** d);
const t110 = JSON.parse(readFileSync(require.resolve('world-atlas/countries-110m.json'), 'utf8'));
const t50 = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const geom = (g, d) => ({ type: g.type, coordinates: round(d)(g.coordinates) });
// Drop consecutive duplicate points that rounding creates.
const dedupe = (g) => ({
  type: g.type,
  coordinates: g.coordinates.map((line) => line.filter((p, i) => i === 0 || p[0] !== line[i - 1][0] || p[1] !== line[i - 1][1])).filter((l) => l.length > 1)
});
const labels = feature(t50, t50.objects.countries).features
  .filter((f) => f.properties.name && f.geometry)
  .map((f) => {
    // Anchor the label in the largest piece of the country (e.g. mainland France, not French Guiana).
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.map((c) => ({ type: 'Polygon', coordinates: c })) : [f.geometry];
    const main = polys.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
    const [lon, lat] = geoCentroid(main);
    return [prettyCountry(f.properties.name), Math.round(lon * 100) / 100, Math.round(lat * 100) / 100, Number(geoArea(main).toFixed(6))];
  })
  .filter((l) => l[3] > 0)
  .sort((a, b) => b[3] - a[3]);
// Each line/ring becomes a string of delta-encoded integers in 1/100 degree
// ("x0,y0,dx1,dy1,…"), about a third of the size of plain JSON coordinates.
const isPoint = (v) => typeof v[0] === 'number';
const encodeLine = (pts) => {
  let px = 0, py = 0;
  return pts.map(([x, y]) => {
    const ix = Math.round(x * 100), iy = Math.round(y * 100);
    const s = `${ix - px},${iy - py}`; px = ix; py = iy; return s;
  }).join(',');
};
const encode = (v) => (isPoint(v[0]) ? encodeLine(v) : v.map(encode));
const packed = (g) => ({ type: g.type, coordinates: encode(g.coordinates) });
const world = {
  land110: packed(geom(merge(t110, t110.objects.countries.geometries), 2)),
  borders110: packed(dedupe(geom(mesh(t110, t110.objects.countries, (a, b) => a !== b), 2))),
  borders50: packed(dedupe(geom(mesh(t50, t50.objects.countries, (a, b) => a !== b), 2))),
  land50: packed(geom(merge(t50, t50.objects.countries.geometries), 2)),
  coast50: packed(dedupe(geom(mesh(t50, t50.objects.countries, (a, b) => a === b), 2))),
  labels
};

// 3. Earth texture ----------------------------------------------------
const texture = `data:image/webp;base64,${readFileSync(path.join(root, 'assets/earth.webp')).toString('base64')}`;

// 4. Sponsors ---------------------------------------------------------
const sponsors = JSON.parse(read('src/sponsors.json'));
for (const s of sponsors.schedule || []) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) throw new Error(`Sponsor entry needs a YYYY-MM-DD date: ${JSON.stringify(s)}`);
  if (s.website && !/^https:\/\//.test(s.website)) throw new Error(`Sponsor website must use https: ${s.website}`);
}

// 5. App bundle and CSS -----------------------------------------------
const js = await esbuild.build({
  entryPoints: [path.join(root, 'src/app.js')],
  bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none'
});
const app = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
const css = (await esbuild.transform(read('src/styles.css'), { loader: 'css', minify: true })).code.trim();

// 6. Assemble with a strict Content-Security-Policy -------------------
const safeJson = (s) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const csp = [
  "default-src 'none'",
  `script-src ${sha(app)}`,
  `style-src ${sha(css)}`,
  'img-src data:',
  "connect-src 'none'",
  "font-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'"
].join('; ');

const fill = {
  CSP: csp, STYLE: css, DATA: safeJson(dataJson), WORLD: safeJson(JSON.stringify(world)),
  TEXTURE: JSON.stringify(texture), SPONSORS: safeJson(JSON.stringify(sponsors, null, 2)), APP: app
};
const html = read('src/index.template.html').replace(/\{\{(\w+)\}\}/g, (m, k) => {
  if (!(k in fill)) throw new Error(`Unknown placeholder ${m}`);
  return fill[k];
});
writeFileSync(path.join(root, 'index.html'), html);

const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
console.log(`Built index.html: ${kb(html)} (data ${kb(dataJson)}, texture ${kb(texture)}, world ${kb(JSON.stringify(world))}, app ${kb(app)}, css ${kb(css)})`);
console.log(`${companies.length} companies, ${new Set(companies.map((c) => c.country)).size} countries`);
