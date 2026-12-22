// Downloads films from Wikidata (CC0) into data/movies-raw.json.
// Usage: node scripts/fetch-movies.mjs   (then node scripts/process-movies.mjs)
// Selection: films (P31 = film, animated film, anime film, animated feature film or silent film; not TV
// films or shorts) with a country of origin and 8+ Wikipedia language editions,
// plus every film with a release date in the future (upcoming), however few articles it has.
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sparql, sleep, qid, fillNames } from './wd.mjs';
import { fetchPlaces } from './movie-places.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// --names: only fill in missing names in the existing raw file (no full download).
if (process.argv.includes('--names')) {
  const file = path.join(root, 'data/movies-raw.json');
  const raw = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'));
  console.log(`Filled ${await fillNames(raw.films)} missing names`);
  (await import('node:fs')).writeFileSync(file, JSON.stringify(raw));
  process.exit(0);
}
const today = new Date().toISOString().slice(0, 10);
const MIN_SITELINKS = 8;
const TYPES = 'VALUES ?type { wd:Q11424 wd:Q202866 wd:Q20650540 wd:Q29168811 wd:Q226730 }';
const ANIMATED = new Set(['Q202866', 'Q20650540', 'Q29168811']);

console.log('Listing films…');
const cache = path.join(root, '.cache', 'movies-list.json');
let ids;
if (existsSync(cache)) {
  ({ ids } = JSON.parse(readFileSync(cache, 'utf8')));
  console.log(`  (using cached list: ${ids.length})`);
} else {
  const set = new Set(), animated = new Set();
  const ranges = [[MIN_SITELINKS, 10], [10, 12], [12, 16], [16, 22], [22, 32], [32, 50], [50, 1000]];
  for (const [lo, hi] of ranges) {
    const rows = await sparql(`SELECT DISTINCT ?f ?type WHERE { ${TYPES} ?f wdt:P31 ?type ; wikibase:sitelinks ?s . FILTER(?s >= ${lo} && ?s < ${hi}) ?f wdt:P495 [] }`);
    rows.forEach((b) => { set.add(qid(b.f.value)); if (ANIMATED.has(qid(b.type.value))) animated.add(qid(b.f.value)); });
    console.log(`  ${lo}–${hi - 1} articles: ${rows.length}`);
    await sleep(1500);
  }
  const up = await sparql(`SELECT DISTINCT ?f ?type WHERE { ${TYPES} ?f wdt:P31 ?type ; wdt:P577 ?d ; wdt:P495 [] . FILTER(?d > "${today}T00:00:00Z"^^xsd:dateTime) }`);
  up.forEach((b) => { set.add(qid(b.f.value)); if (ANIMATED.has(qid(b.type.value))) animated.add(qid(b.f.value)); });
  console.log(`  upcoming: ${up.length}`);
  ids = [...set];
  mkdirSync(path.dirname(cache), { recursive: true });
  writeFileSync(cache, JSON.stringify({ ids, animated: [...animated] }));
}

// Details, in batches; one query per kind of fact keeps each result small. Films already in
// data/movies-raw.json are kept (delete it for a full refresh), so a rerun only fetches new ones.
const rawFile = path.join(root, 'data/movies-raw.json');
const films = existsSync(rawFile) ? Object.fromEntries(JSON.parse(readFileSync(rawFile, 'utf8')).films.filter((f) => ids.includes(f.id)).map((f) => [f.id, f])) : {};
// Films released in the last year, or still to come, are fetched again each run: their box
// office, release date and places are still changing.
const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
for (const f of Object.values(films)) {
  const first = (f.dates || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0];
  if (!first || first >= yearAgo) delete films[f.id];
}
const animatedIds = new Set(JSON.parse(readFileSync(cache, 'utf8')).animated || []);
for (const f of Object.values(films)) f.animated = animatedIds.has(f.id);
const todo = ids.filter((id) => !films[id]);
console.log(`  ${Object.keys(films).length} already downloaded, ${todo.length} to fetch`);
const get = (id) => (films[id] ??= { id, animated: animatedIds.has(id), countries: [], genres: [], directors: [], dates: [], boxOffice: [], budget: [] });
const BATCH = 300;
const amounts = (prop) => `?st ps:${prop} [] ; psv:${prop} ?v ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
  ?v wikibase:quantityAmount ?amount ; wikibase:quantityUnit ?unit . OPTIONAL { ?unit wdt:P498 ?code } OPTIONAL { ?st pq:P585 ?date }`;
for (let i = 0; i < todo.length; i += BATCH) {
  const values = `VALUES ?f { ${todo.slice(i, i + BATCH).map((id) => `wd:${id}`).join(' ')} }`;
  process.stdout.write(`\rDetails: ${Math.min(todo.length, i + BATCH)}/${todo.length}   `);
  const basic = await sparql(`SELECT ?f ?label ?s ?enwiki ?minutes WHERE { ${values}
    ?f wikibase:sitelinks ?s .
    OPTIONAL { ?f rdfs:label ?label FILTER(LANG(?label) = "en") }
    OPTIONAL { ?f rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
    OPTIONAL { ?enwiki schema:about ?f ; schema:isPartOf <https://en.wikipedia.org/> }
    OPTIONAL { ?f wdt:P2047 ?minutes }
  }`);
  for (const b of basic) {
    const f = get(qid(b.f.value));
    f.name ??= b.label?.value;
    f.sitelinks = Number(b.s.value);
    if (b.enwiki) f.enwiki = b.enwiki.value;
    if (b.minutes && !f.minutes) f.minutes = Math.round(Number(b.minutes.value));
  }
  const rel = await sparql(`SELECT ?f ?p ?o ?oLabel ?d WHERE { ${values}
    { ?f wdt:P495 ?o . BIND("country" AS ?p) } UNION { ?f wdt:P136 ?o . BIND("genre" AS ?p) }
    UNION { ?f wdt:P57 ?o . BIND("director" AS ?p) } UNION { ?f wdt:P577 ?d . BIND("date" AS ?p) }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  }`);
  for (const b of rel) {
    const f = get(qid(b.f.value));
    const p = b.p.value;
    if (p === 'date') { if (b.d && /^\d{4}/.test(b.d.value)) f.dates.push(b.d.value.slice(0, 10)); continue; }
    const o = { id: qid(b.o.value), label: b.oLabel?.value };
    const list = p === 'country' ? f.countries : p === 'genre' ? f.genres : f.directors;
    if (!list.some((x) => x.id === o.id)) list.push(o);
  }
  for (const [prop, key] of [['P2142', 'boxOffice'], ['P2130', 'budget']]) {
    const rows = await sparql(`SELECT ?f ?amount ?code ?date ?rank WHERE { ${values} ?f p:${prop} ?st . ${amounts(prop)} }`);
    for (const b of rows) {
      const amount = Number(b.amount.value);
      if (!(amount > 0)) continue;
      get(qid(b.f.value))[key].push({ amount, code: b.code?.value || null, year: b.date ? Number(b.date.value.slice(0, 4)) : null, preferred: b.rank.value.endsWith('PreferredRank') });
    }
  }
  await sleep(600);
}

await fetchPlaces(Object.values(films)); // filming locations and story settings, for films without them
console.log(`\n  filled ${await fillNames(Object.values(films))} names from language-neutral labels`);
// Where each country's films are placed: its main film city if listed here, else its capital.
console.log('\nCountry locations…');
const countryIds = [...new Set(Object.values(films).flatMap((f) => f.countries.map((c) => c.id)))];
const capitals = {};
for (let i = 0; i < countryIds.length; i += 300) {
  const rows = await sparql(`SELECT ?c ?cLabel ?capLabel ?coord WHERE {
    VALUES ?c { ${countryIds.slice(i, i + 300).map((id) => `wd:${id}`).join(' ')} }
    OPTIONAL { ?c wdt:P36 ?cap . ?cap wdt:P625 ?coord }
    OPTIONAL { ?c wdt:P625 ?own }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  }`);
  for (const b of rows) {
    const m = b.coord?.value.match(/Point\(([-\d.eE]+) ([-\d.eE]+)\)/);
    const id = qid(b.c.value);
    if (!capitals[id] && m) capitals[id] = { name: b.cLabel?.value, city: b.capLabel?.value, lon: +m[1], lat: +m[2] };
    else if (!capitals[id]) capitals[id] = { name: b.cLabel?.value, city: null, lon: null, lat: null };
  }
  await sleep(600);
}

writeFileSync(path.join(root, 'data/movies-raw.json'), JSON.stringify({ fetched: today, source: 'Wikidata (CC0)', films: Object.values(films), countries: capitals }));
console.log(`Saved ${Object.keys(films).length} films and ${Object.keys(capitals).length} countries to data/movies-raw.json`);
