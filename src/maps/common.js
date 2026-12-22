// Shared parts of the map definitions in src/maps/*.js.

// Colour by continent. "match" lists the Wikidata continents (P30) for each, so the data script
// can sort items into them (see scripts/fetch-simple.mjs, which splits countries on two continents).
export const CONTINENTS = [
  { key: 'africa', name: 'Africa', short: 'Africa', color: '#f97316', match: ['Q15'] },
  { key: 'asia', name: 'Asia', short: 'Asia', color: '#f43f5e', match: ['Q48'] },
  { key: 'europe', name: 'Europe', short: 'Europe', color: '#22d3ee', match: ['Q46'] },
  { key: 'namerica', name: 'North America', short: 'North America', color: '#facc15', match: ['Q49'] },
  { key: 'samerica', name: 'South America', short: 'South America', color: '#84cc16', match: ['Q18'] },
  { key: 'oceania', name: 'Oceania', short: 'Oceania', color: '#d946ef', match: ['Q55643', 'Q3960', 'Q538'] },
  { key: 'antarctica', name: 'Antarctica', short: 'Antarctica', color: '#e2e8f0', match: ['Q51'] }
];

export const CREDITS = 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth';
