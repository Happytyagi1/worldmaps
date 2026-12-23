// Skyscrapers, sized by height. Colour: use.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'office', name: 'Office', short: 'Office', color: '#22d3ee', match: ['Q1021645', 'Q18761864'] },
  { key: 'residential', name: 'Residential', short: 'Residential', color: '#84cc16', match: ['Q11755880', 'Q13402009', 'Q18142', 'Q2304397', 'Q1498804'] },
  { key: 'hotel', name: 'Hotel', short: 'Hotel', color: '#facc15', match: ['Q27686', 'Q63099748', 'Q133215'] },
  { key: 'mixed', name: 'Mixed use', short: 'Mixed use', color: '#d946ef', match: 'multiple' },
  { key: 'other', name: 'Other or not recorded', short: 'Other', color: '#94a3b8', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Skyscraper Map: {N} Tall Buildings Worldwide', h1: 'Skyscraper map',
  navName: 'Skyscrapers', noun: 'skyscrapers', group: 'Places', homeCenter: [100, 25],
  text: {
    HOME: 'Skyscrapers of 100 m or more, sized by height and coloured by use.',
    DESCRIPTION: 'Skyscrapers of 100 m or more on a 3D globe, sized by height and coloured by use.',
    SEARCH_PLACEHOLDER: 'Building name', TYPES_LABEL: 'Use',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Heights as recorded on Wikidata'
  }
};
export const source = {
  list: '?x wdt:P31 wd:Q11303 ; wdt:P625 [] ; p:P2048/psn:P2048/wikibase:quantityAmount ?h . FILTER(?h >= 100 && ?h < 1000)',
  place: 'self',
  // A hotel inside Abraj Al Bait's clock tower, which is listed itself.
  exclude: ['Q18712428'],
  value: { prop: 'P2048', kind: 'si', min: 100 },
  types: { by: 'path', path: 'wdt:P31|wdt:P366' }, // its building types and recorded uses
  year: 'P1619',
  minSitelinks: 1, // towers with no Wikipedia article anywhere are often only proposals
  max: 6000
};
export default makeKind({
  key: 'skyscrapers', noun: { one: 'skyscraper', many: 'skyscrapers' }, types: SECTORS,
  value: { label: 'Height', unit: 'm' }, size: { exp: 1.4 }, year: 'Opened',
  place: { label: 'In' },
  cardNote: 'Height as recorded on Wikidata; skyscrapers of 100 m or more. Use as recorded (several uses: mixed use).'
});
