// data/people-raw.json → data/people.json (see scripts/fetch-people.mjs).
// Only people with a usable reported net worth of US$10 million or more are kept: nobody's wealth
// is estimated, and small asset declarations (e.g. local officials) are left out.
// Place (city level): residence (a city rather than a region or a whole country when there are
// several), else place of birth, else the capital of their country.
// Source of wealth: from occupations, the industries of companies they own or founded, and the
// Wikidata description, in that order.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { bestUsd, notQid } from './money.mjs';
import { sectorFor } from './sectors.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(readFileSync(path.join(root, 'data/people-raw.json'), 'utf8'));

const COUNTRY_NAME = { "People's Republic of China": 'China', 'Kingdom of the Netherlands': 'Netherlands', 'United States of America': 'United States' };
const country = (n) => (n ? COUNTRY_NAME[n] || n : null);

// Occupation rules (first match wins) before looking at companies.
const OCCUPATION = [
  ['politics', /politician|monarch|\bking\b|\bqueen\b|prince|princess|sultan|emir|sheikh|head of state|president|prime minister|royal|aristocrat|noble/],
  ['sports', /athlete|footballer|football player|basketball|tennis|golfer|racing driver|boxer|cricketer|baseball|ice hockey|cyclist|sportsperson|mixed martial|wrestler|association football|american football/],
  ['media', /actor|actress|singer|musician|rapper|songwriter|film producer|film director|television|presenter|comedian|entertainer|youtuber|media proprietor|record producer|model|dj|disc jockey|screenwriter|writer|author|publisher|journalist/]
];
const COMPANY_TO_WEALTH = { tech: 'tech', finance: 'finance', consumer: 'consumer', food: 'consumer', health: 'health', energy: 'industry', industrial: 'industry', auto: 'industry', materials: 'realestate', media: 'media' };
const DESCRIPTION = [
  ['finance', /investor|hedge fund|banker|financier|private equity|venture capital|fund manager|stockbroker/],
  ['realestate', /real estate|property|developer|construction/],
  ['tech', /software|internet|technology|computer|tech |e-commerce|semiconductor|video game|electronics/],
  ['health', /pharmac|biotech|medical|health/],
  ['industry', /oil|mining|steel|energy|petroleum|chemical|manufactur|industrial|automotive|shipping/],
  ['consumer', /retail|fashion|cosmetic|luxury|supermarket|food|beverage|brewer|consumer/],
  ['media', /media|film|music|television|publishing|newspaper/]
];
function wealthKey(p) {
  const occ = p.occupations.filter(notQid).map((o) => o.toLowerCase());
  const business = occ.some((o) => /business|entrepreneur|executive|investor|industrialist|magnate|founder|chief executive|banker|financier/.test(o));
  // Athletes always; entertainers, politicians and royals unless they are also in business.
  for (const [key, re] of OCCUPATION) if (occ.some((o) => re.test(o)) && (key === 'sports' || !business)) return key;
  const industries = [...p.founded, ...p.leads, ...p.owns].flatMap((o) => o.industries);
  if (industries.length) {
    const k = sectorFor(industries);
    if (k && COMPANY_TO_WEALTH[k]) return COMPANY_TO_WEALTH[k];
  }
  const d = `${p.description || ''} ${occ.join(' ')}`.toLowerCase();
  for (const [key, re] of DESCRIPTION) if (re.test(d)) return key;
  return 'other';
}

const out = [];
const dropped = { worth: 0, underBillion: 0, name: 0, place: 0 };
for (const p of raw.people) {
  if (!notQid(p.name)) { dropped.name++; continue; }
  const worth = bestUsd(p.worth, 1e7, 1e12);
  if (!worth) { dropped.worth++; continue; }
  // The Billionaires map: only people with a reported net worth of at least US$1 billion.
  if (worth.usd < 1e9) { dropped.underBillion++; continue; }
  // The most precise residence; a residence that is a whole country is used only when there is
  // no place of birth in that country.
  const res = p.residence.slice().sort((a, b) => (b.level ?? 2) - (a.level ?? 2))[0];
  const birth = p.birthplace, cit = p.citizenship[0];
  let place = null;
  if (res && res.level !== 0) place = { kind: 'residence', ...res };
  else if (res && birth && birth.country === res.name) place = { kind: 'birthplace', ...birth };
  else if (res) place = { kind: 'country', ...res, country: res.name };
  else if (birth) place = { kind: 'birthplace', ...birth };
  else if (cit) place = { kind: 'citizenship', ...cit };
  if (!place || !Number.isFinite(place.lat)) { dropped.place++; continue; }
  const placeCountry = country(place.country || (p.countries || [])[0]);
  if (!placeCountry) { dropped.place++; continue; }
  const sources = [...new Set([...p.founded, ...p.owns, ...p.leads].map((o) => o.label).filter(notQid))].slice(0, 4);
  out.push({
    id: p.id,
    name: p.name,
    sector: wealthKey(p),
    description: notQid(p.description) ? p.description : null,
    born: p.born && p.born > 1900 ? p.born : null,
    city: place.kind === 'citizenship' || place.kind === 'country' ? null : place.name,
    country: placeCountry,
    placeKind: place.kind === 'country' ? 'residence' : place.kind,
    lat: Math.round(place.lat * 1000) / 1000,
    lon: Math.round(place.lon * 1000) / 1000,
    value: worth.usd,
    valueYear: worth.year,
    occupations: p.occupations.filter(notQid).slice(0, 3).join(', ') || null,
    sources: sources.join(', ') || null,
    wikipedia: p.sitelinks,
    wiki: p.enwiki && p.enwiki.startsWith('https://en.wikipedia.org/wiki/') ? p.enwiki.slice(30) : null
  });
}
out.sort((a, b) => b.value - a.value);
writeFileSync(path.join(root, 'data/people.json'), JSON.stringify({ generated: raw.fetched, source: 'Wikidata (CC0)', people: out }));
const by = (k) => Object.entries(out.reduce((o, m) => ((o[m[k]] = (o[m[k]] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify({ people: out.length, dropped, types: by('sector'), places: by('placeKind'), top: out.slice(0, 12).map((m) => `${m.name} ${Math.round(m.value / 1e9)}B ${m.sector} ${m.city}`) }, null, 1));
