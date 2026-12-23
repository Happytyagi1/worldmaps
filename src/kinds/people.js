// The Billionaires map: living people with a reported net worth of at least US$1 billion, sized by it. Nothing is estimated.
export const SECTORS = [
  { key: 'tech', name: 'Technology', short: 'Tech', color: '#22d3ee' },
  { key: 'finance', name: 'Finance and investing', short: 'Finance & investing', color: '#facc15' },
  { key: 'consumer', name: 'Retail, fashion and consumer goods', short: 'Retail & consumer', color: '#d946ef' },
  { key: 'industry', name: 'Industry, energy and mining', short: 'Industry & energy', color: '#f97316' },
  { key: 'media', name: 'Media and entertainment', short: 'Media & entertainment', color: '#6366f1' },
  { key: 'sports', name: 'Sports', short: 'Sports', color: '#84cc16' },
  { key: 'realestate', name: 'Real estate and construction', short: 'Real estate', color: '#c08457' },
  { key: 'health', name: 'Healthcare and pharma', short: 'Healthcare', color: '#f43f5e' },
  { key: 'politics', name: 'Politics and royalty', short: 'Politics & royalty', color: '#e2e8f0' },
  { key: 'other', name: 'Other business', short: 'Other', color: '#94a3b8' }
];
const PLACE = { residence: 'Lives in', birthplace: 'Born in', citizenship: 'Country' };
const PLACE_NOTE = {
  residence: 'Placed where they live (city level, as on record).',
  birthplace: 'No city of residence on record: placed at their place of birth.',
  citizenship: 'No city of residence or birth on record: placed at the capital of their country.'
};

// A figure older than about 18 months (dated by year: as of that year's end) is out of date: the
// list pages leave it out of the rankings (scripts/seo.mjs).
const oldFigure = (year) => { if (!year) return true; const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 18); return year < d.getUTCFullYear(); };

export default {
  key: 'people',
  noun: { one: 'billionaire', many: 'billionaires' },
  SECTORS,
  // The bigger the net worth, the bigger the bubble: area grows with net worth^0.66. Radius in
  // degrees: $10 million ≈ 0.007°, $1 billion ≈ 0.033°, $100 billion ≈ 0.15°, $790 billion ≈ 0.30°.
  // mr: minimum size in px when zoomed out.
  size: {
    basis: (c) => Math.max(1e6, c.value),
    wr: (v) => 0.3 * Math.pow(v / 7.9e11, 0.33),
    mr: (v) => Math.max(1.3, 1 + 1.3 * Math.log10(v / 1e7))
  },
  prepare(c, h) {
    if (!(c.value > 0)) return null;
    return { city: c.city || null, url: c.wiki ? h.safeUrl(`https://en.wikipedia.org/wiki/${c.wiki}`, true) : null, importance: c.value };
  },
  tip: (c) => `${c.sectorInfo.short} · ${c.country}`,
  searchMeta: (c) => c.country,
  card(c, h) {
    const { el, row, money } = h;
    if (c.description) h.body.append(el('p', 'desc', c.description.replace(/^./, (x) => x.toUpperCase())));
    const box = el('span');
    box.append(el('span', null, `≈ ${money(c.value)}`), el('span', 'muted', ` as reported${c.valueYear ? `, ${c.valueYear}` : ''}${oldFigure(c.valueYear) ? ' · out of date, not ranked' : ''}`));
    row('Net worth', box);
    if (c.born) row('Born', String(c.born));
    row(PLACE[c.placeKind] || 'Place', !c.city || c.city === c.country ? c.country : `${c.city}, ${c.country}`);
    if (c.occupations) row('Occupation', c.occupations);
    if (c.sources) row('Wealth from', c.sources);
    h.done();
    if (c.url) h.siteLink(c.url, 'Wikipedia ↗');
    h.note(`${PLACE_NOTE[c.placeKind] || ''} Net worth as reported on Wikidata (often from published rich lists) and may be out of date; converted to US$ at approximate 2024 rates. `);
  }
};
