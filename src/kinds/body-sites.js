// Kind modules for maps of another body (the Moon, Mars): its own photo mosaic instead of the
// Earth, and no country borders, coastlines or country names. Coordinates are planetocentric
// latitude and east-positive longitude (-180..180), as in the NASA/USGS mosaics (assets/*.webp).
// There is no data for these maps yet: scripts/pages.mjs builds them as drafts.
export const SITE_TYPES = [
  { key: 'landing', name: 'Landing site', short: 'Landing sites', color: '#fbbf24' },
  { key: 'feature', name: 'Named surface feature', short: 'Features', color: '#22d3ee' }
];
const coords = (c) => `${Math.abs(c.lat).toFixed(2)}° ${c.lat >= 0 ? 'N' : 'S'}, ${Math.abs(c.lon).toFixed(2)}° ${c.lon >= 0 ? 'E' : 'W'}`;

export function bodyKind(body, noun) {
  return {
    key: body,
    body,
    noun,
    SECTORS: SITE_TYPES,
    size: { basis: () => 1, wr: () => 0.5, mr: () => 3 },
    prepare: (c, h) => ({ url: c.wiki ? h.safeUrl(`https://en.wikipedia.org/wiki/${c.wiki}`, true) : null, importance: c.value || 1 }),
    tip: (c) => c.sectorInfo.short,
    searchMeta: (c) => c.sectorInfo.short,
    card(c, h) {
      if (c.description) h.body.append(h.el('p', 'desc', c.description));
      h.row('Coordinates', coords(c));
      h.done();
      if (c.url) h.siteLink(c.url, 'Wikipedia ↗');
      h.note('Planetocentric latitude, east-positive longitude. ');
    }
  };
}
