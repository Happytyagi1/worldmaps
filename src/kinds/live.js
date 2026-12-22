// The "Day and night + ISS" map: the night side of the Earth and the line between day and night,
// computed from the time on your device, and where the International Space Station is now, from
// its latest orbital elements (data/tle.json, from CelesTrak, embedded when the page is built).
// The points are capital cities from the Billionaires data (data/people.json, from Wikidata):
// see liveCapitals() in scripts/pages.mjs.
import TLE from '../../data/tle.json' with { type: 'json' };

export const SECTORS = [
  { key: 'capital', name: 'Capital city', short: 'Capitals', color: '#fde68a' }
];

export default {
  key: 'live-earth',
  noun: { one: 'capital', many: 'capitals' },
  SECTORS,
  daylight: true,
  satellites: TLE.satellites.map(({ name, tle1, tle2 }) => ({ name, tle1, tle2 })),
  tleFetched: TLE.fetched,
  size: { basis: () => 1, wr: () => 0.12, mr: () => 3 },
  prepare: (c) => ({ city: c.name, url: null, importance: 1 }),
  tip: (c) => `Capital of ${c.country}`,
  searchMeta: (c) => c.country,
  card(c, h) {
    h.row('Capital of', c.country);
    h.row('Coordinates', `${Math.abs(c.lat).toFixed(2)}° ${c.lat >= 0 ? 'N' : 'S'}, ${Math.abs(c.lon).toFixed(2)}° ${c.lon >= 0 ? 'E' : 'W'}`);
    h.done();
    h.note('Capital and its coordinates as on Wikidata. ');
  }
};
