// Builds the self-contained pages from src/, data/ and assets/: one map per entry in scripts/pages.mjs,
// and the home page (index.html) that links to them.
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { feature, merge, mesh } from 'topojson-client';
import { geoArea, geoCentroid } from 'd3-geo';
import { PAGES, GROUPS, DRAFT_PAGES, fillCount } from './pages.mjs';
import { prettyCountry } from './sectors.mjs';
import { headForHome, headForMap, listLinks, writeSite, OUT_DIR } from './seo.mjs';
import { adsConfig, pageCsp } from './ads.mjs';
import { analyticsConfig } from './analytics.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');

// 1. Data for each page (see scripts/pages.mjs) ------------------------
// Repeated text fields are stored as indexes into lookup tables ("dicts"), and "https://" is
// dropped from websites (the page adds it back). See the format notes in each page.
// page.derive (optional) makes the page's items from the list in its data file; a page with
// data: null (a draft) has no items.
function packData(page) {
  let items = [];
  if (page.data) {
    const file = path.join(root, page.data);
    if (!existsSync(file)) { console.error(`${page.data} is missing: run ${page.makeData}`); process.exit(1); }
    items = JSON.parse(readFileSync(file, 'utf8'))[page.listKey];
    if (page.derive) items = page.derive(items);
  }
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

// 3. Textures: the Earth, or the body a page is about (page.body: 'moon' or 'mars', see
// scripts/make-texture.mjs). Pages of other bodies get no Earth borders, coastlines or country names.
const BODIES = {
  earth: { file: 'assets/earth.webp', credit: 'Earth imagery: NASA Blue Marble (public domain)', world: true },
  moon: { file: 'assets/moon.webp', credit: 'Moon imagery: NASA LRO LROC WAC mosaic, NASA SVS CGI Moon Kit (public domain)', world: false },
  mars: { file: 'assets/mars.webp', credit: 'Mars imagery: Viking MDIM 2.1 colour mosaic, NASA/JPL/USGS (public domain)', world: false }
};
const textures = new Map();
const textureOf = (body) => {
  if (!BODIES[body]) throw new Error(`Unknown body "${body}": use ${Object.keys(BODIES).join(', ')}`);
  if (!textures.has(body)) textures.set(body, `data:image/webp;base64,${readFileSync(path.join(root, BODIES[body].file)).toString('base64')}`);
  return textures.get(body);
};
const texture = textureOf('earth');

// 4. Sponsors ---------------------------------------------------------
const sponsors = JSON.parse(read('src/sponsors.json'));
for (const s of sponsors.schedule || []) {
  if (s.map && s.map !== 'home' && !PAGES.some((p) => p.key === s.map)) throw new Error(`Sponsor entry has an unknown map "${s.map}": ${JSON.stringify(s)}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) throw new Error(`Sponsor entry needs a YYYY-MM-DD date: ${JSON.stringify(s)}`);
  if (s.website && !/^https:\/\//.test(s.website)) throw new Error(`Sponsor website must use https: ${s.website}`);
}
// Google AdSense in the sponsor spot (off until sponsors.json "adsense" is filled in; scripts/ads.mjs).
const ads = adsConfig(sponsors);
// Cloudflare Web Analytics (off until src/analytics.json has a token; scripts/analytics.mjs).
const analytics = analyticsConfig(JSON.parse(read('src/analytics.json')));

// 5. Each page: app bundle (with its kind module), CSS, data, strict CSP --------------
const css = (await esbuild.transform(read('src/styles.css'), { loader: 'css', minify: true })).code.trim();
const template = read('src/index.template.html');
const safeJson = (s) => s.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const sha = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const kb = (s) => `${(Buffer.byteLength(s) / 1024).toFixed(0)} KB`;
const worldJson = safeJson(JSON.stringify(world));
// The pages read the analytics token from the same block (src/analytics.js).
const sponsorsJson = safeJson(JSON.stringify(analytics.on ? { ...sponsors, analytics: { cloudflare: analytics.token } } : sponsors, null, 2));
const HOME = { out: 'index.html', navName: 'Home' };
const built = [];
for (const page of [...PAGES, ...DRAFT_PAGES]) {
  const { items, json: dataJson } = packData(page);
  // The title can say how many are on the map ("Castle Map of the World: 7,482 Castles and Palaces").
  page.text = { ...page.text, TITLE: fillCount(page.text.TITLE, items.length) };
  if (!page.draft) built.push({ page, items });
  const body = BODIES[page.body || 'earth'];
  if (!body) throw new Error(`${page.out}: unknown body "${page.body}"`);
  // A page with makeKind (the collection maps) gets a kind module made from its settings and data.
  let kindFile = page.kind && path.join(root, page.kind);
  if (page.makeKind) {
    kindFile = path.join(root, '.cache/kinds', `${page.key}.js`);
    mkdirSync(path.dirname(kindFile), { recursive: true });
    writeFileSync(kindFile, `import makeKind from '../../src/kinds/collection.js';\nexport default makeKind(${JSON.stringify(page.makeKind(items))});\n`);
  }
  // The kind module decides on its optional features; the SGP4 code is only bundled where it is used.
  const kindModule = (await import(pathToFileURL(kindFile).href)).default;
  if ((kindModule.body || 'earth') !== (page.body || 'earth')) throw new Error(`${page.out}: page.body and the kind's body differ`);
  const sgp4 = Array.isArray(kindModule.satellites) && kindModule.satellites.length ? 'src/sgp4.js' : 'src/sgp4-off.js';
  const js = await esbuild.build({
    entryPoints: [path.join(root, 'src/app.js')],
    alias: { 'map-kind': kindFile, 'map-sgp4': path.join(root, sgp4) },
    bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none',
    // satellite.js is MIT: its copyright and permission notice must go with every copy of its code.
    banner: sgp4 === 'src/sgp4.js' ? { js: `/*! satellite.js: ${read('node_modules/satellite.js/LICENSE.md').replace(/\r\n?/g, '\n').replace(/\*\//g, '').trim()} */` } : {}
  });
  const app = js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
  const csp = pageCsp({ script: sha(app), style: sha(css), img: 'data:', ads, analytics });
  // The maps link only back home (the home page lists every map and its types).
  const nav = `<a href="${page.draft ? '../' : ''}${HOME.out}">${esc(HOME.navName)}</a>`;
  const text = Object.fromEntries(Object.entries(page.text).map(([key, v]) => [key, esc(v)]));
  const fill = {
    ...text, TYPES_LABEL_LC: esc(page.text.TYPES_LABEL.toLowerCase()), NAV: nav,
    DATA_DOC: (page.docText ?? read(page.doc)).replace(/--/g, '- -'),
    CSP: csp, STYLE: css, DATA: safeJson(dataJson), WORLD: body.world ? worldJson : '{}',
    WORLD_CREDIT: body.world ? 'Borders and country labels: Natural Earth (public domain) via world-atlas' : 'No Earth borders or country labels on this body',
    TEXTURE_CREDIT: body.credit,
    SEO_HEAD: page.draft ? '<meta name="robots" content="noindex">' : headForMap({ page, items, root, ads }),
    TEXTURE: JSON.stringify(textureOf(page.body || 'earth')), SPONSORS: sponsorsJson, APP: app
  };
  const html = template.replace(/\{\{(\w+)\}\}/g, (m, key) => {
    if (!(key in fill)) throw new Error(`Unknown placeholder ${m}`);
    return fill[key];
  });
  mkdirSync(path.dirname(path.join(root, page.out)), { recursive: true });
  writeFileSync(path.join(root, page.out), html);
  console.log(`Built ${page.out}: ${kb(html)} (data ${kb(dataJson)}, app ${kb(app)}) · ${items.length} ${page.noun}, ${new Set(items.map((c) => c.country)).size} countries`);
}
// 6. Home page: a directory of the maps, a plain text card each (name, count, description); a
// search box (maps and their types only), the sponsor of the day and the coffee link.
const homeCss = (await esbuild.transform(read('src/home.css'), { loader: 'css', minify: true })).code.trim();
const homeMaps = built.map(({ page, items }) => {
  const n = new Map();
  for (const c of items) n.set(c.sector, (n.get(c.sector) || 0) + 1);
  return {
    key: page.key, name: page.navName, noun: page.noun, group: page.group, count: items.length,
    types: page.types.filter((t) => n.get(t.key)).map((t) => ({ key: t.key, short: t.short, name: t.name, color: t.color, n: n.get(t.key) }))
  };
});
const card = ({ page, items }) => [
  `    <a class="map" href="${page.out}" data-map="${page.key}">`,
  '      <div class="text">',
  `        <h3>${esc(page.navName)}</h3>`,
  `        <p class="count">${items.length.toLocaleString('en-US')} ${esc(page.noun)}</p>`,
  `        <p class="desc">${esc(page.text.HOME)}</p>`,
  '        <span class="open">Open the map</span>',
  '      </div>',
  '    </a>'
].join('\n');
// Cards in groups (GROUPS order), each a heading and a grid.
const cards = GROUPS.map((g) => {
  const inGroup = built.filter((b) => b.page.group === g);
  if (!inGroup.length) return '';
  const id = `group-${g.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return [`  <section class="group" aria-labelledby="${id}">`, `    <h2 id="${id}">${esc(g)}</h2>`, '    <div class="grid">', ...inGroup.map(card), '    </div>', '  </section>'].join('\n');
}).filter(Boolean).join('\n');
const ungrouped = built.filter((b) => !GROUPS.includes(b.page.group));
if (ungrouped.length) throw new Error(`No home page group for: ${ungrouped.map((b) => b.page.key).join(', ')}`);
const homeJs = (await esbuild.build({
  entryPoints: [path.join(root, 'src/home.js')], bundle: true, minify: true, format: 'iife', target: ['es2020'], write: false, legalComments: 'none'
})).outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim();
const homeData = safeJson(JSON.stringify({ maps: homeMaps }));
const homeFill = {
  CSP: pageCsp({ script: sha(homeJs), style: sha(homeCss), ads, analytics }),
  STYLE: homeCss,
  DESCRIPTION: esc(`${built.length} interactive 3D globes built from open data: companies, films, billionaires, YouTubers, museums, castles, skyscrapers, mountains, lakes and more.`),
  CARDS: cards,
  CREDITS: esc('Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth'),
  SPONSORS: sponsorsJson, HOME_DATA: homeData, APP: homeJs
};
homeFill.SEO_HEAD = headForHome({ built, root, description: homeFill.DESCRIPTION, ads });
homeFill.LISTS = listLinks(built);
const homeHtml = read('src/home.template.html').replace(/\{\{(\w+)\}\}/g, (m, key) => {
  if (!(key in homeFill)) throw new Error(`Unknown placeholder ${m}`);
  return homeFill[key];
});
writeFileSync(path.join(root, HOME.out), homeHtml);
console.log(`Built ${HOME.out}: ${kb(homeHtml)} (home page)`);
console.log(`Shared: texture ${kb(texture)}, world ${kb(JSON.stringify(world))}, css ${kb(css)}`);
// 7. For search engines and AI assistants: text list pages, sitemap.xml, robots.txt, llms.txt (scripts/seo.mjs).
console.log(`Built ${OUT_DIR}/: ${writeSite({ built, root, ads, analytics, contact: sponsors.contact?.url })} list pages, sitemap.xml, robots.txt, llms.txt, privacy, 404.html${ads.client ? ', ads.txt' : ''}`);
