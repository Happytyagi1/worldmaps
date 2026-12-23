// Nobel laureates where they were born, coloured by prize. Bubbles from one city sit side by
// side, so cities with many laureates stand out.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'physics', name: 'Physics', short: 'Physics', color: '#22d3ee', match: ['Q38104'] },
  { key: 'chemistry', name: 'Chemistry', short: 'Chemistry', color: '#84cc16', match: ['Q44585'] },
  { key: 'medicine', name: 'Physiology or Medicine', short: 'Medicine', color: '#f43f5e', match: ['Q80061'] },
  { key: 'literature', name: 'Literature', short: 'Literature', color: '#d946ef', match: ['Q37922'] },
  { key: 'peace', name: 'Peace', short: 'Peace', color: '#facc15', match: ['Q35637'] },
  { key: 'economics', name: 'Economic Sciences', short: 'Economics', color: '#f97316', match: ['Q47170'] }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Nobel Prize Map: Birthplaces of {N} Nobel Laureates', h1: 'Nobel laureates map',
  navName: 'Nobel laureates', noun: 'laureates', group: 'People & business', homeCenter: [5, 45],
  text: {
    HOME: 'Nobel Prize winners where they were born, coloured by prize.',
    DESCRIPTION: 'Nobel Prize winners on a 3D globe where they were born, coloured by prize; laureates from the same city sit side by side.',
    SEARCH_PLACEHOLDER: 'Laureate’s name', TYPES_LABEL: 'Prize',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth'
  }
};
export const source = {
  list: 'VALUES ?p { wd:Q38104 wd:Q44585 wd:Q80061 wd:Q37922 wd:Q35637 wd:Q47170 } ?x wdt:P166 ?p ; wdt:P31 wd:Q5 .',
  place: 'birth',
  value: { kind: 'awards', min: 1 },
  types: { by: 'awards' }
};
export default makeKind({
  key: 'nobel', noun: { one: 'laureate', many: 'laureates' }, types: SECTORS,
  value: { label: 'Nobel Prizes', unit: 'prizes' }, size: { exp: 0.5 },
  place: { label: 'Born in' },
  cardNote: 'Placed at their place of birth (or their country’s capital when none is recorded). Laureates who won in two fields are coloured by the first.'
});
