// Downloads each country's population from Wikidata (CC0) into data/countries.json, for the
// "per million people" facts on the text list pages (scripts/seo.mjs).
// Usage: node scripts/fetch-countries.mjs   (run by the daily update; the old file stays on failure)
// Countries: sovereign states (Q3624078) that still exist, with their current (best-rank)
// population (P1082). Names as the maps write them (prettyCountry).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sparql, qid } from './wd.mjs';
import { prettyCountry } from './sectors.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Best-rank (wdt:) populations only: the full statement list times out.
const rows = await sparql(`SELECT ?c ?l ?pop WHERE {
  ?c wdt:P31 wd:Q3624078 ; wdt:P1082 ?pop . FILTER NOT EXISTS { ?c wdt:P576 [] }
  ?c rdfs:label ?l FILTER(LANG(?l) = "en")
}`);
const best = new Map();
for (const b of rows) {
  const r = { id: qid(b.c.value), name: prettyCountry(b.l.value), population: Number(b.pop.value) };
  if (!(r.population > 0)) continue;
  const o = best.get(r.name);
  if (!o || r.population > o.population) best.set(r.name, r);
}
const countries = [...best.values()].sort((a, b) => a.name.localeCompare(b.name)).map(({ name, population }) => ({ name, population }));
if (countries.length < 150) { console.error(`Only ${countries.length} countries: not saved`); process.exit(1); }
writeFileSync(path.join(root, 'data/countries.json'), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), source: 'Wikidata (CC0)', countries }, null, 0));
console.log(`Saved ${countries.length} countries; e.g. ${countries.filter((c) => ['China', 'India', 'United States', 'Canada'].includes(c.name)).map((c) => `${c.name} ${c.population}`).join(', ')}`);
