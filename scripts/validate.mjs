// Validates the data:
// 1. the hand-checked rows in src/companies.src.js: required fields, size vs employees, parent links,
//    coverage, and that each HQ lies inside its country (Natural Earth 1:50m);
// 2. the full processed dataset in data/companies.json (Wikidata + hand-checked rows);
// 3. data/movies.json and data/people.json, and the maps made from them (checks in scripts/pages.mjs);
// 4. data/tle.json (the ISS orbit): well-formed TLE lines with good checksums.
import { existsSync, readFileSync } from 'node:fs';
import { loadCompanies, validate, validateDataset } from './data-lib.mjs';
import { PAGES } from './pages.mjs';
import { tleChecksumOk } from './fetch-tle.mjs';

let failed = 0;
const report = (label, { errors, warnings }) => {
  warnings.slice(0, 20).forEach((w) => console.warn('warning:', w));
  if (warnings.length > 20) console.warn(`…and ${warnings.length - 20} more warnings`);
  errors.slice(0, 50).forEach((e) => console.error('error:', e));
  if (errors.length) { console.error(`${label}: ${errors.length} error(s)`); failed += errors.length; }
  else console.log(`${label}: OK`);
};

const curated = validate(loadCompanies(), { geo: true });
report('Hand-checked companies', curated);
console.log(JSON.stringify(curated.stats));

const full = new URL('../data/companies.json', import.meta.url);
if (existsSync(full)) {
  const { companies } = JSON.parse(readFileSync(full, 'utf8'));
  report(`Full dataset (${companies.length} companies)`, validateDataset(companies));
}
for (const page of PAGES.filter((p) => p.key !== 'companies')) {
  const file = new URL(`../${page.data}`, import.meta.url);
  if (!existsSync(file)) { console.error(`${page.data} is missing`); failed++; continue; }
  let items = JSON.parse(readFileSync(file, 'utf8'))[page.listKey];
  if (page.derive) items = page.derive(items);
  report(`${page.navName} (${items.length})`, page.validate(items));
}
const tleFile = new URL('../data/tle.json', import.meta.url);
if (existsSync(tleFile)) {
  const errors = [];
  const { satellites = [], fetched } = JSON.parse(readFileSync(tleFile, 'utf8'));
  if (!satellites.length) errors.push('no satellites');
  for (const s of satellites) {
    for (const [n, l] of [[1, s.tle1], [2, s.tle2]]) {
      if (typeof l !== 'string' || l.length !== 69 || !l.startsWith(`${n} `) || !tleChecksumOk(l)) errors.push(`${s.name}: bad TLE line ${n}: ${l}`);
    }
  }
  const age = (Date.now() - Date.parse(fetched)) / 86400e3;
  report(`ISS orbit (data/tle.json, fetched ${fetched})`, { errors, warnings: age > 14 ? [`the TLE was fetched ${age.toFixed(0)} days ago: run node scripts/fetch-tle.mjs`] : [] });
}
if (failed) process.exit(1);
console.log('Data OK');
