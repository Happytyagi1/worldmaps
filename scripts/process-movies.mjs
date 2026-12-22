// data/movies-raw.json → data/movies.json (see scripts/fetch-movies.mjs).
// Each film is placed where its story is set, else where it was filmed (movie-places.mjs), else at
// the film centre of its country of origin; for co-productions, the one
// with the largest film industry in this data (most films), coloured by its main genre and sized by box office. Without a box
// office: by budget for upcoming films, else by an ESTIMATE from how widely it is covered on
// Wikipedia (the median box office of films with as many language editions); marked as estimates.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { maxUsd, bestUsd, median, notQid } from './money.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(readFileSync(path.join(root, 'data/movies-raw.json'), 'utf8'));
const today = raw.fetched;

// Film centres (city, lat, lon) by country Wikidata id; other countries use their capital.
const HUBS = {
  Q30: ['Los Angeles', 34.05, -118.24], Q145: ['London', 51.507, -0.128], Q142: ['Paris', 48.857, 2.352],
  Q183: ['Berlin', 52.52, 13.405], Q713750: ['Munich', 48.137, 11.575], Q16957: ['Potsdam-Babelsberg', 52.39, 13.12],
  Q38: ['Rome', 41.9, 12.5], Q29: ['Madrid', 40.42, -3.7], Q17: ['Tokyo', 35.68, 139.69], Q668: ['Mumbai', 19.076, 72.878],
  Q148: ['Beijing', 39.904, 116.407], Q8646: ['Hong Kong', 22.32, 114.17], Q884: ['Seoul', 37.566, 126.978],
  Q16: ['Toronto', 43.65, -79.38], Q408: ['Sydney', -33.87, 151.21], Q159: ['Moscow', 55.756, 37.617],
  Q15180: ['Moscow', 55.756, 37.617], Q155: ['Rio de Janeiro', -22.91, -43.17], Q96: ['Mexico City', 19.43, -99.13],
  Q414: ['Buenos Aires', -34.6, -58.38], Q1033: ['Lagos', 6.52, 3.38], Q43: ['Istanbul', 41.01, 28.98],
  Q843: ['Lahore', 31.55, 74.34], Q865: ['Taipei', 25.03, 121.56], Q664: ['Wellington', -41.29, 174.78],
  Q33946: ['Prague', 50.08, 14.43], Q83286: ['Belgrade', 44.82, 20.46]
};
const COUNTRY_NAME = {
  Q148: 'China', Q29999: 'Netherlands', Q55: 'Netherlands', Q15180: 'Soviet Union', Q713750: 'West Germany',
  Q16957: 'East Germany', Q8646: 'Hong Kong', Q865: 'Taiwan', Q30: 'United States', Q145: 'United Kingdom', Q884: 'South Korea'
};
const countryName = (id) => COUNTRY_NAME[id] || raw.countries[id]?.name || null;

// Main genre: the first of these that any of its genres matches.
const GENRE_RULES = [
  ['animation', /^(?!live-action).*(animat|\banime\b|cartoon|stop-motion)/],
  ['documentary', /documentar|docudrama|mockumentary|concert film/],
  ['horror', /horror|slasher|zombie|vampire|supernatural|monster/],
  ['war', /\bwar film|world war|anti-war|military film/],
  ['scifi', /science fiction|sci-fi|fantasy|superhero|cyberpunk|dystopi|space opera|post-apocalyptic|kaiju|tokusatsu/],
  ['action', /action|adventure|martial arts|wuxia|swashbuckler|spy|western|heist/],
  ['war', /biograph|biopic/],
  ['crime', /crime|thriller|mystery|noir|gangster|detective|suspense|police|legal|psychological/],
  ['romance', /roman|melodrama|love/],
  ['war', /historical|history|period|sword-and-sandal|jidaigeki/],
  ['music', /music|dance|concert|opera/],
  ['comedy', /comedy|parody|satir|farce|slapstick|comedic/],
  ['animation', /children|family/],
  ['drama', /drama|coming-of-age|tragedy|social/]
];
const genreKey = (labels) => {
  const ls = labels.map((l) => l.toLowerCase());
  for (const [key, re] of GENRE_RULES) if (ls.some((l) => re.test(l))) return key;
  return 'other';
};
const tidyGenre = (l) => l.replace(/\s+film$/i, '').replace(/\s+movie$/i, '').replace(/^./, (x) => x.toUpperCase());

// Films per country, to pick the main country of co-productions.
const filmsIn = {};
for (const f of raw.films) for (const c of f.countries) filmsIn[c.id] = (filmsIn[c.id] || 0) + 1;

// Filming location / story setting (scripts/movie-places.mjs): the best-known of a film's places
// (most Wikipedia language editions) is where its bubble goes; the card lists up to three.
const r3 = (x) => Math.round(x * 1000) / 1000;
function places(list) {
  const ps = (list || []).filter((p) => notQid(p.name)).sort((a, b) => b.sitelinks - a.sitelinks || a.name.localeCompare(b.name));
  if (!ps.length) return [null, null, null];
  return [[...new Set(ps.map((p) => p.name))].slice(0, 3).join(', '), r3(ps[0].lat), r3(ps[0].lon)];
}

const out = [];
let dropped = { name: 0, place: 0 };
for (const f of raw.films) {
  if (!notQid(f.name)) { dropped.name++; continue; }
  const countries = f.countries.filter((c) => countryName(c.id)).sort((a, b) => (filmsIn[b.id] || 0) - (filmsIn[a.id] || 0));
  const first = countries.find((c) => HUBS[c.id] || (raw.countries[c.id] && raw.countries[c.id].lat != null));
  if (!first) { dropped.place++; continue; }
  const hub = HUBS[first.id];
  const cap = raw.countries[first.id];
  const date = f.dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0] || null;
  const status = date && date > today ? 'upcoming' : 'released';
  const genres = [...new Set(f.genres.map((g) => g.label).filter(notQid).map(tidyGenre))];
  const box = status === 'released' ? maxUsd(f.boxOffice, 1e3, 3.2e9) : null;
  const budget = bestUsd(f.budget, 1e4, 6e8);
  const [filmed, fLat, fLon] = places(f.places?.filming);
  const [setIn, sLat, sLon] = places(f.places?.setting);
  out.push({
    id: f.id,
    name: f.name,
    // Films whose type is animated (or anime) film are animation, whatever their genres.
    sector: f.animated ? 'animation' : genreKey(f.genres.map((g) => g.label).filter(notQid)),
    genres: genres.slice(0, 4).join(', ') || null,
    status,
    date,
    year: date ? Number(date.slice(0, 4)) : null,
    country: countryName(first.id),
    countries: [...new Set(countries.map((c) => countryName(c.id)))].slice(0, 5).join(', '),
    city: hub ? hub[0] : cap.city || countryName(first.id),
    lat: hub ? hub[1] : cap.lat,
    lon: hub ? hub[2] : cap.lon,
    directors: f.directors.map((d) => d.label).filter(notQid).slice(0, 2).join(', ') || null,
    minutes: f.minutes > 20 && f.minutes < 1000 ? f.minutes : null,
    boxOffice: box?.usd ?? null,
    boxOfficeYear: box?.year ?? null,
    budget: budget?.usd ?? null,
    budgetYear: budget?.year ?? null,
    wikipedia: f.sitelinks,
    wiki: f.enwiki && f.enwiki.startsWith('https://en.wikipedia.org/wiki/') ? f.enwiki.slice(30) : null,
    filmed, fLat, fLon, setIn, sLat, sLon
  });
}

// Estimates for films without a box office: the median box office of films with about as many
// Wikipedia language editions (bins of ±15%, at least 25 films per bin).
const known = out.filter((m) => m.boxOffice > 0);
const binOf = (s) => Math.round(Math.log(Math.max(1, s)) / Math.log(1.15));
const byBin = new Map();
for (const m of known) { const b = binOf(m.wikipedia); if (!byBin.has(b)) byBin.set(b, []); byBin.get(b).push(m.boxOffice); }
const estimateFor = (s) => {
  const b0 = binOf(s);
  let vals = [];
  for (let w = 0; w < 10 && vals.length < 25; w++) {
    vals.push(...(byBin.get(b0 - w) || []));
    if (w) vals.push(...(byBin.get(b0 + w) || []));
  }
  return median(vals) || 1e6;
};
let counts = { 'box-office': 0, budget: 0, 'est-coverage': 0 };
for (const m of out) {
  if (m.boxOffice > 0) { m.value = m.boxOffice; m.valueKind = 'box-office'; m.valueYear = m.boxOfficeYear; }
  else if (m.status === 'upcoming' && m.budget > 0) { m.value = m.budget; m.valueKind = 'budget'; m.valueYear = m.budgetYear; }
  else { m.value = Math.round(estimateFor(m.wikipedia)); m.valueKind = 'est-coverage'; m.valueYear = null; }
  counts[m.valueKind]++;
}
out.sort((a, b) => b.value - a.value);
writeFileSync(path.join(root, 'data/movies.json'), JSON.stringify({ generated: today, source: 'Wikidata (CC0)', movies: out }, null, 0));
const by = (k) => Object.entries(out.reduce((o, m) => ((o[m[k]] = (o[m[k]] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify({ movies: out.length, dropped, filmingLocation: out.filter((m) => m.filmed).length, storySetting: out.filter((m) => m.setIn).length, sizes: counts, upcoming: out.filter((m) => m.status === 'upcoming').length, genres: by('sector'), topCountries: by('country').slice(0, 12), top: out.slice(0, 8).map((m) => `${m.name} ${Math.round(m.value / 1e6)}M`) }, null, 1));
