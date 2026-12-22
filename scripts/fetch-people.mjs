// Downloads living people with a reported net worth from Wikidata (CC0) into data/people-raw.json.
// Usage: node scripts/fetch-people.mjs   (then node scripts/process-people.mjs)
// Selection: humans with a net worth (P2218) and no date of death. Nobody's net worth is estimated.
// Location, city level only: residence (P551) when it is a town, city or country; otherwise the
// place of birth (P19); otherwise the capital of their country of citizenship (P27).
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sparql, sleep, qid, fillNames } from './wd.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// --names: only fill in missing names in the existing raw file (no full download).
if (process.argv.includes('--names')) {
  const file = path.join(root, 'data/people-raw.json');
  const raw = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8'));
  console.log(`Filled ${await fillNames(raw.people)} missing names`);
  (await import('node:fs')).writeFileSync(file, JSON.stringify(raw));
  process.exit(0);
}
const today = new Date().toISOString().slice(0, 10);
const point = (s) => { const m = s?.match(/Point\(([-\d.eE]+) ([-\d.eE]+)\)/); return m ? { lon: +m[1], lat: +m[2] } : null; };

console.log('Listing people…');
const ids = (await sparql(`SELECT DISTINCT ?p WHERE { ?p wdt:P2218 [] ; wdt:P31 wd:Q5 . FILTER NOT EXISTS { ?p wdt:P570 [] } }`)).map((b) => qid(b.p.value));
console.log(`  ${ids.length}`);

const people = {};
const get = (id) => (people[id] ??= { id, worth: [], residence: [], birthplace: null, citizenship: [], occupations: [], owns: [], founded: [], leads: [] });
const BATCH = 200;
for (let i = 0; i < ids.length; i += BATCH) {
  const values = `VALUES ?p { ${ids.slice(i, i + BATCH).map((id) => `wd:${id}`).join(' ')} }`;
  process.stdout.write(`\rDetails: ${Math.min(ids.length, i + BATCH)}/${ids.length}   `);
  const basic = await sparql(`SELECT ?p ?label ?desc ?s ?enwiki ?born WHERE { ${values}
    ?p wikibase:sitelinks ?s .
    OPTIONAL { ?p rdfs:label ?label FILTER(LANG(?label) = "en") }
    OPTIONAL { ?p schema:description ?desc FILTER(LANG(?desc) = "en") }
    OPTIONAL { ?enwiki schema:about ?p ; schema:isPartOf <https://en.wikipedia.org/> }
    OPTIONAL { ?p wdt:P569 ?born }
  }`);
  for (const b of basic) {
    const p = get(qid(b.p.value));
    p.name ??= b.label?.value;
    p.description ??= b.desc?.value;
    p.sitelinks = Number(b.s.value);
    if (b.enwiki) p.enwiki = b.enwiki.value;
    if (b.born && /^\d{4}/.test(b.born.value)) p.born = Number(b.born.value.slice(0, 4));
  }
  const worth = await sparql(`SELECT ?p ?amount ?code ?date ?rank WHERE { ${values}
    ?p p:P2218 ?st . ?st psv:P2218 ?v ; wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
    ?v wikibase:quantityAmount ?amount ; wikibase:quantityUnit ?unit .
    OPTIONAL { ?unit wdt:P498 ?code } OPTIONAL { ?st pq:P585 ?date }
  }`);
  for (const b of worth) {
    const amount = Number(b.amount.value);
    if (amount > 0) get(qid(b.p.value)).worth.push({ amount, code: b.code?.value || null, year: b.date ? Number(b.date.value.slice(0, 4)) : null, preferred: b.rank.value.endsWith('PreferredRank') });
  }
  // Places: residence, place of birth, capital of the country of citizenship. Whether a residence
  // is a settlement (not a building or estate) is checked afterwards from its types.
  const places = await sparql(`SELECT ?p ?kind ?place ?placeLabel ?coord ?countryLabel WHERE { ${values}
    { ?p wdt:P551 ?place . ?place wdt:P625 ?coord . BIND("residence" AS ?kind) }
    UNION { ?p wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("birth" AS ?kind) }
    UNION { ?p wdt:P27 ?country . ?country wdt:P36 ?place . ?place wdt:P625 ?coord . BIND("citizenship" AS ?kind) }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  }`);
  for (const b of places) {
    const p = get(qid(b.p.value));
    const pt = point(b.coord.value);
    if (!pt) continue;
    const rec = { id: qid(b.place.value), name: b.placeLabel?.value, ...pt };
    if (b.kind.value === 'residence') { if (!p.residence.some((r) => r.id === rec.id)) p.residence.push(rec); }
    else if (b.kind.value === 'birth') p.birthplace ??= rec;
    else if (!p.citizenship.some((r) => r.id === rec.id)) p.citizenship.push({ ...rec, country: b.countryLabel?.value });
  }
  // Country names for each place (for the card), and the citizenship country names.
  const rel = await sparql(`SELECT ?p ?kind ?o ?oLabel ?ind ?indLabel WHERE { ${values}
    { ?p wdt:P106 ?o . BIND("occupation" AS ?kind) }
    UNION { ?p wdt:P1830 ?o . BIND("owns" AS ?kind) OPTIONAL { ?o wdt:P452 ?ind } }
    UNION { ?o wdt:P112 ?p . BIND("founded" AS ?kind) OPTIONAL { ?o wdt:P452 ?ind } }
    UNION { ?o wdt:P488 ?p . ?o wdt:P452 ?ind . BIND("leads" AS ?kind) }
    UNION { ?o wdt:P169 ?p . ?o wdt:P452 ?ind . BIND("leads" AS ?kind) }
    UNION { ?o wdt:P127 ?p . ?o wdt:P452 ?ind . BIND("owns" AS ?kind) }
    UNION { ?p wdt:P27 ?o . BIND("country" AS ?kind) }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
  }`);
  for (const b of rel) {
    const p = get(qid(b.p.value));
    const kind = b.kind.value, id = qid(b.o.value), label = b.oLabel?.value;
    if (kind === 'occupation') { if (!p.occupations.includes(label)) p.occupations.push(label); continue; }
    if (kind === 'country') { (p.countries ??= []).includes(label) || p.countries.push(label); continue; }
    const list = kind === 'owns' ? p.owns : kind === 'leads' ? p.leads : p.founded;
    let o = list.find((x) => x.id === id);
    if (!o) list.push((o = { id, label, industries: [] }));
    if (b.indLabel && !o.industries.includes(b.indLabel.value)) o.industries.push(b.indLabel.value);
  }
  await sleep(700);
}

console.log(`\n  filled ${await fillNames(Object.values(people))} names from language-neutral labels`);
// Keep a residence only if it is a settlement, region or country, never a building or an estate.
const SETTLEMENT = /city|town|village|municipality|borough|county|country|state|province|region|island|commune|district|neighbo|suburb|capital|metropol|settlement|census-designated|unincorporated|community|prefecture|canton|emirate|principality|territory|ward|parish|hamlet|locality/i;
const PRIVATE_PLACE = /estate|house|building|mansion|palace|villa|castle|ranch|farm|apartment|hotel|street|road|tower|residence|manor|château|chateau|yacht|structure|property/i;
const resIds = [...new Set(Object.values(people).flatMap((p) => p.residence.map((r) => r.id)))];
const resTypes = {};
for (let i = 0; i < resIds.length; i += 300) {
  const rows = await sparql(`SELECT ?x ?tLabel WHERE { VALUES ?x { ${resIds.slice(i, i + 300).map((id) => `wd:${id}`).join(' ')} } ?x wdt:P31 ?t . SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`);
  for (const b of rows) (resTypes[qid(b.x.value)] ??= []).push(b.tLabel?.value || '');
  await sleep(500);
}
let droppedResidences = 0;
for (const p of Object.values(people)) {
  const before = p.residence.length;
  p.residence = p.residence.filter((r) => { const t = resTypes[r.id] || []; return t.some((x) => SETTLEMENT.test(x)) && !t.some((x) => PRIVATE_PLACE.test(x)); });
  // Level: 2 = city, town, district…; 1 = state, province, region; 0 = country.
  for (const r of p.residence) {
    const t = (resTypes[r.id] || []).join(' | ');
    r.level = /city|town|village|municipality|commune|ward|district|neighbo|suburb|borough|census-designated|unincorporated|hamlet|locality|capital|metropol|settlement|parish/i.test(t) ? 2 : /\bcountry\b|sovereign state/i.test(t) ? 0 : 1;
  }
  droppedResidences += before - p.residence.length;
}
console.log(`\n  residences kept as places: ${Object.values(people).filter((p) => p.residence.length).length} people; ${droppedResidences} non-settlement residences ignored`);

// Country of each place, for "City, Country" on the card.
const placeIds = [...new Set(Object.values(people).flatMap((p) => [...p.residence, p.birthplace].filter(Boolean).map((x) => x.id)))];
const placeCountry = {};
for (let i = 0; i < placeIds.length; i += 300) {
  const rows = await sparql(`SELECT ?x ?cLabel WHERE { VALUES ?x { ${placeIds.slice(i, i + 300).map((id) => `wd:${id}`).join(' ')} } ?x wdt:P17 ?c . SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". } }`);
  for (const b of rows) placeCountry[qid(b.x.value)] ??= b.cLabel.value;
  await sleep(500);
}
for (const p of Object.values(people)) for (const x of [...p.residence, p.birthplace].filter(Boolean)) x.country = placeCountry[x.id] || null;

mkdirSync(path.join(root, 'data'), { recursive: true });
writeFileSync(path.join(root, 'data/people-raw.json'), JSON.stringify({ fetched: today, source: 'Wikidata (CC0)', people: Object.values(people) }));
console.log(`\nSaved ${Object.keys(people).length} people to data/people-raw.json`);
