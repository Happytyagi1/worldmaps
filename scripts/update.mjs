// Daily data update: downloads every map again from Wikidata (new companies, films and
// people included), processes them and rebuilds the pages. Run by .github/workflows/update.yml;
// also works locally: npm run update
//
// Safety: each map is updated on its own. If any step of a map fails, or its new data has far
// fewer entries than before (a Wikidata outage or a broken query, not real change), that map
// keeps its previous data. The workflow then runs every test before anything is committed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PAGES } from './pages.mjs';
import { SIMPLE_KEYS } from './simple-maps.mjs';
import { COLLECTIONS, EXTERNAL } from './collections.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_DROP = 0.05; // refuse an update that loses more than 5% of a map's entries

const STEPS = {
  // Candidate lists are cached for resuming; delete them so new entries are found.
  companies: { fresh: ['.cache/wikidata-list.json'], run: ['scripts/fetch-wikidata.mjs', 'scripts/fetch-finance.mjs', 'scripts/process-data.mjs'] },
  movies: { fresh: ['.cache/movies-list.json'], run: ['scripts/fetch-movies.mjs', 'scripts/process-movies.mjs'] },
  people: { fresh: [], run: ['scripts/fetch-people.mjs', 'scripts/process-people.mjs'] },
  // The maps in src/maps/*.js: one download script for all.
  ...Object.fromEntries(SIMPLE_KEYS.map((k) => [k, { fresh: [], run: [['scripts/fetch-simple.mjs', k]] }])),
  // The maps in scripts/collections.mjs: one Wikidata script for all, and one script per other source.
  ...Object.fromEntries(COLLECTIONS.map((d) => [d.key, { fresh: [], run: [['scripts/fetch-collection.mjs', d.key]] }])),
  ...Object.fromEntries(EXTERNAL.map((d) => [d.key, { fresh: [], run: [[d.script, `data/${d.key}.json`]] }])),
  // The Moon and Mars globes: landing sites and named features from Wikidata.
  moon: { fresh: [], run: [['scripts/fetch-body-sites.mjs', 'moon']] },
  mars: { fresh: [], run: [['scripts/fetch-body-sites.mjs', 'mars']] }
};

const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const summary = [];
for (const page of PAGES) {
  if (only.length && !only.includes(page.key)) continue;
  // Maps made from another map's data (page.derive) have no download of their own.
  if (!STEPS[page.key]) continue;
  const file = path.join(root, page.data);
  const before = existsSync(file) ? readFileSync(file) : null;
  const count = (buf) => (buf ? JSON.parse(buf)[page.listKey].length : 0);
  const n0 = count(before);
  const t0 = Date.now();
  console.log(`\n=== ${page.key}: ${n0} entries now ===`);
  for (const f of STEPS[page.key].fresh) rmSync(path.join(root, f), { force: true });
  let failed = null;
  for (const step of STEPS[page.key].run) {
    const [script, ...args] = [].concat(step);
    console.log(`--- node ${script} ${args.join(' ')}`);
    const r = spawnSync(process.execPath, [script, ...args], { cwd: root, stdio: 'inherit', timeout: 90 * 60e3 });
    if (r.status !== 0) { failed = `${script} failed (${r.error?.message || `exit ${r.status}`})`; break; }
  }
  let n1 = 0;
  if (!failed) {
    try { n1 = count(readFileSync(file)); } catch (err) { failed = `cannot read ${page.data}: ${err.message}`; }
  }
  if (!failed && n1 < n0 * (1 - MAX_DROP)) failed = `only ${n1} entries (was ${n0}): looks like a failed download`;
  if (failed) {
    if (before) writeFileSync(file, before);
    summary.push(`${page.key}: KEPT previous data (${n0}) — ${failed}`);
  } else {
    summary.push(`${page.key}: ${n0} → ${n1} (${n1 >= n0 ? '+' : ''}${n1 - n0}) in ${Math.round((Date.now() - t0) / 60e3)} min`);
  }
}

// The ISS orbit (data/tle.json, for the live-earth map): a fresh TLE every day, else keep the old one.
if (!only.length || only.includes('live-earth')) {
  console.log('\n--- node scripts/fetch-tle.mjs');
  const before = existsSync(path.join(root, 'data/tle.json')) ? readFileSync(path.join(root, 'data/tle.json')) : null;
  const r = spawnSync(process.execPath, ['scripts/fetch-tle.mjs'], { cwd: root, stdio: 'inherit', timeout: 5 * 60e3 });
  if (r.status !== 0 && before) writeFileSync(path.join(root, 'data/tle.json'), before);
  summary.push(`live-earth: ${r.status === 0 ? 'new ISS TLE' : 'KEPT previous ISS TLE (download failed)'}`);
}

// Country populations (data/countries.json, for the per-person facts on the list pages): else keep the old file.
if (!only.length) {
  console.log('\n--- node scripts/fetch-countries.mjs');
  const f = path.join(root, 'data/countries.json');
  const before = existsSync(f) ? readFileSync(f) : null;
  const r = spawnSync(process.execPath, ['scripts/fetch-countries.mjs'], { cwd: root, stdio: 'inherit', timeout: 10 * 60e3 });
  if (r.status !== 0 && before) writeFileSync(f, before);
  summary.push(`countries: ${r.status === 0 ? 'new populations' : 'KEPT previous populations (download failed)'}`);
}

console.log('\n--- build');
const b = spawnSync(process.execPath, ['scripts/build.mjs'], { cwd: root, stdio: 'inherit' });
console.log(`\n${summary.join('\n')}`);
process.exit(b.status === 0 ? 0 : 1);
