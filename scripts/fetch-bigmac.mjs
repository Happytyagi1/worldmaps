// Big Mac prices by country, from The Economist's Big Mac index.
// Data: https://github.com/TheEconomist/big-mac-data (data CC BY 4.0, code MIT).
// Capitals and coordinates: Wikidata, in ONE SPARQL query.
// Usage: node fetch-bigmac.mjs [output.json]   (default: bigmac.json next to this script)
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'bigmac.json');
const CSV_URL = 'https://raw.githubusercontent.com/TheEconomist/big-mac-data/master/output-data/big-mac-raw-index.csv';
const UA = 'worldmaps-data-fetch/1.0 (open data globe)';
const LICENCE = 'CC BY 4.0';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// When Wikidata lists more than one current capital, use the seat of government people expect.
const CAPITAL_PREF = { ZAF: 'Pretoria', MYS: 'Kuala Lumpur', BOL: 'Sucre', NLD: 'Amsterdam', CHE: 'Bern' };
// Names that read better with "the" in a sentence.
// Shorter everyday names where the Wikidata label is formal.
const NAME_FIX = { "People's Republic of China": 'China' };
const WITH_THE = /^(United |Czech Republic|Philippines|Netherlands|Euro area|Dominican Republic|Bahamas)/;

const TYPES = [
  { key: 'over6', name: 'US$6 or more', short: 'US$6+', color: '#f43f5e', min: 6 },
  { key: '5to6', name: 'US$5 to US$6', short: 'US$5–6', color: '#f97316', min: 5 },
  { key: '4to5', name: 'US$4 to US$5', short: 'US$4–5', color: '#facc15', min: 4 },
  { key: '3to4', name: 'US$3 to US$4', short: 'US$3–4', color: '#84cc16', min: 3 },
  { key: 'under3', name: 'Under US$3', short: '<US$3', color: '#22d3ee', min: -Infinity },
];

async function get(url, opts = {}) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
    if (r.ok) return r;
    if (i === 2 || (r.status !== 429 && r.status < 500)) throw new Error(`${url} -> HTTP ${r.status}`);
    await new Promise(res => setTimeout(res, 5000 * (i + 1)));
  }
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines[0].split(',');
  return lines.slice(1).map(line => {
    // simple CSV with optional double-quoted fields
    const cells = []; let cur = '', q = false;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === ',' && !q) { cells.push(cur); cur = ''; }
      else cur += ch;
    }
    cells.push(cur);
    return Object.fromEntries(head.map((h, i) => [h, cells[i]]));
  });
}

const csv = parseCsv(await (await get(CSV_URL)).text());
const latest = csv.reduce((m, r) => (r.date > m ? r.date : m), '');
const rows = csv.filter(r => r.date === latest);
if (rows.length < 20) throw new Error(`only ${rows.length} rows for ${latest}`);
const [yy, mm] = latest.split('-').map(Number);
const monthYear = `${MONTHS[mm - 1]} ${yy}`;

// One Wikidata query for every ISO code in the file (plus BEL, for the euro area at Brussels).
const isos = [...new Set(rows.map(r => r.iso_a3).filter(c => c !== 'EUZ').concat('BEL'))];
const sparql = `SELECT ?iso ?country ?countryLabel ?capital ?capitalLabel ?rank ?capCoord ?ctyCoord WHERE {
  VALUES ?iso { ${isos.map(c => `"${c}"`).join(' ')} }
  ?country wdt:P298 ?iso .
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
// BIGMAC_WD_CACHE=<file> reuses a saved Wikidata answer (for local testing without re-querying).
const cache = process.env.BIGMAC_WD_CACHE;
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
const usd = x => `US$${x.toFixed(2)}`;
const fmtLocal = x => x.toLocaleString('en-US', { maximumFractionDigits: 2 });

const items = [];
const missing = [];
for (const r of rows) {
  const iso = r.iso_a3;
  const isEuro = iso === 'EUZ';
  const w = byIso[isEuro ? 'BEL' : iso];
  const pt = w && (w.capPt || w.ctyPt);
  if (!pt) { missing.push(iso); continue; }
  const country = isEuro ? 'Euro area' : (w.country && !/^Q\d+$/.test(w.country) ? (NAME_FIX[w.country] || w.country) : r.name);
  const place = isEuro ? 'Brussels' : (w.capPt ? w.capital : country);
  const dollar = Number(r.dollar_price);
  const idx = Number(r.USD);
  const pct = Math.round(idx * 100);
  const against = iso === 'USA' ? '0% (the US)'
    : pct > 0 ? `+${pct}% overvalued`
    : pct < 0 ? `\u2212${Math.abs(pct)}% undervalued`
    : '0% (about the same as the US)';
  const type = TYPES.find(t => round(dollar, 2) >= t.min);
  const inName = WITH_THE.test(country) ? `the ${isEuro ? 'euro area' : country}` : country;
  items.push({
    id: `bigmac-${iso}`,
    name: country,
    sector: type.key,
    status: null,
    description: `A Big Mac costs ${usd(dollar)} in ${inName} (${monthYear})`,
    country,
    place,
    placeKind: 'capital',
    lat: round(pt.lat, 4),
    lon: round(pt.lon, 4),
    value: round(dollar, 2),
    valueKind: 'measured',
    facts: [
      ['Price in US$', usd(dollar)],
      ['Local price', `${fmtLocal(Number(r.local_price))} ${r.currency_code}`],
      ['Against the US dollar', against],
      ['Date', monthYear],
    ],
    wikipedia: 1,
    wiki: null,
    link: { url: 'https://github.com/TheEconomist/big-mac-data', text: 'The Economist data \u2197' },
  });
}
if (missing.length) console.warn('No coordinates for:', missing.join(', '));
items.sort((a, b) => b.value - a.value);

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: `The Economist Big Mac index (${LICENCE})`,
  sizeMode: 'measured',
  sizeLabel: 'price in US dollars',
  types: TYPES.map(({ key, name, short, color }) => ({ key, name, short, color })),
  items,
};
await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(`Big Mac index ${latest}: ${items.length} items (${rows.length} rows, ${missing.length} without coordinates) -> ${OUT}`);
for (const t of TYPES) console.log(`  ${t.key}: ${items.filter(i => i.sector === t.key).length}`);
