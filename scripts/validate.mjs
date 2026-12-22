// Validates the data:
// 1. the hand-checked rows in src/companies.src.js: required fields, size vs employees, parent links,
//    coverage, and that each HQ lies inside its country (Natural Earth 1:50m);
// 2. the full processed dataset in data/companies.json (Wikidata + hand-checked rows);
// 3. data/movies.json and data/people.json (checks in scripts/pages.mjs).
import { existsSync, readFileSync } from 'node:fs';
import { loadCompanies, validate, validateDataset } from './data-lib.mjs';
import { PAGES } from './pages.mjs';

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
  const items = JSON.parse(readFileSync(file, 'utf8'))[page.listKey];
  report(`${page.navName} (${items.length})`, page.validate(items));
}
if (failed) process.exit(1);
console.log('Data OK');
