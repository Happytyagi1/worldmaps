// Castles and palaces, coloured by the century they were built, sized by how widely known they
// are (the number of Wikipedia languages with an article about them).
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'early', name: 'Before 1000', short: 'Before 1000', color: '#e2e8f0', from: -5000, to: 1000 },
  { key: 'c11', name: '11th–12th century', short: '1000–1199', color: '#6366f1', from: 1000, to: 1200 },
  { key: 'c13', name: '13th century', short: '1200s', color: '#22d3ee', from: 1200, to: 1300 },
  { key: 'c14', name: '14th century', short: '1300s', color: '#2dd4bf', from: 1300, to: 1400 },
  { key: 'c15', name: '15th century', short: '1400s', color: '#84cc16', from: 1400, to: 1500 },
  { key: 'c16', name: '16th century', short: '1500s', color: '#facc15', from: 1500, to: 1600 },
  { key: 'c17', name: '17th century', short: '1600s', color: '#f97316', from: 1600, to: 1700 },
  { key: 'c18', name: '18th century', short: '1700s', color: '#f43f5e', from: 1700, to: 1800 },
  { key: 'c19', name: '19th century or later', short: '1800 or later', color: '#d946ef', from: 1800, to: 3000 }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Castle Map of the World: {N} Castles and Palaces', h1: 'Castle map of the world',
  navName: 'Castles & palaces', noun: 'castles and palaces', group: 'Places', homeCenter: [12, 46],
  text: {
    HOME: 'Castles, palaces and châteaux, coloured by the century they were built.',
    DESCRIPTION: 'Castles, palaces and châteaux on a 3D globe, coloured by the century they were built and sized by how widely known they are.',
    SEARCH_PLACEHOLDER: 'Castle or palace', TYPES_LABEL: 'Built',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Size: Wikipedia languages'
  }
};
export const source = {
  list: 'VALUES ?c { wd:Q23413 wd:Q16560 wd:Q751876 } ?x wdt:P31 ?c ; wdt:P625 [] ; wdt:P571 [] .',
  place: 'self',
  value: { kind: 'sitelinks', min: 1 },
  types: { by: 'century' },
  year: 'P571',
  max: 12000
};
export default makeKind({
  key: 'castles', noun: { one: 'castle or palace', many: 'castles and palaces' }, types: SECTORS,
  value: { label: 'Wikipedia', unit: 'langs' }, size: { exp: 0.6 }, year: 'Built',
  place: { label: 'In' },
  cardNote: 'Built: the earliest date recorded on Wikidata. Bubble size: how many Wikipedia languages have an article about it.'
});
