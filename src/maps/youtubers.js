// YouTubers: where they were born, sized by YouTube subscribers. Colour: continent.
import { makeKind } from '../kinds/simple.js';
import { CONTINENTS } from './common.js';

export const SECTORS = CONTINENTS;
export const meta = {
  // Search-result title ({N}: how many are on the map) and the page's heading.
  title: 'YouTuber Map: Where {N} Top YouTubers Were Born', h1: 'YouTuber map',
  navName: 'YouTubers', noun: 'YouTubers', group: 'People & business', homeCenter: [-40, 25],
  text: {
    HOME: 'YouTubers where they were born, sized by subscribers.',
    DESCRIPTION: 'YouTubers on a 3D globe where they were born, one bubble each, sized by YouTube subscribers.',
    SEARCH_PLACEHOLDER: 'YouTuber’s name', TYPES_LABEL: 'Continent',
    CREDITS: 'Data: Wikidata (CC0) · Earth: NASA Blue Marble · Borders: Natural Earth · Subscribers as recorded on Wikidata'
  }
};
export const source = {
  // Start from the follower statements: starting from every human times out.
  list: '?st pq:P2397 [] ; ps:P8687 ?n . FILTER(?n >= 1000000) ?x p:P8687 ?st ; wdt:P31 wd:Q5 .',
  place: 'birth',
  // Subscriber counts change daily: a count last recorded before 2020 is too old to show.
  value: { prop: 'P8687', kind: 'plain', qualifier: 'P2397', min: 1e6, since: 2020 },
  types: { by: 'continent' },
  max: 12000
};
export default makeKind({
  key: 'youtubers', noun: { one: 'YouTuber', many: 'YouTubers' }, types: SECTORS,
  value: { label: 'Subscribers', unit: 'count' }, size: { exp: 0.45 },
  place: { label: 'Born in' },
  cardNote: 'Placed at their place of birth (or their country’s capital when none is recorded). Subscribers on their main YouTube channel as last recorded on Wikidata; counts change daily.'
});
