// The pages that scripts/build.mjs makes: one globe map each, sharing src/app.js, plus the home
// page (index.html) that links to them. homeCenter: [lon, lat] the home page's preview globe faces.
import { existsSync } from 'node:fs';
import { validateDataset } from './data-lib.mjs';
import { SECTORS as COMPANY_TYPES } from '../src/kinds/companies.js';
import { SECTORS as GENRES } from '../src/kinds/movies.js';
import { SECTORS as WEALTH } from '../src/kinds/people.js';
import { SECTORS as CAPITAL } from '../src/kinds/live.js';
import { SITE_TYPES } from '../src/kinds/body-sites.js';
import { SIMPLE_MAPS } from './simple-maps.mjs';
import { collectionPages, titleCase } from './collection-pages.mjs';
import { formatValue } from '../src/kinds/simple.js';

const EN = new Intl.NumberFormat('en-US');
import { CATEGORIES } from './collections.mjs';

// Checks shared by the movie and people data (the company data has its own, in data-lib.mjs).
function validateItems(items, types, extra) {
  const errors = [], warnings = [];
  const keys = new Set(types.map((t) => t.key));
  const ids = new Set();
  if (!Array.isArray(items) || !items.length) return { errors: ['no items'], warnings };
  items.forEach((c, i) => {
    const at = `#${i} ${c?.name ?? '?'}`;
    if (!c || typeof c !== 'object') { errors.push(`${at}: not an object`); return; }
    if (typeof c.id !== 'string' || !c.id) errors.push(`${at}: missing id`);
    else if (ids.has(c.id)) errors.push(`${at}: duplicate id ${c.id}`);
    ids.add(c.id);
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 200) errors.push(`${at}: bad name`);
    if (!keys.has(c.sector)) errors.push(`${at}: unknown type ${c.sector}`);
    if (!(Number.isFinite(c.lat) && Math.abs(c.lat) <= 90 && Number.isFinite(c.lon) && Math.abs(c.lon) <= 180)) errors.push(`${at}: bad coordinates`);
    if (typeof c.country !== 'string' || !c.country) errors.push(`${at}: missing country`);
    // English Wikipedia article name (URL path, already percent-encoded): no spaces, query, fragment or leading slash
    // (the page always prefixes https://en.wikipedia.org/wiki/).
    if (c.wiki != null && !/^[^\s?#\\/][^\s?#\\]*$/.test(c.wiki)) errors.push(`${at}: bad wiki article name ${c.wiki}`);
    extra(c, at, errors, warnings);
  });
  return { errors, warnings };
}

// The capitals on the "Day and night + ISS" map, from the Billionaires data: people with no city of
// residence or birth on record are placed at the capital of their country, with the capital's
// coordinates from Wikidata, and the capital's name is the city of another person placed at exactly
// those coordinates. Capitals that cannot be named that way are left out (nothing is made up).
export function liveCapitals(people) {
  const named = new Map();
  for (const p of people) if (p.city && p.placeKind !== 'citizenship') named.set(`${p.lat},${p.lon}`, p.city);
  const out = new Map();
  for (const p of people) {
    if (p.placeKind !== 'citizenship') continue;
    const city = named.get(`${p.lat},${p.lon}`);
    if (!city || out.has(city)) continue;
    out.set(city, { id: `capital-${city.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: city, sector: 'capital', country: p.country, lat: p.lat, lon: p.lon });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const PAGES = [
  {
    key: 'companies', out: 'companies.html', navName: 'Companies', noun: 'companies', group: 'People & business', types: COMPANY_TYPES, homeCenter: [-15, 35], kind: 'src/kinds/companies.js', doc: 'src/kinds/companies.doc.txt',
    data: 'data/companies.json', listKey: 'companies', makeData: 'node scripts/process-data.mjs',
    fields: ['id', 'name', 'sector', 'industry', 'employees', 'employeesYear', 'size', 'city', 'country', 'lat', 'lon',
      'founded', 'ownership', 'website', 'parent', 'description', 'wikipedia', 'checked',
      'value', 'valueYear', 'valueKind', 'revenue', 'revenueYear'],
    dictFields: ['sector', 'industry', 'size', 'city', 'country', 'ownership', 'valueKind'],
    validate: (items) => validateDataset(items),
    text: {
      HOME: 'Companies at their headquarters, coloured by industry and sized by market value.',
      TITLE: 'Map of the World’s Biggest Companies by Headquarters', H1: 'World’s biggest companies',
      DESCRIPTION: 'Thousands of companies on a 3D globe: one glowing bubble per company, coloured by type and sized by value.',
      STAGE_LABEL: 'Globe of companies.', OVERLAY_LABEL: 'Company headquarters on a globe',
      SEARCH_PLACEHOLDER: 'Company name', SEARCH_LABEL: 'Find a company by name',
      TYPES_LABEL: 'Company type', SPONSOR_LABEL: 'Sponsor of the day',
      CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Values in US$, many estimated'
    }
  },
  {
    key: 'movies', out: 'movies.html', navName: 'Movies', noun: 'films', group: 'Culture', types: GENRES, homeCenter: [-85, 28], kind: 'src/kinds/movies.js', doc: 'src/kinds/movies.doc.txt',
    data: 'data/movies.json', listKey: 'movies', makeData: 'node scripts/process-movies.mjs',
    fields: ['id', 'name', 'sector', 'genres', 'status', 'date', 'country', 'countries', 'city', 'lat', 'lon',
      'directors', 'minutes', 'value', 'valueKind', 'boxOfficeYear', 'budget', 'wikipedia', 'wiki',
      'filmed', 'fLat', 'fLon', 'setIn', 'sLat', 'sLon'],
    // lat/lon too: every film from one country shares its film centre.
    // Filming places and settings repeat too (New York City, London, …).
    dictFields: ['sector', 'status', 'country', 'countries', 'city', 'valueKind', 'lat', 'lon', 'filmed', 'fLat', 'fLon', 'setIn', 'sLat', 'sLon'],
    validate: (items) => validateItems(items, GENRES, (c, at, errors) => {
      if (!['released', 'upcoming'].includes(c.status)) errors.push(`${at}: bad status`);
      if (!(c.value > 0)) errors.push(`${at}: missing size value`);
      if (!['box-office', 'budget', 'est-coverage'].includes(c.valueKind)) errors.push(`${at}: bad valueKind`);
      for (const [names, la, lo] of [['filmed', 'fLat', 'fLon'], ['setIn', 'sLat', 'sLon']]) {
        if (c[la] == null && c[lo] == null) { if (c[names] != null) errors.push(`${at}: ${names} without a point`); continue; }
        if (!(Math.abs(c[la]) <= 90 && Math.abs(c[lo]) <= 180)) errors.push(`${at}: bad ${la}/${lo}`);
        if (typeof c[names] !== 'string' || !c[names]) errors.push(`${at}: point without ${names}`);
      }
    }),
    text: {
      HOME: 'Films where their story is set or where they were filmed, coloured by genre and sized by box office.',
      TITLE: 'Movie Map: Where {N} Films Are Set or Filmed', H1: 'Movie map',
      DESCRIPTION: 'Thousands of films, released and upcoming, on a 3D globe where their story is set or where they were filmed, coloured by genre and sized by box office.',
      STAGE_LABEL: 'Globe of films by where they are set or filmed.', OVERLAY_LABEL: 'Films by where they are set or filmed on a globe',
      SEARCH_PLACEHOLDER: 'Movie title', SEARCH_LABEL: 'Find a movie by title',
      TYPES_LABEL: 'Genre', SPONSOR_LABEL: 'Sponsor of the day',
      CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Box office in US$, many estimated'
    }
  },
  {
    key: 'people', out: 'people.html', navName: 'Billionaires', noun: 'billionaires', group: 'People & business', types: WEALTH, homeCenter: [95, 25], kind: 'src/kinds/people.js', doc: 'src/kinds/people.doc.txt',
    data: 'data/people.json', listKey: 'people', makeData: 'node scripts/process-people.mjs',
    fields: ['id', 'name', 'sector', 'description', 'born', 'city', 'country', 'placeKind', 'lat', 'lon',
      'value', 'valueYear', 'occupations', 'sources', 'wikipedia', 'wiki'],
    dictFields: ['sector', 'country', 'city', 'placeKind'],
    validate: (items) => validateItems(items, WEALTH, (c, at, errors) => {
      if (!(c.value > 0)) errors.push(`${at}: missing net worth`);
      if (!['residence', 'birthplace', 'citizenship'].includes(c.placeKind)) errors.push(`${at}: bad placeKind`);
    }),
    text: {
      HOME: 'The world’s billionaires, coloured by source of wealth and sized by reported net worth.',
      TITLE: 'Billionaires Map: Where {N} of the World’s Richest People Live', H1: 'Billionaires map',
      DESCRIPTION: 'The world’s billionaires on a 3D globe: one bubble per person, sized by reported net worth.',
      STAGE_LABEL: 'Globe of billionaires by reported net worth.', OVERLAY_LABEL: 'Billionaires by net worth on a globe',
      SEARCH_PLACEHOLDER: 'Billionaire’s name', SEARCH_LABEL: 'Find a billionaire by name',
      TYPES_LABEL: 'Source of wealth', SPONSOR_LABEL: 'Sponsor of the day',
      CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Reported net worth, US$'
    }
  },
  {
    // Day and night shading (KIND.daylight) and the International Space Station (KIND.satellites).
    key: 'live-earth', out: 'live-earth.html', navName: 'Day and night + ISS', noun: 'capitals', group: 'Space', types: CAPITAL, homeCenter: [10, 20], kind: 'src/kinds/live.js',
    docText: [
      '     DATA: capital cities (from data/people.json, see liveCapitals() in scripts/pages.mjs).',
      '     Same format as the other maps: "fields" names the columns, "dicts" holds repeated values.',
      '     The ISS orbit (two-line elements from CelesTrak, data/tle.json) is part of the app script.',
      ''
    ].join('\n'),
    data: 'data/people.json', listKey: 'people', derive: liveCapitals, makeData: 'node scripts/process-people.mjs',
    // The TLE is refreshed by the daily update (scripts/update.mjs runs scripts/fetch-tle.mjs).
    extraData: ['data/tle.json'],
    fields: ['id', 'name', 'sector', 'country', 'lat', 'lon'],
    dictFields: ['sector', 'country'],
    validate: (items) => validateItems(items, CAPITAL, () => {}),
    text: {
      HOME: 'Where it is day and night right now, and where the International Space Station is, worked out on your device.',
      TITLE: 'Day and Night Map with the ISS', H1: 'Day and night + ISS',
      DESCRIPTION: 'A 3D globe showing where it is day and night right now, the line between them, and the live position and ground track of the International Space Station.',
      STAGE_LABEL: 'Globe with the night side shaded and the International Space Station.', OVERLAY_LABEL: 'Day and night and the International Space Station on a globe',
      SEARCH_PLACEHOLDER: 'Capital city', SEARCH_LABEL: 'Find a capital city by name',
      TYPES_LABEL: 'Places', SPONSOR_LABEL: 'Sponsor of the day',
      CREDITS: 'Sun: computed on your device · ISS orbit: CelesTrak, SGP4 (satellite.js) · Capitals: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth'
    }
  },
  // The maps defined in src/maps/*.js (scripts/simple-maps.mjs), all built the same way.
  ...SIMPLE_MAPS.map(simplePage),
  // The maps defined in scripts/collections.mjs (pages made by scripts/collection-pages.mjs).
  ...collectionPages(validateItems)
];

// A map's <title> may hold {N}, the number of items on it (filled in by scripts/build.mjs).
export const fillCount = (s, n) => s.replace('{N}', n.toLocaleString('en-US'));

// Groups on the home page, in order.
export const GROUPS = [...new Set(['People & business', 'Culture', 'Places', 'Science', 'Nature', ...CATEGORIES])];

function simplePage(m) {
  const { key, meta, SECTORS, source } = m;
  const title = meta.navName;
  return {
    key, out: `${key}.html`, navName: title, noun: meta.noun, group: meta.group, types: SECTORS, homeCenter: meta.homeCenter,
    kind: m.kindFile, data: `data/${key}.json`, listKey: 'items', makeData: `node scripts/fetch-simple.mjs ${key}`,
    fields: ['id', 'name', 'sector', 'value', 'valueYear', 'year', 'extra', 'description', 'city', 'country', 'countries', 'placeKind', 'lat', 'lon', 'wikipedia', 'wiki'],
    // The list pages show the value the map is sized by (a lake's area, a tower's height).
    seo: m.valueDef ? { valueLabel: m.valueDef.label, rank: m.valueDef.unit === 'langs' ? 'Ranked as on the map: by how many Wikipedia languages have an article about it, a measure of how widely known it is.' : undefined, value: (c) => [formatValue(m.valueDef.unit, c.value, EN), c.valueYear ? String(c.valueYear) : null] } : undefined,
    dictFields: ['sector', 'country', 'city', 'placeKind', 'extra'],
    docText: [
      `     ${title.toUpperCase()} DATA (made by scripts/fetch-simple.mjs from src/maps/${key}.js)`,
      `     ${meta.text.DESCRIPTION} Nothing is estimated.`,
      '       id              Wikidata id (Q…)',
      `       sector          ${meta.text.TYPES_LABEL.toLowerCase()}: ${SECTORS.map((s) => s.key).join(', ')}`,
      `       value           the size value (${source.value.kind === 'sitelinks' ? 'number of Wikipedia languages' : source.value.kind === 'awards' ? 'number of Nobel Prizes' : `Wikidata ${source.value.prop}`}); valueYear its year when recorded`,
      '       year, extra     a year and one more fact, where the map uses them',
      '       city, country, lat, lon   where it is (placeKind: place, or country = their country’s capital)',
      '       countries       every country it is in, when more than one (a lake on a border)',
      '       wikipedia       number of Wikipedia language editions; wiki = English Wikipedia article name',
      ''
    ].join('\n'),
    validate: (items) => validateItems(items, SECTORS, (c, at, errors) => {
      if (!(c.value > 0)) errors.push(`${at}: missing value`);
      if (source.value.min && c.value < source.value.min) errors.push(`${at}: value ${c.value} under the minimum ${source.value.min}`);
      if (!['place', 'country'].includes(c.placeKind)) errors.push(`${at}: bad placeKind`);
    }),
    text: {
      HOME: meta.text.HOME, TITLE: meta.title || `Map of {N} ${titleCase(meta.noun)} Around the World`, H1: meta.h1 || `${title} map`, DESCRIPTION: meta.text.DESCRIPTION,
      STAGE_LABEL: `Globe of ${meta.noun}.`, OVERLAY_LABEL: `${title} on a globe`,
      SEARCH_PLACEHOLDER: meta.text.SEARCH_PLACEHOLDER, SEARCH_LABEL: `Find ${meta.noun} by name`,
      TYPES_LABEL: meta.text.TYPES_LABEL, SPONSOR_LABEL: 'Sponsor of the day', CREDITS: meta.text.CREDITS
    }
  };
}

// Maps of other bodies (page.body: their texture, no Earth borders or country names). There is no
// data for them yet, so they are built as drafts into drafts/ (not deployed, not on the home page,
// not in the sitemap), with no points. Give one a data file and move it into PAGES to publish it.
const bodyPage = (body, Name, credit) => ({
  key: body, out: `drafts/${body}.html`, navName: Name, noun: 'sites', types: SITE_TYPES, homeCenter: [0, 0], kind: `src/kinds/${body}.js`,
  body, draft: true, docText: `     DATA: none yet. Points use planetocentric latitude and east-positive longitude.\n`,
  data: null, fields: ['id', 'name', 'sector', 'country', 'lat', 'lon', 'description', 'wiki'], dictFields: ['sector'],
  validate: (items) => (items.length ? validateItems(items, SITE_TYPES, () => {}) : { errors: [], warnings: [] }),
  text: {
    HOME: `The ${Name}.`, TITLE: `${Name} Map`, H1: `The ${Name} map`,
    DESCRIPTION: `A 3D globe of the ${Name} from NASA imagery.`,
    STAGE_LABEL: `Globe of the ${Name}.`, OVERLAY_LABEL: `The ${Name} on a globe`,
    SEARCH_PLACEHOLDER: 'Place name', SEARCH_LABEL: 'Find a place by name',
    TYPES_LABEL: 'Type', SPONSOR_LABEL: 'Sponsor of the day',
    CREDITS: credit
  }
});
const BODY_PAGES = [
  bodyPage('moon', 'Moon', 'Moon: NASA LRO LROC WAC mosaic (NASA SVS CGI Moon Kit) · Planetocentric coordinates'),
  bodyPage('mars', 'Mars', 'Mars: Viking MDIM 2.1 colour mosaic (NASA/JPL/USGS) · Planetocentric coordinates')
];
// A body with a data file (scripts/fetch-body-sites.mjs: landers, rovers and crewed landings from
// Wikidata, plus its best-known named features) is published like any other map.
const BODY_TEXT = {
  moon: { navName: 'Moon landings', HOME: 'Every landing on the Moon, from Luna and Apollo to Chang’e, on a globe of the Moon, with its best-known craters and seas.' },
  mars: { navName: 'Mars rovers and landers', HOME: 'Every rover and lander on Mars, from Viking to Perseverance, on a globe of Mars, with its best-known volcanoes and craters.' }
};
const hasBodyData = (p) => existsSync(new URL(`../data/${p.key}.json`, import.meta.url));
PAGES.push(...BODY_PAGES.filter(hasBodyData).map((p) => ({
  ...p, out: `${p.key}.html`, draft: false, group: 'Space', navName: BODY_TEXT[p.key].navName, noun: 'sites',
  data: `data/${p.key}.json`, listKey: 'items', makeData: `node scripts/fetch-body-sites.mjs ${p.key}`,
  docText: `     ${p.key.toUpperCase()} DATA (made by scripts/fetch-body-sites.mjs from Wikidata, CC0): landings (landers, rovers,\n     crewed landings) and named features. Planetocentric latitude, east-positive longitude.\n`,
  validate: (items) => validateItems(items, SITE_TYPES, (c, at, errors) => { if (c.country !== p.navName && !['Moon', 'Mars'].includes(c.country)) errors.push(`${at}: bad body`); }),
  text: { ...p.text, HOME: BODY_TEXT[p.key].HOME, TITLE: `${titleCase(BODY_TEXT[p.key].navName)} Map`, H1: `${BODY_TEXT[p.key].navName} map`, DESCRIPTION: BODY_TEXT[p.key].HOME }
})));
export const DRAFT_PAGES = BODY_PAGES.filter((p) => !hasBodyData(p));
