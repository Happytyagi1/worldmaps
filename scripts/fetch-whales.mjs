// Fetches real whale, dolphin and porpoise sightings (order Cetacea) from GBIF
// and writes whales.json for the globe. Usage: node fetch-whales.mjs [out.json]
// Only HUMAN_OBSERVATION records with coordinates, no geospatial issues,
// year 2020..now, licence CC0 1.0 or CC BY 4.0. Spread over countries.
import { writeFile } from 'node:fs/promises';

const OUT = process.argv[2] || new URL('./whales.json', import.meta.url);
const API = 'https://api.gbif.org/v1';
const UA = { 'User-Agent': 'map-data-build/1.0', Accept: 'application/json' };
const TARGET = 3000;          // total items wanted
const MAX_PER_COUNTRY = 220;  // no country above this
const MAX_PER_DATASET_IN_COUNTRY = 0.5; // share of one country's quota one dataset may fill
const PAGE = 300;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    await sleep(300);
    try {
      const res = await fetch(API + path, { headers: UA });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      throw new Error(`HTTP ${res.status} for ${path}`);
    } catch (e) {
      if (attempt >= 4) throw e;
      await sleep(2000 * attempt);
    }
  }
}

const year = new Date().getUTCFullYear();
const BASE = `/occurrence/search?basisOfRecord=HUMAN_OBSERVATION&hasCoordinate=true&hasGeospatialIssue=false&year=2020,${year}&license=CC0_1_0&license=CC_BY_4_0&occurrenceStatus=PRESENT`;

const TYPES = [
  { key: 'baleen', name: 'Baleen whales', short: 'Baleen', color: '#22d3ee' },
  { key: 'sperm', name: 'Sperm whales', short: 'Sperm', color: '#facc15' },
  { key: 'dolphin', name: 'Dolphins and killer whales', short: 'Dolphins', color: '#f97316' },
  { key: 'porpoise', name: 'Porpoises', short: 'Porpoises', color: '#d946ef' },
  { key: 'beaked', name: 'Beaked whales', short: 'Beaked', color: '#84cc16' },
  { key: 'other', name: 'River dolphins and others', short: 'Other', color: '#94a3b8' },
];
const FAMILY = {
  Balaenopteridae: 'baleen', Balaenidae: 'baleen', Eschrichtiidae: 'baleen', Neobalaenidae: 'baleen', Cetotheriidae: 'baleen',
  Physeteridae: 'sperm', Kogiidae: 'sperm',
  Delphinidae: 'dolphin',
  Phocoenidae: 'porpoise',
  Ziphiidae: 'beaked', Hyperoodontidae: 'beaked', // GBIF backbone uses Hyperoodontidae for beaked whales
};

function licence(url) {
  const u = String(url || '').toLowerCase();
  if (u.includes('publicdomain/zero/1.0') || u === 'cc0_1_0') return 'CC0';
  if (u.includes('licenses/by/4.0') || u === 'cc_by_4_0') return 'CC BY 4.0';
  return null; // anything else (BY-NC etc.) is dropped
}

const regionName = new Intl.DisplayNames(['en'], { type: 'region' });
function countryName(code) {
  if (!code || code === 'ZZ' || code === 'XZ') return 'Ocean';
  try { return regionName.of(code) || 'Ocean'; } catch { return 'Ocean'; }
}

// Sentence case for English names ("Humpback Whale" -> "Humpback whale"),
// keeping proper nouns: possessives (Risso's) and place words (Indo-Pacific, Amazon...).
const PROPER = new Set(['atlantic', 'pacific', 'indo-pacific', 'indian', 'arctic', 'antarctic', 'amazon', 'ganges', 'indus', 'irrawaddy',
  'yangtze', 'australian', 'chilean', 'chinese', 'guiana', 'mediterranean', 'burmese', 'baltic', 'japanese', 'arabian', 'hawaiian']);
function sentenceCase(name) {
  const w = name.trim().split(/\s+/);
  return w.map((x, i) => {
    if (i === 0) return x.charAt(0).toUpperCase() + x.slice(1);
    const lo = x.toLowerCase();
    if (/'s?$|’s?$/.test(x) || PROPER.has(lo)) return x;
    if (lo === 'ocean' && PROPER.has((w[i - 1] || '').toLowerCase())) return 'Ocean';
    if ((lo === 'north' || lo === 'south') && PROPER.has((w[i + 1] || '').toLowerCase())) return x;
    return lo;
  }).join(' ');
}

const clip = (s, n) => {
  s = String(s).replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};

function dateOf(r) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(r.eventDate || '');
  if (m) return m[1];
  if (r.year && r.month && r.day) return `${r.year}-${String(r.month).padStart(2, '0')}-${String(r.day).padStart(2, '0')}`;
  return null;
}

// 1. verify Cetacea key
const match = await get('/species/match?name=Cetacea&rank=ORDER');
if (!match || match.rank !== 'ORDER' || match.canonicalName !== 'Cetacea') throw new Error('Cetacea match failed');
const TAXON = match.usageKey;
console.log('Cetacea taxonKey', TAXON);

// 2. counts by country
const facet = await get(`${BASE}&taxonKey=${TAXON}&limit=0&facet=country&facetLimit=300`);
const countries = facet.facets?.[0]?.counts || [];
console.log('total matching', facet.count, 'countries', countries.length);

// 3. quota per country: proportional to sqrt(count), capped, never more than available
function quotas() {
  const w = countries.map((c) => ({ code: c.name, count: c.count, w: Math.sqrt(c.count) }));
  const q = new Map();
  let left = TARGET, open = w.slice();
  while (left > 0 && open.length) {
    const tw = open.reduce((s, c) => s + c.w, 0);
    let given = 0;
    for (const c of open) {
      const cur = q.get(c.code) || 0;
      const cap = Math.min(MAX_PER_COUNTRY, c.count);
      const add = Math.min(cap - cur, Math.max(1, Math.floor((left * c.w) / tw)));
      if (add > 0) { q.set(c.code, cur + add); given += add; }
    }
    left -= given;
    open = open.filter((c) => (q.get(c.code) || 0) < Math.min(MAX_PER_COUNTRY, c.count));
    if (!given) break;
  }
  return q;
}
const quota = quotas();

// 4. fetch pages per country, spread over the result set by offset
const raw = [];
for (const c of countries) {
  const q = quota.get(c.name) || 0;
  if (!q) continue;
  const maxOffset = Math.min(c.count, 100000) - 1;
  const pages = Math.min(Math.ceil((q * 2.5) / PAGE), Math.ceil(c.count / PAGE), 4);
  const offsets = [];
  for (let i = 0; i < pages; i++) {
    const off = pages === 1 ? 0 : Math.floor((i * Math.max(0, maxOffset - PAGE + 1)) / (pages - 1));
    offsets.push(Math.max(0, off));
  }
  const got = [];
  for (const off of [...new Set(offsets)]) {
    const page = await get(`${BASE}&taxonKey=${TAXON}&country=${c.name}&limit=${PAGE}&offset=${off}`);
    for (const r of page?.results || []) got.push(r);
  }
  raw.push({ code: c.name, quota: q, records: got });
  process.stdout.write(`${c.name}:${got.length}/${q} `);
}
console.log();

// 5. filter, dedupe, pick per country with a per-dataset cap (round-robin over datasets)
const seen = new Set();
const ids = new Set();
const picked = [];
for (const { code, quota: q, records } of raw) {
  const byDs = new Map();
  for (const r of records) {
    if (!r.speciesKey || !r.species) continue; // not identified to species
    const lic = licence(r.license);
    if (!lic) continue;
    if (typeof r.decimalLatitude !== 'number' || typeof r.decimalLongitude !== 'number') continue;
    if (r.basisOfRecord && r.basisOfRecord !== 'HUMAN_OBSERVATION') continue;
    const date = dateOf(r);
    if (!date || Number(date.slice(0, 4)) < 2020) continue;
    const lat = Math.round(r.decimalLatitude * 1000) / 1000;
    const lon = Math.round(r.decimalLongitude * 1000) / 1000;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const dk = `${r.speciesKey}|${date}|${lat}|${lon}`;
    if (seen.has(dk) || ids.has(r.key)) continue;
    seen.add(dk); ids.add(r.key);
    const rec = { r, lic, date, lat, lon };
    if (!byDs.has(r.datasetKey)) byDs.set(r.datasetKey, []);
    byDs.get(r.datasetKey).push(rec);
  }
  const dsCap = byDs.size > 1 ? Math.max(1, Math.ceil(q * MAX_PER_DATASET_IN_COUNTRY)) : q;
  const lists = [...byDs.values()];
  const taken = new Map();
  let n = 0;
  for (let round = 0; n < q; round++) {
    let any = false;
    for (let i = 0; i < lists.length && n < q; i++) {
      if (round < lists[i].length && (taken.get(i) || 0) < dsCap) {
        picked.push(lists[i][round]); taken.set(i, (taken.get(i) || 0) + 1); n++; any = true;
      }
    }
    if (!any) break;
  }
  // if the dataset cap left room, fill it from what is left
  if (n < q) {
    for (let i = 0; i < lists.length && n < q; i++) {
      for (const rec of lists[i].slice(taken.get(i) || 0)) { if (n >= q) break; picked.push(rec); n++; }
    }
  }
}
console.log('picked', picked.length);

// 6. vernacular names, family types, dataset titles (looked up once each)
const speciesInfo = new Map();
for (const key of new Set(picked.map((p) => p.r.speciesKey))) {
  const v = await get(`/species/${key}/vernacularNames?limit=300`);
  const eng = (v?.results || []).filter((x) => x.language === 'eng' && x.vernacularName);
  const tally = new Map();
  for (const x of eng) {
    const k = x.vernacularName.trim().toLowerCase();
    const t = tally.get(k) || { n: 0, name: x.vernacularName.trim() };
    t.n++; tally.set(k, t);
  }
  const best = [...tally.values()].sort((a, b) => b.n - a.n)[0];
  speciesInfo.set(key, best ? sentenceCase(best.name) : null);
}
const datasetTitle = new Map();
for (const key of new Set(picked.map((p) => p.r.datasetKey).filter(Boolean))) {
  const d = await get(`/dataset/${key}`);
  datasetTitle.set(key, d?.title || null);
}

// 7. items
const items = picked.map(({ r, lic, date, lat, lon }) => {
  const sci = r.species;
  const sector = FAMILY[r.family] || 'other';
  const recorder = datasetTitle.get(r.datasetKey) || r.datasetName || null;
  const place = r.locality || r.verbatimLocality || null;
  const facts = [['Species', sci], ['Seen', date]];
  if (recorder) facts.push(['Recorded by', clip(recorder, 199)]);
  facts.push(['Licence', lic]);
  return {
    id: `gbif-${r.key}`,
    name: speciesInfo.get(r.speciesKey) || sci,
    sector,
    status: null,
    description: `${sci} seen on ${date}`,
    country: countryName(r.countryCode),
    place: place ? clip(place, 80) : null,
    placeKind: 'own',
    lat, lon,
    value: 1,
    valueKind: 'coverage',
    facts,
    wikipedia: 1,
    wiki: null,
    link: { url: `https://www.gbif.org/occurrence/${r.key}`, text: 'GBIF record ↗' },
  };
});
items.sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

if (items.length < 500) throw new Error(`only ${items.length} items, refusing to write`);
const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'GBIF.org occurrence data (CC0 / CC BY 4.0)',
  sizeMode: 'coverage',
  sizeLabel: null,
  types: TYPES,
  items,
};
await writeFile(OUT, JSON.stringify(out, null, 1) + '\n');
console.log('wrote', items.length, 'items to', String(OUT));
