// Stadiums, sized by capacity. Colour: sport.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'football', name: 'Football (soccer)', short: 'Football', color: '#84cc16', match: ['Q2736'] },
  { key: 'american', name: 'American football', short: 'American football', color: '#f97316', match: ['Q41323'] },
  { key: 'baseball', name: 'Baseball', short: 'Baseball', color: '#f43f5e', match: ['Q5369'] },
  { key: 'cricket', name: 'Cricket', short: 'Cricket', color: '#facc15', match: ['Q5375'] },
  { key: 'rugby', name: 'Rugby', short: 'Rugby', color: '#c08457', match: ['Q5849'] },
  { key: 'athletics', name: 'Athletics', short: 'Athletics', color: '#22d3ee', match: ['Q542'] },
  { key: 'indoor', name: 'Ice hockey and basketball', short: 'Hockey & basketball', color: '#6366f1', match: ['Q41466', 'Q5372'] },
  { key: 'racing', name: 'Motorsport and horse racing', short: 'Racing', color: '#d946ef', match: ['Q5367', 'Q187916'] },
  { key: 'aussie', name: 'Australian rules and Gaelic football', short: 'Aussie rules & Gaelic', color: '#2dd4bf', match: ['Q50776', 'Q204632'] },
  { key: 'multi', name: 'Several sports', short: 'Several sports', color: '#e2e8f0', match: 'multiple' },
  { key: 'other', name: 'Other or not recorded', short: 'Other', color: '#94a3b8', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Stadium Map of the World: {N} Stadiums', h1: 'Stadium map',
  navName: 'Stadiums', noun: 'stadiums', group: 'Places', homeCenter: [10, 35],
  text: {
    HOME: 'Stadiums of 5,000 seats or more, sized by capacity and coloured by sport.',
    DESCRIPTION: 'Stadiums of 5,000 seats or more on a 3D globe, sized by capacity and coloured by sport.',
    SEARCH_PLACEHOLDER: 'Stadium name', TYPES_LABEL: 'Sport',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Capacities as recorded on Wikidata'
  }
};
export const source = {
  list: '?x wdt:P31/wdt:P279* wd:Q483110 ; wdt:P625 [] ; wdt:P1083 ?n . FILTER(?n >= 5000)',
  place: 'self',
  value: { prop: 'P1083', kind: 'plain', min: 5000 },
  types: { by: 'path', path: 'wdt:P641' },
  max: 15000
};
export default makeKind({
  key: 'stadiums', noun: { one: 'stadium', many: 'stadiums' }, types: SECTORS,
  value: { label: 'Capacity', unit: 'count' }, size: { exp: 0.7 },
  place: { label: 'In' },
  cardNote: 'Capacity as recorded on Wikidata (the latest figure). Sport is the stadium’s recorded sport.'
});
