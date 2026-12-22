// Downloads companies from Wikidata (CC0) into data/wikidata-raw.json.
// Usage: node scripts/fetch-wikidata.mjs
// Selection: items with an employee count and a headquarters location with coordinates (with or
// without an industry), plus well-known companies (15+ Wikipedia articles) without an employee count.
// Dissolved organisations are excluded.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINT = 'https://query.wikidata.org/sparql';
const UA = 'companies-map-build/1.0 (open-source data build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query, attempt = 1) {
  let res, text;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }),
      signal: AbortSignal.timeout(120000)
    });
    if (res.ok) text = await res.text();
  } catch (err) {
    // Dropped connections and stalled responses: retry with back-off.
    if (attempt < 6) { console.warn(`  network error (${err.cause?.code || err.name}), retrying`); await sleep(attempt * 10000); return sparql(query, attempt + 1); }
    throw err;
  }
  if (!res.ok) {
    if (attempt < 5 && (res.status === 429 || res.status >= 500)) {
      const wait = Number(res.headers.get('retry-after')) * 1000 || attempt * 15000;
      console.warn(`  HTTP ${res.status}, retrying in ${wait / 1000}s`);
      await sleep(wait);
      return sparql(query, attempt + 1);
    }
    throw new Error(`SPARQL HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  try {
    return JSON.parse(text).results.bindings;
  } catch {
    if (attempt < 5) { console.warn('  truncated response (query timeout), retrying'); await sleep(attempt * 10000); return sparql(query, attempt + 1); }
    throw new Error('Wikidata query keeps timing out');
  }
}
const qid = (uri) => uri.slice(uri.lastIndexOf('/') + 1);
const val = (b, k) => b[k]?.value;

console.log('Listing candidate companies…');
// Split into employee-count ranges so each query stays well under the 60 s limit.
const ranges = [[1, 50], [50, 200], [200, 1000], [1000, 5000], [5000, 20000], [20000, 1e9]];
const listQueries = [
  ...ranges.map(([lo, hi]) => `SELECT ?item ?hq ?coord WHERE {
     ?item wdt:P1128 ?e . FILTER(?e >= ${lo} && ?e < ${hi})
     ?item wdt:P452 [] ; wdt:P159 ?hq .
     ?hq wdt:P625 ?coord .
   }`),
  // Items with an employee count but no industry (kept later only if their type is a business).
  ...ranges.map(([lo, hi]) => `SELECT ?item ?hq ?coord WHERE {
     ?item wdt:P1128 ?e . FILTER(?e >= ${lo} && ?e < ${hi})
     ?item wdt:P159 ?hq . ?hq wdt:P625 ?coord .
     FILTER NOT EXISTS { ?item wdt:P452 [] }
   }`),
  // Well-known companies (15+ Wikipedia language editions) that have no employee count.
  `SELECT ?item ?hq ?coord WHERE {
     ?item wdt:P452 [] ; wikibase:sitelinks ?s . FILTER(?s >= 15)
     ?item wdt:P159 ?hq . ?hq wdt:P625 ?coord .
   }`
];
// The candidate list is cached in .cache/ so an interrupted run can resume quickly
// (the daily update deletes it, to find new companies).
const listCache = path.join(root, '.cache', 'wikidata-list.json');
const items = new Map(existsSync(listCache) ? JSON.parse(readFileSync(listCache, 'utf8')).map((x) => [x.id, x]) : []);
if (items.size) console.log('  (using cached list from .cache/wikidata-list.json)');
for (const [n, q] of (items.size ? [] : listQueries).entries()) {
  let rows = [];
  try { rows = await sparql(q); } catch (err) { console.warn(`  part ${n + 1} skipped: ${err.message.slice(0, 120)}`); }
  console.log(`  part ${n + 1}/${listQueries.length}: ${rows.length} rows`);
  for (const b of rows) {
    const id = qid(b.item.value);
    if (items.has(id)) continue;
    const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
    if (!m || !b.coord.value.startsWith('Point')) continue; // skip non-Earth globes
    items.set(id, { id, hq: qid(b.hq.value), lon: +m[1], lat: +m[2] });
  }
  await sleep(1500);
}
console.log(`  ${items.size} items`);
mkdirSync(path.dirname(listCache), { recursive: true });
writeFileSync(listCache, JSON.stringify([...items.values()]));

const ids = [...items.keys()];
const BATCH = 400;
const batches = [];
for (let i = 0; i < ids.length; i += BATCH) batches.push(ids.slice(i, i + BATCH));
const values = (b) => b.map((x) => `wd:${x}`).join(' ');

async function eachBatch(label, makeQuery, onRow) {
  for (const [n, b] of batches.entries()) {
    process.stdout.write(`\r${label}: batch ${n + 1}/${batches.length}   `);
    for (const row of await sparql(makeQuery(values(b)))) onRow(row);
    await sleep(400);
  }
  process.stdout.write('\n');
}

await eachBatch('Labels', (v) => `
  SELECT ?item ?itemLabel ?itemDescription ?countryLabel ?sitelinks WHERE {
    VALUES ?item { ${v} }
    ?item wikibase:sitelinks ?sitelinks .
    OPTIONAL { ?item wdt:P17 ?country . }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,es,fr,de,pt,it,nl,sv,ja,zh,ko,ru". }
  }`, (r) => {
  const it = items.get(qid(r.item.value));
  it.name ??= val(r, 'itemLabel');
  it.description ??= val(r, 'itemDescription');
  it.country ??= val(r, 'countryLabel');
  it.sitelinks = +val(r, 'sitelinks');
});

// Headquarters labels and countries.
const hqIds = [...new Set([...items.values()].map((i) => i.hq))];
const hqInfo = {};
for (let i = 0; i < hqIds.length; i += 400) {
  process.stdout.write(`\rHQ labels: ${i}/${hqIds.length}   `);
  const rows = await sparql(`SELECT ?hq ?hqLabel ?cLabel WHERE { VALUES ?hq { ${hqIds.slice(i, i + 400).map((x) => `wd:${x}`).join(' ')} }
    OPTIONAL { ?hq wdt:P17 ?c . }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,es,fr,de,pt,it,nl,sv,ja,zh,ko,ru". } }`);
  for (const r of rows) hqInfo[qid(r.hq.value)] ??= { city: val(r, 'hqLabel'), country: val(r, 'cLabel') };
  await sleep(400);
}
process.stdout.write('\n');
for (const it of items.values()) {
  const h = hqInfo[it.hq] || {};
  it.city = h.city;
  it.country ??= h.country;
}

await eachBatch('Details', (v) => `
  SELECT ?item ?inception ?website ?parent ?exchange ?type ?dissolved WHERE {
    VALUES ?item { ${v} }
    { ?item wdt:P571 ?inception . } UNION { ?item wdt:P856 ?website . } UNION
    { ?item wdt:P749 ?parent . } UNION { ?item wdt:P414 ?exchange . } UNION { ?item wdt:P31 ?type . } UNION { ?item wdt:P576 ?dissolved . }
  }`, (r) => {
  const it = items.get(qid(r.item.value));
  const inc = val(r, 'inception');
  if (inc) {
    const y = parseInt(inc.replace(/^\+/, ''), 10);
    if (Number.isFinite(y) && y > 1000 && (!it.founded || y < it.founded)) it.founded = y;
  }
  const w = val(r, 'website');
  // Several websites (often regional ones): prefer https, then the shortest (apple.com over apple.com.cn).
  const better = (a, b) => (a.startsWith('https:') !== b.startsWith('https:') ? a.startsWith('https:') : a.length < b.length);
  if (w && (!it.website || better(w, it.website))) it.website = w;
  if (r.parent) (it.parents ??= []).push(qid(r.parent.value));
  if (r.exchange) it.listed = true;
  if (r.type) (it.types ??= []).push(qid(r.type.value));
  if (r.dissolved) it.dissolved = true;
});

await eachBatch('Employees', (v) => `
  SELECT ?item ?emp ?time ?rank WHERE {
    VALUES ?item { ${v} }
    ?item p:P1128 ?st . ?st ps:P1128 ?emp ; wikibase:rank ?rank .
    OPTIONAL { ?st pq:P585 ?time . }
  }`, (r) => {
  const it = items.get(qid(r.item.value));
  const emp = Math.round(+val(r, 'emp'));
  if (!(emp > 0)) return;
  const year = r.time ? parseInt(val(r, 'time').replace(/^\+/, ''), 10) : null;
  const preferred = val(r, 'rank').endsWith('PreferredRank');
  const cur = it.emp;
  const better = !cur || (preferred && !cur.preferred) ||
    (preferred === cur.preferred && (year ?? 0) > (cur.year ?? 0));
  if (better) it.emp = { n: emp, year, preferred };
});

await eachBatch('Industries', (v) => `
  SELECT ?item ?industryLabel WHERE {
    VALUES ?item { ${v} }
    ?item wdt:P452 ?industry .
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  }`, (r) => {
  const it = items.get(qid(r.item.value));
  const l = val(r, 'industryLabel');
  if (l && !/^Q\d+$/.test(l)) (it.industries ??= []).includes(l) || it.industries.push(l);
});

// Labels of instance-of classes (used to drop universities, clubs, agencies…).
const typeIds = [...new Set([...items.values()].flatMap((i) => i.types ?? []))];
const typeLabels = {};
for (let i = 0; i < typeIds.length; i += 400) {
  const rows = await sparql(`SELECT ?t ?tLabel WHERE { VALUES ?t { ${typeIds.slice(i, i + 400).map((x) => `wd:${x}`).join(' ')} }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`);
  for (const r of rows) typeLabels[qid(r.t.value)] = val(r, 'tLabel');
  await sleep(400);
}

mkdirSync(path.join(root, 'data'), { recursive: true });
for (const [id, it] of items) if (it.dissolved) items.delete(id);
const out = { fetched: new Date().toISOString().slice(0, 10), source: 'Wikidata (CC0)', typeLabels, items: [...items.values()] };
writeFileSync(path.join(root, 'data', 'wikidata-raw.json'), JSON.stringify(out));
console.log(`Saved ${out.items.length} items to data/wikidata-raw.json`);
