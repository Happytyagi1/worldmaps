// Museums, sized by annual visitors. Colour: type of museum.
import { makeKind } from '../kinds/simple.js';

// Order matters: an item takes the first type it matches, and a natural history or military museum
// is also a "history museum" on Wikidata, so the broad types come last.
export const SECTORS = [
  { key: 'art', name: 'Art museums', short: 'Art', color: '#d946ef', match: ['Q207694'] },
  { key: 'nature', name: 'Natural history', short: 'Natural history', color: '#84cc16', match: ['Q1970365'] },
  { key: 'science', name: 'Science and technology', short: 'Science & tech', color: '#22d3ee', match: ['Q588140'] },
  { key: 'military', name: 'Military', short: 'Military', color: '#f97316', match: ['Q2772772'] },
  { key: 'transport', name: 'Transport and maritime', short: 'Transport & maritime', color: '#6366f1', match: ['Q2516357', 'Q1863818'] },
  { key: 'openair', name: 'Open-air museums', short: 'Open-air', color: '#2dd4bf', match: ['Q756102'] },
  { key: 'history', name: 'History and archaeology', short: 'History & archaeology', color: '#c08457', match: ['Q16735822', 'Q3329412'] },
  { key: 'other', name: 'Other museums', short: 'Other', color: '#94a3b8', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Museum Map of the World: {N} Museums', h1: 'Museum map',
  navName: 'Museums', noun: 'museums', group: 'Culture', homeCenter: [5, 45],
  text: {
    HOME: 'Museums sized by annual visitors and coloured by type.',
    DESCRIPTION: 'Museums on a 3D globe, sized by annual visitors and coloured by type.',
    SEARCH_PLACEHOLDER: 'Museum name', TYPES_LABEL: 'Museum type',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Visitor numbers as recorded on Wikidata'
  }
};
export const source = {
  list: '?x wdt:P31/wdt:P279* wd:Q33506 ; wdt:P625 [] ; wdt:P1174 [] .',
  place: 'self',
  // The Smithsonian is the body that runs 21 museums, and those are listed one by one.
  exclude: ['Q131626'],
  value: { prop: 'P1174', kind: 'plain', min: 1000 },
  types: { by: 'path', path: 'wdt:P31/wdt:P279*' },
  max: 15000
};
export default makeKind({
  key: 'museums', noun: { one: 'museum', many: 'museums' }, types: SECTORS,
  value: { label: 'Visitors a year', unit: 'count' }, size: { exp: 0.45 },
  place: { label: 'In' },
  cardNote: 'Visitors in one year: the latest figure on Wikidata (its year is shown).'
});
