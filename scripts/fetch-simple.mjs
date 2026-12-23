// Downloads the data for the maps defined in src/maps/*.js from Wikidata (CC0) into data/<key>.json.
// Usage: node scripts/fetch-simple.mjs lakes [mountains …]   (or "all")
//
// Each map's "source" (in its src/maps/<key>.js) says:
//   list    SPARQL triples that bind ?x to every item to show (and usually filter by its value)
//   place   "self": the item's own coordinates (P625), city = its "located in" (P131), country P17
//           "birth": a person's place of birth (P19); if none, the capital of their country (P27)
//   value   { prop, kind: "si" (normalised to SI units, e.g. m² or m) | "plain" (a number) |
//             "awards" (how many of the types' prizes, P166) | "sitelinks" (Wikipedia languages),
//             scale (multiply, e.g. 1e-6 for m² → km²), min, qualifier (only statements with it),
//             atMost (a value above this is a mistake on Wikidata: the item is left out),
//             since (a value recorded before this year is too old to show: the item is left out) }
//   types   { by: "continent" | "path" (the item's values along a property path, matched against
//             each type's "match" list; a type with match "multiple" takes items matching two or
//             more types) | "century" (of year) | "awards" }
//   year    property for a year (e.g. P571, inception); extra: { path, label }
//   max     keep at most this many (the biggest values); minSitelinks: at least this many
//   allCountries  true: keep every current country it is in (P17) as "countries", when more than
//           one, so a lake on a border is listed under each (country stays the first on record)
//   natural true for lakes, mountains and the like: skip the "is it built and still standing" checks
//   exclude Q-ids to leave out: only for an item Wikidata does not mark as gone (say why)
//           Wikipedia articles (a thin record, e.g. a tower that was only proposed)
// Places (place "self") must exist: not proposed, under construction, on hold, demolished or
// dissolved (P576), and not opening in the future.
// Nothing is estimated: an item without a real value, a place or coordinates is left out.
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { sparql, sleep, qid, fillNames } from './wd.mjs';
import { prettyCountry } from './sectors.mjs';
import { SIMPLE_MAPS } from './simple-maps.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const point = (s) => { const m = s?.match(/Point\(([-\d.eE]+) ([-\d.eE]+)\)/); return m ? { lon: +m[1], lat: +m[2] } : null; };
const BATCH = 250;
const vals = (ids) => `VALUES ?x { ${ids.map((id) => `wd:${id}`).join(' ')} }`;
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

async function inBatches(ids, label, fn) {
  for (let i = 0; i < ids.length; i += BATCH) {
    process.stdout.write(`\r  ${label}: ${Math.min(ids.length, i + BATCH)}/${ids.length}   `);
    await fn(ids.slice(i, i + BATCH));
    await sleep(300);
  }
  process.stdout.write('\n');
}

// Countries on two continents: decide by where the item is.
function pickContinent(conts, lat, lon) {
  const has = (q) => conts.includes(q);
  if (has('Q46') && has('Q48')) return lon < 45 && lat > 41 ? 'Q46' : 'Q48'; // Russia, Turkey, Kazakhstan, Georgia…
  if (has('Q15') && has('Q48')) return lon > 32.3 && lat > 27.7 ? 'Q48' : 'Q15'; // Egypt (Sinai)
  if (has('Q48') && (has('Q55643') || has('Q538') || has('Q3960'))) return lon > 141 ? 'Q55643' : 'Q48'; // Indonesia (Papua)
  if (has('Q49') && has('Q18')) return lat > 8.5 ? 'Q49' : 'Q18'; // Panama, Colombia
  return conts[0];
}

export async function fetchMap(key) {
  const def = SIMPLE_MAPS.find((m) => m.key === key);
  if (!def) throw new Error(`Unknown map "${key}". Known: ${SIMPLE_MAPS.map((m) => m.key).join(', ')}`);
  const { source: src, SECTORS } = def;
  console.log(`\n${key}: listing…`);
  // Places that exist: not proposed, under construction, on hold or demolished, and not opening later.
  const built = src.place === 'self' && !src.natural ? `
    FILTER NOT EXISTS { ?x wdt:P5817 ?state . VALUES ?state { wd:Q12377751 wd:Q811683 wd:Q97317113 wd:Q56556915 } }
    FILTER NOT EXISTS { ?x wdt:P31 ?gone . VALUES ?gone { wd:Q1570262 wd:Q19860854 wd:Q12377751 wd:Q811683 } }
    FILTER NOT EXISTS { ?x wdt:P576 ?end }
    FILTER NOT EXISTS { ?x wdt:P1366 ?successor }
    FILTER NOT EXISTS { ?x wdt:P1619 ?open . FILTER(?open > NOW()) }` : '';
  const ids = [...new Set((await sparql(`SELECT DISTINCT ?x WHERE { ${src.list} ${built} }`)).map((b) => qid(b.x.value)))];
  console.log(`  ${ids.length} candidates`);
  const items = new Map(ids.map((id) => [id, { id, values: [], typeHits: new Set() }]));
  const get = (b) => items.get(qid(b.x.value));

  // 1. Name, description, Wikipedia, place and country.
  await inBatches(ids, 'details', async (batch) => {
    const place = src.place === 'birth'
      ? `OPTIONAL { ?x wdt:P19 ?pl . ?pl wdt:P625 ?coord . OPTIONAL { ?pl rdfs:label ?city FILTER(LANG(?city) = "en") } OPTIONAL { ?pl wdt:P17 ?country } }
         OPTIONAL { ?x wdt:P27 ?cit . ?cit wdt:P36 ?cap . ?cap wdt:P625 ?capCoord }`
      : `?x wdt:P625 ?coord . OPTIONAL { ?x wdt:P17 ?country }
         OPTIONAL { ?x wdt:P131 ?in . ?in rdfs:label ?city FILTER(LANG(?city) = "en") }`;
    const rows = await sparql(`SELECT ?x ?label ?desc ?s ?enwiki ?coord ?city ?country ?cit ?capCoord WHERE { ${vals(batch)}
      ?x wikibase:sitelinks ?s .
      OPTIONAL { ?x rdfs:label ?label FILTER(LANG(?label) = "en") }
      OPTIONAL { ?x schema:description ?desc FILTER(LANG(?desc) = "en") }
      OPTIONAL { ?enwiki schema:about ?x ; schema:isPartOf <https://en.wikipedia.org/> }
      ${place}
    }`);
    for (const b of rows) {
      const it = get(b);
      if (!it) continue;
      it.name ??= b.label?.value;
      it.description ??= b.desc?.value;
      it.sitelinks = Number(b.s.value);
      if (b.enwiki) it.enwiki = b.enwiki.value;
      const p = point(b.coord?.value);
      if (p && !it.point) { it.point = p; it.city = b.city?.value || null; it.countryId = b.country ? qid(b.country.value) : null; it.placeKind = 'place'; }
      if (b.country && src.place === 'self') (it.countryIds ??= new Set()).add(qid(b.country.value));
      const cp = point(b.capCoord?.value);
      if (!it.point && cp && b.cit) { it.capital = cp; it.citizenship = qid(b.cit.value); }
    }
  });
  for (const it of items.values()) {
    if (!it.point && it.capital) { it.point = it.capital; it.countryId = it.citizenship; it.city = null; it.placeKind = 'country'; }
  }

  // 2. The value.
  const v = src.value;
  if (v.kind === 'si' || v.kind === 'plain') {
    const amount = v.kind === 'si' ? `?st psn:${v.prop} [ wikibase:quantityAmount ?a ]` : `?st ps:${v.prop} ?a`;
    await inBatches(ids, 'values', async (batch) => {
      const rows = await sparql(`SELECT ?x ?a ?rank ?date WHERE { ${vals(batch)}
        ?x p:${v.prop} ?st . ${amount} . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
        ${v.qualifier ? `?st pq:${v.qualifier} [] .` : ''}
        OPTIONAL { ?st pq:P585 ?date }
      }`);
      for (const b of rows) {
        const a = Number(b.a.value) * (v.scale || 1);
        if (Number.isFinite(a) && a > 0) get(b)?.values.push({ a, preferred: b.rank.value.endsWith('PreferredRank'), year: b.date ? Number(b.date.value.slice(0, 4)) : null });
      }
    });
  }

  // 3. Types.
  const T = src.types;
  if (T.by === 'path' || T.by === 'awards') {
    const qids = [...new Set(SECTORS.flatMap((s) => (Array.isArray(s.match) ? s.match : [])))];
    const pathExpr = T.by === 'awards' ? 'wdt:P166' : T.path;
    await inBatches(ids, 'types', async (batch) => {
      // Awards: one row per prize statement, so two prizes in one field count as two.
      const rows = T.by === 'awards'
        ? await sparql(`SELECT ?x ?t ?st WHERE { ${vals(batch)} VALUES ?t { ${qids.map((q) => `wd:${q}`).join(' ')} } ?x p:P166 ?st . ?st ps:P166 ?t . }`)
        : await sparql(`SELECT ?x ?t WHERE { ${vals(batch)} VALUES ?t { ${qids.map((q) => `wd:${q}`).join(' ')} } ?x ${pathExpr} ?t . }`);
      for (const b of rows) {
        const it = get(b);
        if (!it) continue;
        it.typeHits.add(qid(b.t.value));
        if (b.st) (it.awards ??= new Set()).add(b.st.value);
      }
    });
  }
  if (src.year) {
    await inBatches(ids, 'years', async (batch) => {
      const rows = await sparql(`SELECT ?x ?d WHERE { ${vals(batch)} ?x wdt:${src.year} ?d . }`);
      for (const b of rows) {
        const m = /^(-?)(\d+)-/.exec(b.d.value);
        if (!m) continue;
        const y = Number(m[2]) * (m[1] ? -1 : 1);
        const it = get(b);
        if (it && (it.year == null || y < it.year)) it.year = y; // the earliest recorded date
      }
    });
  }
  if (src.extra) {
    await inBatches(ids, src.extra.label.toLowerCase(), async (batch) => {
      const rows = await sparql(`SELECT ?x ?l WHERE { ${vals(batch)} ?x ${src.extra.path} ?e . ?e rdfs:label ?l FILTER(LANG(?l) = "en") }`);
      for (const b of rows) { const it = get(b); if (it && !it.extra) it.extra = b.l.value; }
    });
  }

  // 4. Countries: names and continents.
  const countryIds = [...new Set([...items.values()].flatMap((it) => [it.countryId, ...(it.countryIds || [])]).filter(Boolean))];
  const countries = new Map();
  for (let i = 0; i < countryIds.length; i += 300) {
    const rows = await sparql(`SELECT ?x ?l ?c WHERE { ${vals(countryIds.slice(i, i + 300))}
      OPTIONAL { ?x rdfs:label ?l FILTER(LANG(?l) = "en") } OPTIONAL { ?x wdt:P30 ?c } OPTIONAL { ?x wdt:P576 ?gone } }`);
    for (const b of rows) {
      const c = countries.get(qid(b.x.value)) || { name: null, continents: [] };
      if (b.gone) c.gone = true;
      if (b.l) c.name = prettyCountry(b.l.value);
      if (b.c && !c.continents.includes(qid(b.c.value))) c.continents.push(qid(b.c.value));
      countries.set(qid(b.x.value), c);
    }
  }
  const named = [...items.values()];
  console.log(`  names filled in: ${await fillNames(named)}`);

  // 5. Assemble: real value, real place, a type.
  const typeOf = (it) => {
    if (T.by === 'continent') {
      const c = countries.get(it.countryId);
      const q = c?.continents.length ? pickContinent(c.continents, it.point.lat, it.point.lon) : null;
      return SECTORS.find((s) => s.match?.includes(q))?.key || (it.point.lat < -60 ? 'antarctica' : null);
    }
    if (T.by === 'century') {
      if (it.year == null) return null;
      return SECTORS.find((s) => it.year >= s.from && it.year < s.to)?.key || null;
    }
    const hits = SECTORS.filter((s) => Array.isArray(s.match) && s.match.some((q) => it.typeHits.has(q)));
    const multiple = SECTORS.find((s) => s.match === 'multiple');
    if (multiple && hits.length > 1) return multiple.key;
    return hits[0]?.key || SECTORS.find((s) => s.match === 'other')?.key || null;
  };
  const dropped = { place: 0, value: 0, type: 0, name: 0, unbuilt: 0 };
  // Some unbuilt or gone places are marked only in their description ("planned skyscraper in
  // Dubai", "former monument in Kraków").
  const unbuilt = /\b(planned|proposed|under construction|unbuilt|cancell?ed|demolished|never built)\b|^(former|defunct)\b/i;
  const out = [];
  for (const it of items.values()) {
    if (!it.name || /^Q\d+$/.test(it.name)) { dropped.name++; continue; }
    if (src.exclude?.includes(it.id)) { dropped.unbuilt++; continue; }
    if (!it.point || !(Math.abs(it.point.lat) <= 90 && Math.abs(it.point.lon) <= 180)) { dropped.place++; continue; }
    if (src.place === 'self' && unbuilt.test(it.description || '')) { dropped.unbuilt++; continue; }
    if (src.minSitelinks && !(it.sitelinks >= src.minSitelinks)) { dropped.unbuilt++; continue; }
    let value = null, valueYear = null;
    if (v.kind === 'sitelinks') value = it.sitelinks;
    else if (v.kind === 'awards') value = it.awards?.size || 0;
    else if (it.values.length) {
      // Preferred rank first, then the most recent figure, then the biggest.
      const best = it.values.slice().sort((a, b) => (b.preferred - a.preferred) || ((b.year ?? -1e9) - (a.year ?? -1e9)) || (b.a - a.a))[0];
      value = best.a; valueYear = best.year;
    }
    if (!(value > 0) || (v.min && value < v.min) || (v.since && valueYear != null && valueYear < v.since) ||
      (v.atMost && value > v.atMost)) { dropped.value++; continue; }
    const sector = typeOf(it);
    if (!sector) { dropped.type++; continue; }
    out.push({
      id: it.id, name: it.name.trim().slice(0, 200), sector,
      value: v.kind === 'si' ? round(value, value < 10 ? 2 : 0) : value, valueYear,
      year: it.year ?? null, extra: it.extra || null,
      description: it.description && !/^Q\d+$/.test(it.description) ? it.description.slice(0, 300) : null,
      city: it.city && !/^Q\d+$/.test(it.city) ? it.city : null,
      country: countries.get(it.countryId)?.name || (it.point.lat < -60 ? 'Antarctica' : 'Country not recorded'),
      placeKind: it.placeKind,
      // Every country it is in, when more than one (Lake Superior: Canada and the United States).
      ...(src.allCountries ? (() => {
        const all = [...new Set([...(it.countryIds || [])].map((id) => countries.get(id)).filter((c) => c?.name && !c.gone).map((c) => c.name))];
        return all.length > 1 ? { countries: all.sort() } : {};
      })() : {}),
      lat: round(it.point.lat, 3), lon: round(it.point.lon, 3),
      wikipedia: it.sitelinks || 0,
      wiki: it.enwiki?.startsWith('https://en.wikipedia.org/wiki/') ? it.enwiki.slice(30) : null
    });
  }
  out.sort((a, b) => b.value - a.value || b.wikipedia - a.wikipedia);
  const kept = src.max ? out.slice(0, src.max) : out;
  writeFileSync(path.join(root, `data/${key}.json`), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), source: 'Wikidata (CC0)', items: kept }));
  const by = Object.entries(kept.reduce((o, x) => ((o[x.sector] = (o[x.sector] || 0) + 1), o), {}));
  console.log(`  kept ${kept.length} (of ${out.length}); dropped ${JSON.stringify(dropped)}; types ${JSON.stringify(by)}`);
  console.log(`  top: ${kept.slice(0, 6).map((x) => `${x.name} ${x.value}`).join(' · ')}`);
  return kept.length;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const keys = args.includes('all') ? SIMPLE_MAPS.map((m) => m.key) : args;
  if (!keys.length) { console.error('Usage: node scripts/fetch-simple.mjs <map key …|all>'); process.exit(1); }
  // One map failing (Wikidata timing out) must not stop the others; the old file stays as it was.
  const failed = [];
  for (const k of keys) {
    try { await fetchMap(k); } catch (err) { console.error(`  ${k} FAILED: ${err.message.slice(0, 200)}`); failed.push(k); }
  }
  if (failed.length) { console.error(`\nFailed: ${failed.join(', ')}`); process.exit(1); }
}
