// Filming locations (P915) and story settings (narrative location, P840) of films, from Wikidata.
// Only real places with coordinates, and not whole countries or continents (those say little about
// where a film was made, and would pile every film on one point). Fictional places have no
// coordinates and are left out.
// Usage: node scripts/movie-places.mjs   (updates data/movies-raw.json; then npm run process:movies)
// Also run by scripts/fetch-movies.mjs for films that have no places yet.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sparql, sleep, qid } from './wd.mjs';

const BATCH = 250;

// Two simple queries per batch (one big join times out): the place ids of each film, then
// coordinates, name and kind of each place not seen before.
const placeInfo = new Map();
export async function fetchPlaces(films, { all = false } = {}) {
  const todo = films.filter((f) => all || !f.places);
  for (let i = 0; i < todo.length; i += BATCH) {
    const part = todo.slice(i, i + BATCH);
    process.stdout.write(`\rPlaces: ${Math.min(todo.length, i + BATCH)}/${todo.length}   `);
    const links = await sparql(`SELECT ?f ?p ?place WHERE {
      VALUES ?f { ${part.map((f) => `wd:${f.id}`).join(' ')} }
      { ?f wdt:P915 ?place . BIND("filming" AS ?p) } UNION { ?f wdt:P840 ?place . BIND("setting" AS ?p) }
    }`);
    const fresh = [...new Set(links.map((b) => qid(b.place.value)))].filter((id) => !placeInfo.has(id));
    for (let k = 0; k < fresh.length; k += 300) {
      const ids = fresh.slice(k, k + 300);
      ids.forEach((id) => placeInfo.set(id, null));
      const rows = await sparql(`SELECT ?place ?placeLabel ?coord ?s ?country ?type WHERE {
        VALUES ?place { ${ids.map((id) => `wd:${id}`).join(' ')} }
        ?place wdt:P625 ?coord ; wikibase:sitelinks ?s .
        OPTIONAL { ?place wdt:P297 ?country }
        OPTIONAL { VALUES ?type { wd:Q5107 wd:Q6256 wd:Q3624078 wd:Q9430 wd:Q165 } ?place wdt:P31 ?type }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
      }`);
      for (const b of rows) {
        const id = qid(b.place.value);
        // Countries, continents, oceans and seas: too big to say where a film is.
        if (b.country || b.type) { placeInfo.set(id, false); continue; }
        if (placeInfo.get(id) === false) continue;
        const m = b.coord.value.match(/^Point\(([-\d.eE]+) ([-\d.eE]+)\)$/);
        const name = b.placeLabel?.value;
        if (!m || !name || /^Q\d+$/.test(name)) continue;
        const lon = +m[1], lat = +m[2];
        if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) continue;
        if (!placeInfo.get(id)) placeInfo.set(id, { id, name, lat, lon, sitelinks: Number(b.s.value) });
      }
      await sleep(300);
    }
    const byId = new Map(part.map((f) => [f.id, f]));
    for (const f of part) f.places = { filming: [], setting: [] };
    for (const b of links) {
      const f = byId.get(qid(b.f.value)), p = placeInfo.get(qid(b.place.value));
      if (!f || !p) continue;
      const list = f.places[b.p.value];
      if (!list.some((x) => x.id === p.id)) list.push(p);
    }
    await sleep(300);
  }
  process.stdout.write('\n');
  return todo.length;
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const file = path.join(root, 'data/movies-raw.json');
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const n = await fetchPlaces(raw.films, { all: process.argv.includes('--all') });
  writeFileSync(file, JSON.stringify(raw));
  const has = (k) => raw.films.filter((f) => f.places?.[k]?.length).length;
  console.log(`Updated ${n} films · with a filming location: ${has('filming')} · with a story setting: ${has('setting')}`);
}
