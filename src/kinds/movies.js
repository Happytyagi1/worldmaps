// The movies map: films where their story is set (else filmed, else their country of origin), coloured by genre, sized by box office.
export const SECTORS = [
  { key: 'action', name: 'Action and adventure', short: 'Action & adventure', color: '#f97316' },
  { key: 'comedy', name: 'Comedy', short: 'Comedy', color: '#facc15' },
  { key: 'drama', name: 'Drama', short: 'Drama', color: '#6366f1' },
  { key: 'crime', name: 'Crime and thriller', short: 'Crime & thriller', color: '#f43f5e' },
  { key: 'horror', name: 'Horror', short: 'Horror', color: '#84cc16' },
  { key: 'scifi', name: 'Science fiction and fantasy', short: 'Sci-fi & fantasy', color: '#22d3ee' },
  { key: 'animation', name: 'Animation and family', short: 'Animation & family', color: '#d946ef' },
  { key: 'romance', name: 'Romance', short: 'Romance', color: '#f9a8d4' },
  { key: 'war', name: 'History, war and biography', short: 'History & war', color: '#c08457' },
  { key: 'music', name: 'Music and musicals', short: 'Music & musical', color: '#e2e8f0' },
  { key: 'documentary', name: 'Documentary', short: 'Documentary', color: '#2dd4bf' },
  { key: 'other', name: 'Other', short: 'Other', color: '#94a3b8' }
];

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "2027-05-14" → "14 May 2027"; Wikidata stores year-only dates as YYYY-01-01.
const longDate = (d) => {
  if (!d) return null;
  const [y, m, day] = d.split('-').map(Number);
  return m === 1 && day === 1 ? String(y) : `${day} ${months[m - 1]} ${y}`;
};

export default {
  key: 'movies',
  noun: { one: 'movie', many: 'movies' },
  sponsorTag: '★ Movie of the day · Sponsored',
  vacant: 'This spot is available: feature your movie',
  SECTORS,
  // Where the bubble goes: where the story is set, else where it was filmed (real places with
  // coordinates from Wikidata, not whole countries), else the film centre of its country of origin.
  at: (c) => (c.sLat != null ? { lat: c.sLat, lon: c.sLon } : c.fLat != null ? { lat: c.fLat, lon: c.fLon } : null),
  status: { label: 'Release', options: [{ key: 'released', name: 'Released' }, { key: 'upcoming', name: 'Upcoming' }] },
  // Wikipedia links are stored as article names (see scripts/pages.mjs) and checked to stay https.
  // The bigger the box office, the bigger the bubble: area grows with box office^0.7, so the
  // biggest hits stand out. Radius in degrees: $1 million ≈ 0.007°, $100 million ≈ 0.037°,
  // $1 billion ≈ 0.083°, $2.9 billion ≈ 0.12°. mr: minimum size in px when zoomed out.
  size: {
    basis: (c) => Math.max(1e5, c.value || 1e6),
    wr: (v) => 0.12 * Math.pow(v / 2.9e9, 0.35),
    mr: (v) => Math.max(1.2, 1 + 1.1 * Math.log10(v / 1e6))
  },
  prepare(c, h) {
    return {
      city: c.city || c.country,
      url: c.wiki ? h.safeUrl(`https://en.wikipedia.org/wiki/${c.wiki}`, true) : null,
      year: c.date ? Number(c.date.slice(0, 4)) : null,
      // The box office is stored once, as the size value.
      boxOffice: c.valueKind === 'box-office' ? c.value : null,
      importance: c.value || 1e6
    };
  },
  tip: (c) => `${c.sectorInfo.short} · ${c.status === 'upcoming' ? 'upcoming' : c.year || 'year unknown'} · ${c.country}`,
  searchMeta: (c) => `${c.status === 'upcoming' ? 'upcoming' : c.year || ''} · ${c.country}`,
  card(c, h) {
    const { el, row, money } = h;
    const kind = c.genres ? c.genres.split(', ').slice(0, 3).join(', ') : 'Film';
    h.body.append(el('p', 'desc', `${c.status === 'upcoming' ? 'Upcoming' : c.year ? String(c.year) : ''} ${kind.toLowerCase()} film from ${c.countries || c.country}.`.trim().replace(/^./, (x) => x.toUpperCase())));
    if (c.status === 'upcoming') row('Release', c.date ? `Upcoming: ${longDate(c.date)}` : 'Upcoming (date not announced)');
    else row('Released', c.date ? longDate(c.date) : 'Unknown');
    row('Country of origin', c.countries || c.country);
    if (c.filmed) row('Filmed in', c.filmed);
    if (c.setIn) row('Story set in', c.setIn);
    if (c.directors) row('Directed by', c.directors);
    if (c.minutes) row('Running time', `${c.minutes} minutes`);
    row('Box office', c.boxOffice > 0 ? `≈ ${money(c.boxOffice)}${c.boxOfficeYear ? ` (${c.boxOfficeYear})` : ''}` : c.status === 'upcoming' ? 'Not released yet' : 'Unknown');
    if (c.budget > 0) row('Budget', `≈ ${money(c.budget)}`);
    if (c.valueKind === 'est-coverage') {
      const box = el('span');
      box.append(el('span', null, `≈ ${money(c.value)}`), el('span', 'est', ' estimate from how widely it is covered on Wikipedia (box office not known)'));
      row('Size (estimate)', box);
    } else if (c.valueKind === 'budget') row('Size', 'from its budget (not released yet)');
    h.done();
    if (c.url) h.siteLink(c.url, 'Wikipedia ↗');
    const first = (list) => list.split(', ')[0];
    const where = c.setIn ? `Placed at ${first(c.setIn)}, where the story is set${c.setIn.includes(',') ? ' (the best-known of its settings)' : ''}.`
      : c.filmed ? `Placed at ${first(c.filmed)}, where it was filmed${c.filmed.includes(',') ? ' (the best-known of its filming locations)' : ''}; where the story is set is not known.`
      : `Placed in ${c.city}, the film centre of ${c.country}${c.countries && c.countries.includes(',') ? ' (the largest film industry among its countries of origin)' : ''}: where it is set or filmed is not known.`;
    h.note(`${where} Bubbles that share a place are packed side by side. Amounts in US$ at approximate 2024 exchange rates; estimates are not reported figures. `);
  }
};
