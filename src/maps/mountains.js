// Mountains of 2,000 m or more, sized by height. Colour: mountain range.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'himalaya', name: 'Himalayas', short: 'Himalayas', color: '#f43f5e', match: ['Q5451', 'Q593003'] },
  { key: 'karakoram', name: 'Karakoram', short: 'Karakoram', color: '#f97316', match: ['Q5469'] },
  { key: 'hindukush', name: 'Hindu Kush and Pamir', short: 'Hindu Kush & Pamir', color: '#facc15', match: ['Q5472', 'Q161750'] },
  { key: 'tibet', name: 'Kunlun and Hengduan', short: 'Kunlun & Hengduan', color: '#d946ef', match: ['Q187871', 'Q172351'] },
  { key: 'caucasus', name: 'Caucasus', short: 'Caucasus', color: '#6366f1', match: ['Q5477'] },
  { key: 'alps', name: 'Alps and Pyrenees', short: 'Alps & Pyrenees', color: '#22d3ee', match: ['Q1286', 'Q12431'] },
  { key: 'andes', name: 'Andes', short: 'Andes', color: '#84cc16', match: ['Q5456'] },
  { key: 'rockies', name: 'Rockies, Cascades and Coast Mountains', short: 'Rockies & Cascades', color: '#2dd4bf', match: ['Q5463', 'Q4558', 'Q920070'] },
  { key: 'alaska', name: 'Alaska Range and Saint Elias', short: 'Alaska & St Elias', color: '#e2e8f0', match: ['Q156684', 'Q48719'] },
  { key: 'other', name: 'Other ranges', short: 'Other ranges', color: '#94a3b8', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Mountain Map of the World: {N} Peaks over 2,000 m', h1: 'Mountain map',
  navName: 'Mountains', noun: 'mountains', group: 'Nature', homeCenter: [80, 32],
  text: {
    HOME: 'Mountains of 2,000 m or more, sized by height and coloured by range.',
    DESCRIPTION: 'Mountains and volcanoes of 2,000 m or more on a 3D globe, sized by height and coloured by mountain range.',
    SEARCH_PLACEHOLDER: 'Mountain name', TYPES_LABEL: 'Mountain range',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Heights as recorded on Wikidata'
  }
};
export const source = {
  // Keep this join order: left to itself, Wikidata's planner starts from every item with
  // coordinates and times out.
  list: 'hint:Query hint:optimizer "None" . VALUES ?c { wd:Q8502 wd:Q8072 wd:Q169358 } ?x wdt:P31 ?c . ?x p:P2044/psn:P2044/wikibase:quantityAmount ?h . FILTER(?h >= 2000 && ?h < 9000) ?x wdt:P625 ?co .',
  place: 'self',
  natural: true,
  // A lake or peak on a border is listed under every country it is in.
  allCountries: true,
  value: { prop: 'P2044', kind: 'si', min: 2000 },
  types: { by: 'path', path: 'wdt:P4552/wdt:P4552*' },
  extra: { path: 'wdt:P4552', label: 'Range' },
  max: 20000
};
// Small bubbles (max 0.08°): thousands of peaks sit close together in the Alps and the Andes,
// and with full-size bubbles they cannot all be placed near their peak (the page took minutes).
export default makeKind({
  key: 'mountains', noun: { one: 'mountain', many: 'mountains' }, types: SECTORS,
  value: { label: 'Height', unit: 'm' }, size: { exp: 2.4, max: 0.08 }, extra: 'Range',
  place: { label: 'In' },
  cardNote: 'Height above sea level as recorded on Wikidata; mountains and volcanoes of 2,000 m or more.'
});
