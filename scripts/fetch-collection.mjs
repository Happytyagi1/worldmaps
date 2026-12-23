// Downloads one or more "collection" maps (scripts/collections.mjs) from Wikidata (CC0) and writes
// data/<key>.json, ready for the build.
// Usage: node scripts/fetch-collection.mjs craters waterfalls   (no keys: every collection)
//        node scripts/fetch-collection.mjs --probe craters      (counts only, writes nothing)
//        node scripts/fetch-collection.mjs --missing             (only maps with no data file yet)
//
// For each map: 1) the query in its entry gives the items and where they are; 2) names,
// descriptions, Wikipedia articles, classes, countries and facts are added in batches;
// 3) each item gets its type, size and card facts. Every fact is from Wikidata; when a size
// fact is missing, the card says the bubble is shown at a typical size.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { geoBounds, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import { sparql, sleep, qid } from './wd.mjs';
import { COLLECTIONS } from './collections.mjs';
import { USD_PER_UNIT } from './finance.mjs';
import { prettyCountry } from './sectors.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const probe = args.includes('--probe');
const keys = args.filter((a) => !a.startsWith('-'));
const missing = args.includes('--missing');
const defs0 = keys.length ? keys.map((k) => COLLECTIONS.find((d) => d.key === k) || (() => { throw new Error(`No collection "${k}"`); })()) : COLLECTIONS;
const defs = missing ? defs0.filter((d) => !existsSync(path.join(root, `data/${d.key}.json`))) : defs0;
const today = new Date().toISOString().slice(0, 10);
const PAUSE = 800; // between queries, to be gentle with the public endpoint
const BATCH = 200;
const values = (ids) => `VALUES ?item { ${ids.map((id) => `wd:${id}`).join(' ')} }`;
const point = (s) => { const m = /^Point\(([-\d.eE]+) ([-\d.eE]+)\)$/.exec(s || ''); return m ? { lon: +m[1], lat: +m[2] } : null; };
// WDQS writes years in astronomical numbering: 0000 is 1 BC, -0499 is 500 BC.
const yearOf = (s) => { const m = /^(-?)(\d+)-/.exec(s || ''); if (!m) return null; const y = Number(m[2]); return m[1] ? -y : y; };
const notQid = (s) => typeof s === 'string' && s.trim() && !/^Q\d+$/.test(s) && !/^https?:\/\//.test(s);

// Country names as on the other maps.
const COUNTRY_NAME = { "People's Republic of China": 'China', 'Kingdom of the Netherlands': 'Netherlands', 'United States of America': 'United States', 'Kingdom of Denmark': 'Denmark', 'Republic of Ireland': 'Ireland', 'State of Palestine': 'Palestine' };
const countryName = (n) => (n ? prettyCountry(COUNTRY_NAME[n] || n) : null);

// Border polygons (Natural Earth 1:50m), for items with no country on Wikidata.
const t50 = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const shapes = feature(t50, t50.objects.countries).features.filter((f) => f.geometry && f.properties.name).map((f) => ({ f, b: geoBounds(f) }));
function countryAt(lon, lat) {
  for (const { f, b } of shapes) {
    const [[x0, y0], [x1, y1]] = b;
    if (lat < y0 || lat > y1) continue;
    if (x0 <= x1 ? lon < x0 || lon > x1 : lon < x0 && lon > x1) continue;
    if (geoContains(f, [lon, lat])) return countryName(f.properties.name);
  }
  return null;
}

// Continents of the world's countries (cached for a week), for maps coloured by continent.
async function continents() {
  const file = path.join(root, '.cache/continents.json');
  if (existsSync(file)) {
    const c = JSON.parse(readFileSync(file, 'utf8'));
    if (Date.now() - c.at < 7 * 864e5) return c.map;
  }
  const rows = await sparql(`SELECT ?cl ?kl WHERE { VALUES ?t { wd:Q6256 wd:Q3624078 wd:Q15634554 wd:Q46395 wd:Q161243 } ?c wdt:P31 ?t ; wdt:P30 ?k . ?c rdfs:label ?cl FILTER(LANG(?cl)="en") ?k rdfs:label ?kl FILTER(LANG(?kl)="en") }`);
  const map = {};
  for (const b of rows) { const n = countryName(b.cl.value); (map[n] ??= []).includes(b.kl.value) || map[n].push(b.kl.value); }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ at: Date.now(), map }));
  return map;
}
// A rough continent from coordinates: only to choose between the continents of a country that
// spans two (Russia, Turkey, Egypt…), or when the country is not known.
function boxContinent(lat, lon) {
  if (lat < -60) return 'Antarctica';
  if (lon < -25) return lat > 8 || (lat > 7 && lon < -77.5) ? 'North America' : 'South America';
  if ((lon > 110 && lat < -10) || lon > 165 || (lon < -140 && lat < 30)) return 'Oceania';
  if ((lat > 35 && lon < 40) || (lat > 45 && lon < 60)) return 'Europe';
  if (lat <= 37 && lon < 52 && !(lon > 34 && lat > 12) && !(lon > 35 && lat > 29)) return 'Africa';
  return 'Asia';
}

// Display text for a fact value.
const num = (v, d = 0) => v.toLocaleString('en-US', { maximumFractionDigits: d });
const MONEY_UNITS = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million']];
function show(kind, v) {
  switch (kind) {
    case 'len': return v >= 10000 ? `${num(v / 1000, v >= 100000 ? 0 : 1)} km` : v >= 1 ? `${num(v, v < 10 ? 1 : 0)} m` : `${num(v * 100)} cm`;
    case 'area': return v >= 1e6 ? `${num(v / 1e6, v < 1e7 ? 1 : 0)} km²` : `${num(v / 1e4, 1)} hectares`;
    case 'speed': return `${num(v * 3.6)} km/h`;
    case 'mass': return v >= 1000 ? `${num(v / 1000, 1)} tonnes` : `${num(v, 1)} kg`;
    case 'money': { const u = MONEY_UNITS.find(([n]) => v >= n); return u ? `≈ US$${num(v / u[0], 1)} ${u[1]}` : `≈ US$${num(v)}`; }
    case 'year': return v <= 0 ? `${1 - v} BC` : String(v);
    case 'num': return num(v, Number.isInteger(v) ? 0 : 1);
    default: return String(v).slice(0, 160);
  }
}

// Facts query: one UNION branch per fact. Quantities use normalised SI values (psn:) where
// Wikidata can convert the unit (metres, square metres, m/s, kg), money keeps its currency.
function factBranch(f) {
  const bind = `BIND("${f.key}" AS ?k)`;
  const good = '?s wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)';
  if (['len', 'area', 'speed', 'mass'].includes(f.kind)) return `{ ?item p:${f.prop} ?s . ${good} ?s psn:${f.prop}/wikibase:quantityAmount ?v . ${bind} }`;
  // f.of: [qualifier, value], such as participants counted as athletes and not as nations.
  const of = f.of ? `?s pq:${f.of[0]} wd:${f.of[1]} .` : '';
  if (f.kind === 'num') return `{ ?item p:${f.prop} ?s . ${good} ${of} ?s ps:${f.prop} ?v . FILTER(isNumeric(?v)) ${bind} }`;
  if (f.kind === 'money') return `{ ?item p:${f.prop} ?s . ${good} ?s psv:${f.prop} ?q . ?q wikibase:quantityAmount ?v ; wikibase:quantityUnit ?u . OPTIONAL { ?u wdt:P498 ?code } ${bind} }`;
  if (f.kind === 'year' && f.qualifier) return `{ ?item p:${f.prop} ?s . ?s pq:${f.qualifier} ?v . ${bind} }`;
  if (f.kind === 'year') return `{ ?item wdt:${f.prop} ?v . ${bind} }`;
  // f.path: a property path (wdt:P54/wdt:P118, the leagues of a player's clubs); f.only: the items it may reach.
  // Some items carry only a multilingual (mul) label, such as Serie A.
  if (f.kind === 'item' && f.path) return `{ ${f.only ? `VALUES ?o { ${f.only.map((q) => `wd:${q}`).join(' ')} }` : ''} ?item ${f.path} ?o . ?o rdfs:label ?v . FILTER(LANG(?v) IN ("en", "mul")) ${bind} }`;
  if (f.kind === 'item') return `{ ?item wdt:${f.prop} ?o . ?o rdfs:label ?v . FILTER(LANG(?v) = "en") ${bind} }`;
  return `{ ?item wdt:${f.prop} ?v . FILTER(isLiteral(?v)) ${bind} }`;
}

const PROFANE = /\b(fuck|shit|cunt|motherfuck|pedo)/i;
const PK_ORDER = ['own', 'venue', 'hq', 'capital', 'host', 'setting', 'origin', 'birth', 'designer', 'location', 'range', 'founded', 'origin-country'];

async function fetchCollection(def, CONT) {
  const t0 = Date.now();
  // 1. Items and places.
  const rows = await sparql(`SELECT ?item ?coord ?place ?pk ?sl WHERE { ${def.where}
    ?item wikibase:sitelinks ?sl . FILTER(?sl >= ${def.minSl ?? 1}) FILTER(!STRSTARTS(STR(?coord), "<")) }`);
  const cand = new Map();
  for (const b of rows) {
    const id = qid(b.item.value);
    const p = point(b.coord.value);
    if (!/^Q\d+$/.test(id) || !p || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) continue;
    const pk = b.pk?.value || 'own';
    const place = b.place ? qid(b.place.value) : null;
    const c = { pk, place, ...p, rank: PK_ORDER.indexOf(pk) };
    const prev = cand.get(id);
    // Best placement first; among equals the lowest place id, so the output is stable day to day.
    if (!prev) cand.set(id, { id, sl: Number(b.sl.value), at: c });
    else if (c.rank < prev.at.rank || (c.rank === prev.at.rank && Number((c.place || 'Q0').slice(1)) < Number((prev.at.place || 'Q0').slice(1)))) prev.at = c;
  }
  const items = [...cand.values()].sort((a, b) => b.sl - a.sl || Number(a.id.slice(1)) - Number(b.id.slice(1))).slice(0, def.limit ?? 3000);
  console.log(`  ${def.key}: ${cand.size} found${cand.size > items.length ? `, kept the ${items.length} best covered` : ''}`);
  if (probe || !items.length) return { items: [], found: cand.size };
  await sleep(PAUSE);

  const by = new Map(items.map((x) => [x.id, Object.assign(x, { classes: [], facts: {}, names: {} })]));
  const factDef = new Map((def.facts || []).map((f) => [f.key, f]));
  const typeProps = [...new Set(['P31', def.typeProp || 'P31'])];
  for (let i = 0; i < items.length; i += BATCH) {
    const ids = items.slice(i, i + BATCH).map((x) => x.id);
    process.stdout.write(`\r  details ${Math.min(items.length, i + BATCH)}/${items.length}   `);
    const basic = await sparql(`SELECT ?item ?label ?mul ?desc ?enwiki WHERE { ${values(ids)}
      OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "en") }
      OPTIONAL { ?item rdfs:label ?mul FILTER(LANG(?mul) = "mul") }
      OPTIONAL { ?item schema:description ?desc FILTER(LANG(?desc) = "en") }
      OPTIONAL { ?enwiki schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> } }`);
    for (const b of basic) {
      const x = by.get(qid(b.item.value));
      x.name ??= b.label?.value || null;
      x.mul ??= b.mul?.value || null;
      x.desc ??= b.desc?.value || null;
      if (b.enwiki) x.enwiki = b.enwiki.value;
    }
    await sleep(PAUSE);
    const cls = await sparql(`SELECT ?item ?tl WHERE { ${values(ids)} VALUES ?p { ${typeProps.map((p) => `wdt:${p}`).join(' ')} } ?item ?p ?t . ?t rdfs:label ?tl FILTER(LANG(?tl) = "en") }`);
    for (const b of cls) { const x = by.get(qid(b.item.value)); if (!x.classes.includes(b.tl.value)) x.classes.push(b.tl.value); }
    await sleep(PAUSE);
    if (factDef.size) {
      const facts = await sparql(`SELECT ?item ?k ?v ?code WHERE { ${values(ids)} ${[...factDef.values()].map(factBranch).join(' UNION ')} }`);
      for (const b of facts) {
        const x = by.get(qid(b.item.value));
        const f = factDef.get(b.k.value);
        let v = b.v.value;
        if (f.kind === 'year') { v = yearOf(v); if (v == null) continue; }
        else if (f.kind === 'money') { const rate = USD_PER_UNIT[b.code?.value]; if (!rate) continue; v = Number(v) * rate; }
        else if (['len', 'area', 'speed', 'mass', 'num'].includes(f.kind)) v = Number(v);
        else if (!notQid(v)) continue;
        (x.facts[f.key] ??= []).push(v);
      }
      await sleep(PAUSE);
    }
  }
  if (def.count) {
    const counts = await sparql(`SELECT ?item (COUNT(DISTINCT ?race) AS ?n) WHERE { ${def.count.where} } GROUP BY ?item`);
    for (const b of counts) { const x = by.get(qid(b.item.value)); if (x) x.facts[def.count.key] = [Number(b.n.value)]; }
    await sleep(PAUSE);
  }
  // Names and countries of the places, and countries of the items.
  const placeIds = [...new Set(items.flatMap((x) => [x.id, x.at.place].filter(Boolean)))];
  const where = {};
  for (let i = 0; i < placeIds.length; i += 300) {
    const ids = placeIds.slice(i, i + 300);
    const rows2 = await sparql(`SELECT ?item ?l ?cl WHERE { ${values(ids)}
      OPTIONAL { ?item rdfs:label ?l FILTER(LANG(?l) = "en") }
      OPTIONAL { ?item wdt:P17 ?c . ?c rdfs:label ?cl FILTER(LANG(?cl) = "en") } }`);
    for (const b of rows2) {
      const w = (where[qid(b.item.value)] ??= { name: null, countries: [] });
      w.name ??= b.l?.value || null;
      if (b.cl && !w.countries.includes(b.cl.value)) w.countries.push(b.cl.value);
    }
    await sleep(PAUSE);
  }
  process.stdout.write('\n');

  // 2. Each item: type, status, place, facts, size.
  const out = [];
  const dropped = { name: 0 };
  const typeKeys = new Set(def.types.map((t) => t.key));
  for (const x of items) {
    const name = notQid(x.name) ? x.name : notQid(x.mul) ? x.mul : null;
    if (!name) { dropped.name++; continue; }
    // The site carries ads: entries whose very name is profane are left out.
    if (PROFANE.test(name)) continue;
    const f = {};
    for (const [k, list] of Object.entries(x.facts)) {
      const fd = factDef.get(k);
      if (!fd || fd.kind === 'item' || fd.kind === 'text') f[k] = [...new Set(list)].slice(0, 3).join(', ');
      else if (fd.kind === 'year') f[k] = fd.max ? Math.max(...list) : Math.min(...list);
      else f[k] = fd.min ? Math.min(...list) : Math.max(...list);
    }
    Object.assign(f, def.derive?.(f) || {});
    const placeInfo = x.at.place ? where[x.at.place] : null;
    const countryRaw = (where[x.id]?.countries || [])[0] || (placeInfo?.countries || [])[0] || null;
    const country = countryName(countryRaw) || countryAt(x.at.lon, x.at.lat) || (def.key === 'ocean-deeps' ? 'Ocean' : 'Unknown');
    const conts = CONT[country] || [];
    const guess = boxContinent(x.at.lat, x.at.lon);
    const continent = conts.length === 1 ? conts[0] : conts.includes(guess) ? guess : conts[0] || guess;
    const desc = notQid(x.desc) ? x.desc : null;
    // The antipode: the opposite point through the Earth's centre, and the country there, if any.
    const anti = def.antipode ? { lat: -x.at.lat, lon: x.at.lon > 0 ? x.at.lon - 180 : x.at.lon + 180 } : null;
    const antiCountry = anti ? countryAt(anti.lon, anti.lat) : null;
    const info = { classes: x.classes, desc: desc || '', name, f, continent, country, antipode: antiCountry };
    const text = `${x.classes.join(' | ')} | ${desc || ''} | ${name}`.toLowerCase();
    let sector = def.classify ? def.classify(info) : def.types.find((t) => t.re && t.re.test(text))?.key;
    if (!typeKeys.has(sector)) sector = def.types[def.types.length - 1].key;
    let status = null;
    if (def.status) {
      if (def.statusOf) status = def.statusOf(info);
      else {
        const s = `${f.status || ''} ${x.classes.join(' ')}`.toLowerCase();
        status = def.status.options.find((o) => o.re && o.re.test(s))?.key || null;
        if (!status) continue; // an entry must have one of the statuses (e.g. an IUCN category)
      }
    }
    const facts = (def.facts || []).filter((fd) => f[fd.key] != null && f[fd.key] !== '').map((fd) => [fd.label, show(fd.kind, f[fd.key])]);
    if (def.count && f[def.count.key]) facts.unshift([def.count.label, show('num', f[def.count.key])]);
    if (anti) {
      const at = `${Math.abs(anti.lat).toFixed(2)}° ${anti.lat >= 0 ? 'N' : 'S'}, ${Math.abs(anti.lon).toFixed(2)}° ${anti.lon >= 0 ? 'E' : 'W'}`;
      facts.push(['Antipode', `${antiCountry || 'Open ocean'} (${at})`]);
    }
    const placeName = x.at.place && placeInfo?.name && notQid(placeInfo.name) ? placeInfo.name : null;
    out.push({
      id: x.id, name, sector, status, description: desc,
      country, place: placeName, placeKind: x.at.pk,
      lat: Math.round(x.at.lat * 1e4) / 1e4, lon: Math.round(x.at.lon * 1e4) / 1e4,
      measure: def.size && f[def.size.fact] > 0 ? f[def.size.fact] : null,
      facts: facts.length ? facts : null,
      wikipedia: x.sl,
      wiki: x.enwiki?.startsWith('https://en.wikipedia.org/wiki/') ? x.enwiki.slice(30) : null
    });
  }
  // Sizes: the measured fact when at least a quarter of the entries have it (the rest are shown
  // at the median size, and say so); otherwise how widely each is covered on Wikipedia.
  const measured = out.filter((c) => c.measure > 0).map((c) => c.measure).sort((a, b) => a - b);
  const sizeMode = def.size && measured.length >= Math.max(3, out.length * 0.25) ? 'measured' : 'coverage';
  const typical = measured.length ? measured[Math.floor(measured.length / 2)] : 1;
  for (const c of out) {
    if (sizeMode === 'measured') { c.value = c.measure > 0 ? c.measure : typical; c.valueKind = c.measure > 0 ? 'measured' : 'typical'; }
    else { c.value = c.wikipedia; c.valueKind = 'coverage'; }
    delete c.measure;
  }
  out.sort((a, b) => b.value - a.value || a.id.localeCompare(b.id));
  const counts = Object.entries(out.reduce((o, c) => ((o[c.sector] = (o[c.sector] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]);
  console.log(`  ${def.key}: ${out.length} kept (${dropped.name} without a name), size by ${sizeMode === 'measured' ? `${def.size.label} (${measured.length} measured)` : 'Wikipedia coverage'}, ${Math.round((Date.now() - t0) / 1000)} s`);
  console.log(`  types: ${counts.map(([k, n]) => `${k} ${n}`).join(', ')}`);
  console.log(`  top: ${out.slice(0, 6).map((c) => `${c.name} (${c.country})`).join('; ')}`);
  return { items: out, sizeMode, sizeLabel: def.size?.label || null, found: cand.size };
}

const CONT = probe ? {} : await continents();
let failed = 0;
for (const def of defs) {
  console.log(`\n${def.key}`);
  try {
    const r = await fetchCollection(def, CONT);
    if (probe) continue;
    if (!r.items.length) { console.error(`  ${def.key}: nothing found, keeping the previous data`); failed++; continue; }
    mkdirSync(path.join(root, 'data'), { recursive: true });
    writeFileSync(path.join(root, `data/${def.key}.json`), JSON.stringify({ generated: today, source: 'Wikidata (CC0)', sizeMode: r.sizeMode, sizeLabel: r.sizeLabel, items: r.items }));
  } catch (err) {
    console.error(`  ${def.key} failed: ${err.message}`);
    failed++;
  }
  await sleep(PAUSE);
}
process.exit(failed ? 1 : 0);
