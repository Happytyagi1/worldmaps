// Universities, sized by number of students. Colour: public or private.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'public', name: 'Public', short: 'Public', color: '#22d3ee', match: ['Q875538'] },
  { key: 'private', name: 'Private', short: 'Private', color: '#f97316', match: ['Q902104'] },
  { key: 'other', name: 'Not recorded', short: 'Not recorded', color: '#94a3b8', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'University Map of the World: {N} Universities', h1: 'University map',
  navName: 'Universities', noun: 'universities', group: 'Science', homeCenter: [0, 30],
  text: {
    HOME: 'Universities sized by number of students, public or private.',
    DESCRIPTION: 'Universities on a 3D globe, sized by number of students and coloured public or private.',
    SEARCH_PLACEHOLDER: 'University name', TYPES_LABEL: 'Public or private',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Student numbers as recorded on Wikidata'
  }
};
export const source = {
  list: '?x wdt:P31/wdt:P279* wd:Q3918 ; wdt:P625 [] ; wdt:P2196 [] .',
  place: 'self',
  // Closed in 1916 (its work passed to the University of South Africa), but not marked so on Wikidata.
  exclude: ['Q7896694'],
  // Campuses and duplicates without a Wikipedia article carry made-up looking counts.
  minSitelinks: 1,
  value: { prop: 'P2196', kind: 'plain', min: 100 },
  types: { by: 'path', path: 'wdt:P31/wdt:P279*' },
  max: 10000
};
export default makeKind({
  key: 'universities', noun: { one: 'university', many: 'universities' }, types: SECTORS,
  value: { label: 'Students', unit: 'count' }, size: { exp: 0.5 },
  place: { label: 'In' },
  cardNote: 'Students: the latest figure on Wikidata (its year is shown). Public or private as recorded on Wikidata.'
});
