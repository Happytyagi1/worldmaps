// One World Bank indicator by country: GDP per person, or the age children start primary school.
// Data: World Bank Open Data API v2 (https://data.worldbank.org, CC BY 4.0).
// Capitals and coordinates: Wikidata, in ONE SPARQL query.
// Usage: node fetch-worldbank.mjs <gdp-per-person|school-age> <output.json>
import { readFile, writeFile } from 'node:fs/promises';

// node fetch-worldbank.mjs <key> <output.json>, or just <output.json> named after the key
// (data/gdp-per-person.json), as scripts/update.mjs calls the scripts of external maps.
const args = process.argv.slice(2);
const [KEY, OUT] = args.length === 1 ? [args[0].replace(/^.*[\\/]/, '').replace(/\.json$/, ''), args[0]] : args;
const UA = 'worldmaps-data-fetch/1.0 (open data globe)';
const LICENCE = 'CC BY 4.0';
const API = 'https://api.worldbank.org/v2';

// When Wikidata lists more than one current capital, use the seat of government people expect.
const CAPITAL_PREF = { ZAF: 'Pretoria', MYS: 'Kuala Lumpur', BOL: 'Sucre', NLD: 'Amsterdam', CHE: 'Bern', CIV: 'Yamoussoukro', LKA: 'Sri Jayawardenepura Kotte' };
// Shorter everyday names where the Wikidata label is formal.
const NAME_FIX = { "People's Republic of China": 'China', 'Kingdom of the Netherlands': 'Netherlands', 'Kingdom of Denmark': 'Denmark' };
const WITH_THE = /^(United |Czech Republic|Philippines|Netherlands|Dominican Republic|Bahamas|Gambia|Central African|Democratic Republic|Republic of the Congo|Maldives|Marshall Islands|Solomon Islands|Comoros|Seychelles|Cayman|Faroe|British Virgin|United States Virgin|Turks|Northern Mariana|Channel Islands|Isle of Man|Bahamas)/;

const usd = x => `US$${Math.round(x).toLocaleString('en-US')}`;

const MAPS = {
  'gdp-per-person': {
    indicator: 'NY.GDP.PCAP.CD',
    prefix: 'gdp',
    sizeMode: 'measured',
    sizeLabel: 'GDP per person in US dollars',
    types: [
      { key: 'over40k', name: 'US$40,000 or more', short: 'US$40k+', color: '#f43f5e', min: 40000 },
      { key: '13to40k', name: 'US$13,000 to US$40,000', short: 'US$13k–40k', color: '#f97316', min: 13000 },
      { key: '4to13k', name: 'US$4,000 to US$13,000', short: 'US$4k–13k', color: '#facc15', min: 4000 },
      { key: '1to4k', name: 'US$1,000 to US$4,000', short: 'US$1k–4k', color: '#84cc16', min: 1000 },
      { key: 'under1k', name: 'Under US$1,000', short: '<US$1k', color: '#22d3ee', min: -Infinity },
    ],
    typeOf(v) { return this.types.find(t => v >= t.min); },
    value: v => Math.round(v),
    valueKind: 'measured',
    description: (inName, v, year) => `GDP per person in ${inName} was ${usd(v)} in ${year}`,
    facts: (v, year) => [['GDP per person', usd(v)], ['Measured in', 'current US dollars'], ['Year', year]],
  },
  'school-age': {
    indicator: 'SE.PRM.AGES',
    prefix: 'schoolage',
    sizeMode: 'coverage',
    sizeLabel: null,
    types: [
      { key: 'age5', name: 'Age 5 or younger', short: '5 or younger', color: '#22d3ee' },
      { key: 'age6', name: 'Age 6', short: '6', color: '#facc15' },
      { key: 'age7', name: 'Age 7 or older', short: '7 or older', color: '#f43f5e' },
    ],
    typeOf(v) { return this.types[v <= 5 ? 0 : v === 6 ? 1 : 2]; },
    value: () => 1,
    valueKind: 'coverage',
    description: (inName, v, year) => `Children in ${inName} start primary school at age ${v} (${year})`,
    facts: (v, year) => [['Starting age', `${v} years old`], ['Stage', 'Primary school (official entrance age)'], ['Year', year]],
  },
};

const M = MAPS[KEY];
if (!M || !OUT) {
  console.error(`Usage: node fetch-worldbank.mjs <${Object.keys(MAPS).join('|')}> <output.json>`);
  process.exit(1);
}

async function get(url, opts = {}) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    if (r.ok) return r;
    if (i === 2 || (r.status !== 429 && r.status < 500)) throw new Error(`${url} -> HTTP ${r.status}`);
    await new Promise(res => setTimeout(res, 5000 * (i + 1)));
  }
}

// Real countries only: the API also lists regions and income groups, whose region id is "NA".
const [, countryList] = await (await get(`${API}/country?format=json&per_page=400`)).json();
const realCountries = new Map(countryList.filter(c => c.region?.id && c.region.id !== 'NA').map(c => [c.id, c]));
if (realCountries.size < 180) throw new Error(`only ${realCountries.size} countries in the World Bank list`);

// mrnev=1: the most recent non-empty value for each country.
const [meta, data] = await (await get(`${API}/country/all/indicator/${M.indicator}?format=json&per_page=20000&mrnev=1`)).json();
if (!Array.isArray(data)) throw new Error(`no data for ${M.indicator}: ${JSON.stringify(meta)}`);
const rows = data.filter(r => realCountries.has(r.countryiso3code) && r.value !== null && Number.isFinite(Number(r.value)));
if (rows.length < 100) throw new Error(`only ${rows.length} country rows for ${M.indicator}`);

const isos = [...new Set(rows.map(r => r.countryiso3code))];
// XKX (Kosovo) is a World Bank code, not an ISO one, so Wikidata has no P298 for it:
// the UNION below matches Kosovo by its Wikidata item (Q1246) instead.
const sparql = `SELECT ?iso ?country ?countryLabel ?capital ?capitalLabel ?rank ?capCoord ?ctyCoord WHERE {
  VALUES ?iso { ${isos.map(c => `"${c}"`).join(' ')} }
  { ?country wdt:P298 ?iso . }
  UNION { VALUES (?country ?iso) { (wd:Q1246 "XKX") } }
  FILTER NOT EXISTS { ?country wdt:P576 ?dissolved }
  OPTIONAL {
    ?country p:P36 ?st . ?st ps:P36 ?capital ; wikibase:rank ?rank .
    FILTER(?rank != wikibase:DeprecatedRank)
    FILTER NOT EXISTS { ?st pq:P582 ?ended }
    OPTIONAL { ?capital wdt:P625 ?capCoord }
  }
  OPTIONAL { ?country wdt:P625 ?ctyCoord }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;
// WORLDBANK_WD_CACHE=<file> reuses a saved Wikidata answer (for local testing without re-querying).
const cache = process.env.WORLDBANK_WD_CACHE;
let wd = cache ? await readFile(cache, 'utf8').then(JSON.parse, () => null) : null;
if (!wd) {
  wd = await (await get('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
    body: new URLSearchParams({ query: sparql }),
  })).json();
  if (cache) await writeFile(cache, JSON.stringify(wd));
}

const point = wkt => {
  const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(wkt || '');
  return m ? { lon: +m[1], lat: +m[2] } : null;
};
const byIso = {};
for (const b of wd.results.bindings) {
  const iso = b.iso.value;
  const cand = {
    country: b.countryLabel?.value,
    capital: b.capitalLabel?.value || null,
    preferred: b.rank?.value?.endsWith('PreferredRank') ? 1 : 0,
    capPt: point(b.capCoord?.value),
    ctyPt: point(b.ctyCoord?.value),
  };
  const score = c => (c.capital && CAPITAL_PREF[iso] === c.capital ? 10 : 0) + (c.capPt ? 4 : 0) + c.preferred * 2 + (c.capital ? 1 : 0);
  if (!byIso[iso] || score(cand) > score(byIso[iso])) byIso[iso] = cand;
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

const items = [];
const missing = [];
for (const r of rows) {
  const iso = r.countryiso3code;
  const wb = realCountries.get(iso);
  const w = byIso[iso];
  const pt = w && (w.capPt || w.ctyPt);
  if (!pt) { missing.push(iso); continue; }
  const country = w.country && !/^Q\d+$/.test(w.country) ? (NAME_FIX[w.country] || w.country) : r.country.value;
  const place = w.capPt ? w.capital : country;
  const v = Number(r.value);
  const year = String(r.date);
  const type = M.typeOf(v);
  const inName = WITH_THE.test(country) ? `the ${country}` : country;
  items.push({
    id: `${M.prefix}-${iso}`,
    name: country,
    sector: type.key,
    status: null,
    description: M.description(inName, v, year),
    country,
    place,
    placeKind: 'capital',
    lat: round(pt.lat, 4),
    lon: round(pt.lon, 4),
    value: M.value(v),
    valueKind: M.valueKind,
    facts: M.facts(v, year),
    wikipedia: 1,
    wiki: null,
    link: { url: `https://data.worldbank.org/indicator/${M.indicator}?locations=${wb.iso2Code}`, text: 'World Bank ↗' },
  });
}
if (missing.length) console.warn('No coordinates for:', missing.join(', '));
for (const it of items) for (const [, t] of it.facts) if (t.length >= 200) throw new Error(`fact too long in ${it.id}`);
items.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: `World Bank Open Data, ${M.indicator} (${LICENCE})`,
  sizeMode: M.sizeMode,
  sizeLabel: M.sizeLabel,
  types: M.types.map(({ key, name, short, color }) => ({ key, name, short, color })),
  items,
};
await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
const years = rows.reduce((m, r) => ((m[r.date] = (m[r.date] || 0) + 1), m), {});
console.log(`${KEY} (${M.indicator}): ${items.length} items (${rows.length} country rows, ${missing.length} without coordinates) -> ${OUT}`);
console.log('  years:', Object.entries(years).sort().map(([y, n]) => `${y}:${n}`).join(' '));
for (const t of M.types) console.log(`  ${t.key}: ${items.filter(i => i.sector === t.key).length}`);
