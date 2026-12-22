// The pages that scripts/build.mjs makes: one globe map each, sharing src/app.js, plus the home
// page (index.html) that links to them. homeCenter: [lon, lat] the home page's preview globe faces.
import { validateDataset } from './data-lib.mjs';
import { SECTORS as COMPANY_TYPES } from '../src/kinds/companies.js';
import { SECTORS as GENRES } from '../src/kinds/movies.js';
import { SECTORS as WEALTH } from '../src/kinds/people.js';
import { SIMPLE_MAPS } from './simple-maps.mjs';
import { collectionPages } from './collection-pages.mjs';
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
      TITLE: 'World Companies Map', H1: 'The Companies map',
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
      TITLE: 'World Movies Map', H1: 'The Movies map',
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
      TITLE: 'World Billionaires Map', H1: 'The Billionaires map',
      DESCRIPTION: 'The world’s billionaires on a 3D globe: one bubble per person, sized by reported net worth.',
      STAGE_LABEL: 'Globe of billionaires by reported net worth.', OVERLAY_LABEL: 'Billionaires by net worth on a globe',
      SEARCH_PLACEHOLDER: 'Billionaire’s name', SEARCH_LABEL: 'Find a billionaire by name',
      TYPES_LABEL: 'Source of wealth', SPONSOR_LABEL: 'Sponsor of the day',
      CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Reported net worth, US$'
    }
  },
  // The maps defined in src/maps/*.js (scripts/simple-maps.mjs), all built the same way.
  ...SIMPLE_MAPS.map(simplePage),
  // The maps defined in scripts/collections.mjs (pages made by scripts/collection-pages.mjs).
  ...collectionPages(validateItems)
];

// Groups on the home page, in order.
export const GROUPS = [...new Set(['People & business', 'Culture', 'Places', 'Science', 'Nature', ...CATEGORIES])];

function simplePage(m) {
  const { key, meta, SECTORS, source } = m;
  const title = meta.navName;
  return {
    key, out: `${key}.html`, navName: title, noun: meta.noun, group: meta.group, types: SECTORS, homeCenter: meta.homeCenter,
    kind: m.kindFile, data: `data/${key}.json`, listKey: 'items', makeData: `node scripts/fetch-simple.mjs ${key}`,
    fields: ['id', 'name', 'sector', 'value', 'valueYear', 'year', 'extra', 'description', 'city', 'country', 'placeKind', 'lat', 'lon', 'wikipedia', 'wiki'],
    dictFields: ['sector', 'country', 'city', 'placeKind', 'extra'],
    docText: [
      `     ${title.toUpperCase()} DATA (made by scripts/fetch-simple.mjs from src/maps/${key}.js)`,
      `     ${meta.text.DESCRIPTION} Nothing is estimated.`,
      '       id              Wikidata id (Q…)',
      `       sector          ${meta.text.TYPES_LABEL.toLowerCase()}: ${SECTORS.map((s) => s.key).join(', ')}`,
      `       value           the size value (${source.value.kind === 'sitelinks' ? 'number of Wikipedia languages' : source.value.kind === 'awards' ? 'number of Nobel Prizes' : `Wikidata ${source.value.prop}`}); valueYear its year when recorded`,
      '       year, extra     a year and one more fact, where the map uses them',
      '       city, country, lat, lon   where it is (placeKind: place, or country = their country’s capital)',
      '       wikipedia       number of Wikipedia language editions; wiki = English Wikipedia article name',
      ''
    ].join('\n'),
    validate: (items) => validateItems(items, SECTORS, (c, at, errors) => {
      if (!(c.value > 0)) errors.push(`${at}: missing value`);
      if (source.value.min && c.value < source.value.min) errors.push(`${at}: value ${c.value} under the minimum ${source.value.min}`);
      if (!['place', 'country'].includes(c.placeKind)) errors.push(`${at}: bad placeKind`);
    }),
    text: {
      HOME: meta.text.HOME, TITLE: `World ${title} Map`, H1: `The ${title} map`, DESCRIPTION: meta.text.DESCRIPTION,
      STAGE_LABEL: `Globe of ${meta.noun}.`, OVERLAY_LABEL: `${title} on a globe`,
      SEARCH_PLACEHOLDER: meta.text.SEARCH_PLACEHOLDER, SEARCH_LABEL: `Find ${meta.noun} by name`,
      TYPES_LABEL: meta.text.TYPES_LABEL, SPONSOR_LABEL: 'Sponsor of the day', CREDITS: meta.text.CREDITS
    }
  };
}
