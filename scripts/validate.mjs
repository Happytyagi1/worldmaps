// Validates the dataset: required fields, size groups vs employee counts, parent links,
// sector/country coverage, and that each HQ point lies inside its country (Natural Earth 1:50m).
import { loadCompanies, validate } from './data-lib.mjs';

const { errors, warnings, stats } = validate(loadCompanies(), { geo: true });
warnings.forEach((w) => console.warn('warning:', w));
errors.forEach((e) => console.error('error:', e));
console.log(JSON.stringify(stats, null, 2));
if (errors.length) { console.error(`${errors.length} error(s)`); process.exit(1); }
console.log('Data OK');
