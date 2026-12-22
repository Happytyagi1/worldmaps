// Downloads financial figures from Wikidata (CC0) for the companies in data/companies.json:
// market capitalisation (P2226), total equity / net worth (P2137) and revenue (P2139),
// with their currency (ISO 4217 code) and date. Writes data/finance-raw.json.
// Usage: node scripts/fetch-finance.mjs   (then node scripts/process-data.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENDPOINT = 'https://query.wikidata.org/sparql';
const UA = 'companies-map-build/1.0 (open-source data build script)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sparql(query, attempt = 1) {
  try {
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'User-Agent': UA, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query }),
      signal: AbortSignal.timeout(120000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return JSON.parse(await res.text()).results.bindings;
  } catch (err) {
    if (attempt >= 6) throw err;
    console.warn(`  ${err.message}, retrying`);
    await sleep(attempt * 10000);
    return sparql(query, attempt + 1);
  }
}

const { companies } = JSON.parse(readFileSync(path.join(root, 'data/companies.json'), 'utf8'));
const ids = companies.map((c) => c.id).filter((id) => /^Q\d+$/.test(id));
const KIND = { P2226: 'market', P2137: 'equity', P2139: 'revenue' };
const out = {};
const BATCH = 250;
for (let i = 0; i < ids.length; i += BATCH) {
  const batch = ids.slice(i, i + BATCH);
  process.stdout.write(`\rFinancials: ${Math.min(ids.length, i + BATCH)}/${ids.length}   `);
  const rows = await sparql(`SELECT ?item ?prop ?amount ?code ?date ?rank WHERE {
    VALUES ?item { ${batch.map((id) => `wd:${id}`).join(' ')} }
    VALUES (?prop ?p ?psv) { ("P2226" p:P2226 psv:P2226) ("P2137" p:P2137 psv:P2137) ("P2139" p:P2139 psv:P2139) }
    ?item ?p ?st . ?st ?psv ?v . ?st wikibase:rank ?rank .
    FILTER(?rank != wikibase:DeprecatedRank)
    ?v wikibase:quantityAmount ?amount ; wikibase:quantityUnit ?unit .
    OPTIONAL { ?unit wdt:P498 ?code }
    OPTIONAL { ?st pq:P585 ?date }
  }`);
  for (const b of rows) {
    const id = b.item.value.slice(b.item.value.lastIndexOf('/') + 1);
    const kind = KIND[b.prop.value];
    const rec = { amount: Number(b.amount.value), code: b.code?.value || null, year: b.date ? Number(b.date.value.slice(0, 4)) : null, preferred: b.rank.value.endsWith('PreferredRank') };
    if (!Number.isFinite(rec.amount) || rec.amount <= 0) continue;
    ((out[id] ??= {})[kind] ??= []).push(rec);
  }
  await sleep(800);
}
writeFileSync(path.join(root, 'data/finance-raw.json'), JSON.stringify({ fetched: new Date().toISOString().slice(0, 10), source: 'Wikidata (CC0)', items: out }));
console.log(`\nSaved financials for ${Object.keys(out).length} companies to data/finance-raw.json`);
