// Lakes, sized by surface area. Colour: continent.
import { makeKind } from '../kinds/simple.js';
import { CONTINENTS } from './common.js';

export const SECTORS = CONTINENTS;
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Lake Map of the World: {N} Lakes by Size', h1: 'Lake map',
  navName: 'Lakes', noun: 'lakes', group: 'Nature', homeCenter: [-95, 50],
  text: {
    HOME: 'The world’s lakes, sized by surface area.',
    DESCRIPTION: 'The world’s lakes of 10 km² or more on a 3D globe, sized by surface area.',
    SEARCH_PLACEHOLDER: 'Lake name', TYPES_LABEL: 'Continent',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Areas as recorded on Wikidata'
  }
};
export const source = {
  // Keep this join order: left to itself, Wikidata's planner starts from every item with
  // coordinates and times out.
  list: 'hint:Query hint:optimizer "None" . ?k wdt:P279* wd:Q23397 . ?x wdt:P31 ?k . ?x p:P2046/psn:P2046/wikibase:quantityAmount ?a . FILTER(?a >= 1e7) ?x wdt:P625 ?co .'
    // Not lakes that dried up long ago (paleolakes such as Lake Agassiz).
    + ' FILTER NOT EXISTS { ?x wdt:P31 wd:Q55965244 }',
  place: 'self',
  natural: true,
  // A lake or peak on a border is listed under every country it is in.
  allCountries: true,
  // A lake with no Wikipedia article at all is where area mistakes hide (Huuhtijärvi at 2,416 km²).
  minSitelinks: 1,
  // No lake is larger than the Caspian Sea (about 371,000 km²): a bigger area is a mistake.
  value: { prop: 'P2046', kind: 'si', scale: 1e-6, min: 10, atMost: 400000 },
  // Lakes Michigan and Huron are each listed; this is the two together.
  exclude: ['Q1377732'],
  types: { by: 'continent' },
  max: 20000
};
export default makeKind({
  key: 'lakes', noun: { one: 'lake', many: 'lakes' }, types: SECTORS,
  value: { label: 'Area', unit: 'km2' }, size: { exp: 0.25 },
  place: { label: 'In' },
  cardNote: 'Surface area as recorded on Wikidata; lakes of 10 km² or more. Reservoirs count as lakes.'
});
