// Statues, sized by height. Colour: continent.
import { makeKind } from '../kinds/simple.js';
import { CONTINENTS } from './common.js';

export const SECTORS = CONTINENTS;
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Statue Map: {N} of the World’s Tallest Statues', h1: 'Statue map',
  navName: 'Statues', noun: 'statues', group: 'Places', homeCenter: [90, 25],
  text: {
    HOME: 'Statues of 5 m or more, sized by height.',
    DESCRIPTION: 'Statues of 5 m or more on a 3D globe, sized by height.',
    SEARCH_PLACEHOLDER: 'Statue name', TYPES_LABEL: 'Continent',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Heights as recorded on Wikidata'
  }
};
export const source = {
  list: '?x wdt:P31/wdt:P279* wd:Q179700 ; wdt:P625 [] ; p:P2048/psn:P2048/wikibase:quantityAmount ?h . FILTER(?h >= 5 && ?h < 300)',
  place: 'self',
  value: { prop: 'P2048', kind: 'si', min: 5 },
  types: { by: 'continent' },
  max: 6000
};
export default makeKind({
  key: 'statues', noun: { one: 'statue', many: 'statues' }, types: SECTORS,
  value: { label: 'Height', unit: 'm' }, size: { exp: 0.8 },
  place: { label: 'In' },
  cardNote: 'Height as recorded on Wikidata (some figures include the pedestal); statues of 5 m or more.'
});
