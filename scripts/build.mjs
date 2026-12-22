// Builds the self-contained pages from src/, data/ and assets/: one map per entry in scripts/pages.mjs,
// and the home page (index.html) that links to them.
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { feature, merge, mesh } from 'topojson-client';
import { geoArea, geoCentroid, geoDistance, geoOrthographic, geoPath } from 'd3-geo';
import { PAGES } from './pages.mjs';
import { prettyCountry } from './sectors.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// 1. Data for each page (see scripts/pages.mjs) ------------------------
// Repeated text fields are stored as indexes into lookup tables ("dicts"), and "https://" is
// dropped from websites (the page adds it back). See the format notes in each page.
function packData(page) {
  const file = path.join(root, page.data);
  if (!existsSync(file)) { console.error(`${page.data} is missing: run ${page.makeData}`); process.exit(1); }
  const items = JSON.parse(readFileSync(file, 'utf8'))[page.listKey];
  const { errors, warnings } = page.validate(items);
  warnings.slice(0, 10).forEach((w) => console.warn(`warning (${page.out}):`, w));
  if (warnings.length > 10) console.warn(`… ${warnings.length - 10} more warnings`);
  if (errors.length) { errors.slice(0, 50).forEach((e) => console.error(`error (${page.out}):`, e)); process.exit(1); }
  const dicts = Object.fromEntries(page.dictFields.map((f) => {
    const freq = new Map();
    for (const c of items) if (c[f] != null) freq.set(c[f], (freq.get(c[f]) || 0) + 1);
    return [f, [...freq.keys()].sort((a, b) => freq.get(b) - freq.get(a))];
  }));
  const dictIndex = Object.fromEntries(page.dictFields.map((f) => [f, new Map(dicts[f].map((v, i) => [v, i]))]));
  const cell = (c, f) => {
    const v = c[f] ?? null;
    if (f === 'checked') return c.checked ? 1 : 0;
    if (v == null) return null;
    if (dictIndex[f]) return dictIndex[f].get(v);
    if (f === 'website') return v.replace(/^https:\/\//, '');
    return v;
  };
  const rows = items.map((c) => page.fields.map((f) => cell(c, f)));
  return { items, json: `{"fields":${JSON.stringify(page.fields)},\n"dicts":${JSON.stringify(dicts)},\n"rows":[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]}` };
}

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
  if (s.map && s.map !== 'home' && !PAGES.some((p) => p.key === s.map)) throw new Error(`Sponsor entry has an unknown map "${s.map}": ${JSON.stringify(s)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) throw new Error(`Sponsor entry needs a YYYY-MM-DD date: ${JSON.stringify(s)}`);
  if (s.website && !/^https:\/\//.test(s.website)) throw new Error(`Sponsor website must use https: ${s.website}`);
}

// 5. Each page: app bundle (with its kind module), CSS, data, strict CSP --------------
const css = (await esbuild.transform(read('src/styles.css'), { loader: 'css', minify: true })).code.trim();
const template = read('src/index.template.html');
const safeJson = (s) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
const worldJson = safeJson(JSON.stringify(world));
const sponsorsJson = safeJson(JSON.stringify(sponsors, null, 2));
const HOME = { out: 'index.html', navName: 'Home' };
const built = [];
for (const page of PAGES) {
  const { items, json: dataJson } = packData(page);
  built.push({ page, items });
  const js = await esbuild.build({
    entryPoints: [path.join(root, 'src/app.js')],
    alias: { 'map-kind': path.join(root, page.kind) },
    bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none'
  });
  const app = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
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
  // The maps link only back home (the home page lists every map and its types).
  const nav = `<a href="${HOME.out}">${esc(HOME.navName)}</a>`;
  const text = Object.fromEntries(Object.entries(page.text).map(([key, v]) => [key, esc(v)]));
  const fill = {
    ...text, TYPES_LABEL_LC: esc(page.text.TYPES_LABEL.toLowerCase()), NAV: nav,
    DATA_DOC: read(page.doc).replace(/--/g, '- -'),
    CSP: csp, STYLE: css, DATA: safeJson(dataJson), WORLD: worldJson,
    TEXTURE: JSON.stringify(texture), SPONSORS: sponsorsJson, APP: app
  };
  const html = template.replace(/\{\{(\w+)\}\}/g, (m, key) => {
    if (!(key in fill)) throw new Error(`Unknown placeholder ${m}`);
    return fill[key];
  });
  writeFileSync(path.join(root, page.out), html);
  console.log(`Built ${page.out}: ${kb(html)} (data ${kb(dataJson)}, app ${kb(app)}) · ${items.length} ${page.navName.toLowerCase()}, ${new Set(items.map((c) => c.country)).size} countries`);
}
// 6. Home page: the maps' layout with a preview globe per map (its biggest bubbles), tabs for the
// maps, each map's types as links into it, a search box, and the sponsor of the day.
const landShape = feature(t110, t110.objects.land);
function previewGlobe(page, items) {
  const size = 600, r = size / 2 - 3;
  const [lon, lat] = page.homeCenter;
  const proj = geoOrthographic().rotate([-lon, -lat]).translate([size / 2, size / 2]).scale(r).clipAngle(90).precision(0.5);
  const land = geoPath(proj).digits(1)(landShape);
  const colour = new Map(page.types.map((t) => [t.key, t.color]));
  const facing = (c) => geoDistance([c.lon, c.lat], [lon, lat]) < Math.PI / 2 - 0.05;
  // One dot per 2° cell, sized by the cell's total and coloured by its biggest item, so a city
  // full of entries (Los Angeles for films) is one big dot, not hundreds drawn on top of each other.
  const cells = new Map();
  for (const c of items) {
    if (!(c.value > 0) || !facing(c)) continue;
    const key = `${Math.round(c.lat / 2)},${Math.round(c.lon / 2)}`;
    const cell = cells.get(key);
    if (!cell) cells.set(key, { top: c, sum: c.value });
    else { cell.sum += c.value; if (c.value > cell.top.value) cell.top = c; }
  }
  const top = [...cells.values()].sort((x, y) => y.sum - x.sum).slice(0, 400);
  const max = Math.sqrt(top[0]?.sum || 1);
  const dots = top.reverse().map(({ top: c, sum }) => {
    const [x, y] = proj([c.lon, c.lat]);
    const rad = Math.max(2.2, 24 * Math.sqrt(sum) / max);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}" fill="${colour.get(c.sector) || '#94a3b8'}"/>`;
  }).join('');
  return `<svg class="globe" data-map="${page.key}" viewBox="0 0 ${size} ${size}" focusable="false"><circle class="sea" cx="${size / 2}" cy="${size / 2}" r="${r}"/><path class="land" d="${land}"/>${dots}</svg>`;
}
const homeMaps = built.map(({ page, items }) => {
  const n = new Map();
  for (const c of items) n.set(c.sector, (n.get(c.sector) || 0) + 1);
  return {
    key: page.key, name: page.navName, noun: page.noun, count: items.length, typesLabel: page.text.TYPES_LABEL, href: page.out,
    types: page.types.filter((t) => n.get(t.key)).map((t) => ({ key: t.key, short: t.short, name: t.name, color: t.color, n: n.get(t.key) }))
  };
});
// Type dots get their colour from a class (.d-22d3ee), so the CSP needs no inline styles.
const dotClass = (c) => `d-${c.replace(/[^0-9a-f]/gi, '').toLowerCase()}`;
const dotCss = [...new Set(homeMaps.flatMap((m) => m.types.map((t) => t.color)))].map((c) => `.${dotClass(c)}{background:${c};color:${c}}`).join('');
const homeCss = (await esbuild.transform(read('src/styles.css') + '\n' + read('src/home.css') + '\n' + dotCss, { loader: 'css', minify: true })).code.trim();
const fmtN = (v) => v.toLocaleString('en-US');
const tabs = homeMaps.map((m, i) => `      <button type="button" role="tab" id="tab-${m.key}" data-map="${m.key}" aria-controls="panel-${m.key}" aria-selected="${i === 0}">${esc(m.name)}</button>`).join('\n');
const panels = homeMaps.map((m, i) => [
  `      <div id="panel-${m.key}" role="tabpanel" aria-labelledby="tab-${m.key}"${i ? ' hidden' : ''}>`,
  `        <div class="filters-head"><span>${esc(m.typesLabel)}</span><span>${fmtN(m.count)} ${esc(m.noun)}</span></div>`,
  '        <div class="types">',
  `          <a class="chip all" href="${m.href}"><span class="lab">All types</span><span class="n">${fmtN(m.count)}</span></a>`,
  ...m.types.map((t) => `          <a class="chip" href="${m.href}#type=${t.key}" title="${esc(t.name)}: ${fmtN(t.n)} ${esc(m.noun)}"><span class="dot ${dotClass(t.color)}"></span><span class="lab">${esc(t.short)}</span><span class="n">${fmtN(t.n)}</span></a>`),
  '        </div>',
  `        <a class="open" href="${m.href}">Open the ${esc(m.name)} map</a>`,
  '      </div>'
].join('\n')).join('\n');
const homeJs = (await esbuild.build({
  entryPoints: [path.join(root, 'src/home.js')], bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none'
})).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
const homeData = safeJson(JSON.stringify({ maps: homeMaps.map(({ key, name, noun, count, types }) => ({ key, name, noun, count, types })) }));
const homeFill = {
  CSP: ["default-src 'none'", `script-src ${sha(homeJs)}`, `style-src ${sha(homeCss)}`, "img-src 'none'", "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"].join('; '),
  STYLE: homeCss,
  DESCRIPTION: esc('Three interactive 3D globes built from Wikidata: where companies have their headquarters, where films are set, and where the world’s billionaires live.'),
  GLOBES: built.map(({ page, items }) => `    ${previewGlobe(page, items)}`).join('\n'),
  TABS: tabs, PANELS: panels,
  CREDITS: esc('Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth'),
  SPONSORS: sponsorsJson, HOME_DATA: homeData, APP: homeJs
};
const homeHtml = read('src/home.template.html').replace(/\{\{(\w+)\}\}/g, (m, key) => {
  if (!(key in homeFill)) throw new Error(`Unknown placeholder ${m}`);
  return homeFill[key];
});
writeFileSync(path.join(root, HOME.out), homeHtml);
console.log(`Built ${HOME.out}: ${kb(homeHtml)} (home page)`);
console.log(`Shared: texture ${kb(texture)}, world ${kb(JSON.stringify(world))}, css ${kb(css)}`);
