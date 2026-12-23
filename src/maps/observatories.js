// Observatories and telescopes, coloured by type, sized by how widely known they are.
import { makeKind } from '../kinds/simple.js';

export const SECTORS = [
  { key: 'radio', name: 'Radio telescopes and observatories', short: 'Radio', color: '#f43f5e', match: ['Q184356'] },
  { key: 'solar', name: 'Solar observatories', short: 'Solar', color: '#facc15', match: ['Q7556723'] },
  { key: 'optical', name: 'Optical telescopes', short: 'Optical telescopes', color: '#22d3ee', match: ['Q35273'] },
  { key: 'other', name: 'Observatories', short: 'Observatories', color: '#a78bfa', match: 'other' }
];
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'Observatory Map: {N} Observatories and Telescopes', h1: 'Observatory map',
  navName: 'Observatories', noun: 'observatories and telescopes', group: 'Science', homeCenter: [-70, 0],
  text: {
    HOME: 'Observatories and telescopes, coloured by type.',
    DESCRIPTION: 'Astronomical observatories and telescopes on a 3D globe, coloured by type and sized by how widely known they are.',
    SEARCH_PLACEHOLDER: 'Observatory or telescope', TYPES_LABEL: 'Type',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Size: Wikipedia languages'
  }
};
export const source = {
  // Keep this join order (classes, then their instances, then coordinates): left to itself,
  // Wikidata's planner starts from every item with coordinates and times out.
  list: 'hint:Query hint:optimizer "None" . VALUES ?c { wd:Q1254933 wd:Q184356 wd:Q35273 } ?k wdt:P279* ?c . ?x wdt:P31 ?k . ?x wdt:P625 ?co .',
  place: 'self',
  value: { kind: 'sitelinks', min: 1 },
  types: { by: 'path', path: 'wdt:P31/wdt:P279*' },
  max: 8000
};
export default makeKind({
  key: 'observatories', noun: { one: 'observatory', many: 'observatories' }, types: SECTORS,
  value: { label: 'Wikipedia', unit: 'langs' }, size: { exp: 0.6 },
  place: { label: 'In' },
  cardNote: 'Bubble size: how many Wikipedia languages have an article about it. Space telescopes have no place on Earth and are not shown.'
});
