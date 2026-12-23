// The companies map: types, bubble size, card. See src/app.js for what a "kind" provides.
export const SECTORS = [
  { key: 'tech', name: 'Technology', short: 'Tech', color: '#22d3ee' },
  { key: 'finance', name: 'Finance', short: 'Finance', color: '#facc15' },
  { key: 'health', name: 'Healthcare', short: 'Health', color: '#f43f5e' },
  { key: 'energy', name: 'Energy, oil and utilities', short: 'Energy & oil', color: '#f97316' },
  { key: 'consumer', name: 'Consumer goods and retail', short: 'Retail & consumer', color: '#d946ef' },
  { key: 'industrial', name: 'Industrial and manufacturing', short: 'Industrial', color: '#2dd4bf' },
  { key: 'auto', name: 'Automotive and transport', short: 'Auto & transport', color: '#e2e8f0' },
  { key: 'media', name: 'Media and telecom', short: 'Media & telecom', color: '#6366f1' },
  { key: 'food', name: 'Food and agriculture', short: 'Food & agri', color: '#84cc16' },
  { key: 'materials', name: 'Materials and construction', short: 'Materials', color: '#c08457' },
  { key: 'other', name: 'Other', short: 'Other', color: '#94a3b8' }
];
const SIZE_LABEL = { Giant: 1, Large: 1, Medium: 1, Small: 1, Unknown: 1 };
const sizeFromEmployees = (n) => (n >= 100000 ? 'Giant' : n >= 10000 ? 'Large' : n >= 1000 ? 'Medium' : 'Small');

// A figure older than about 18 months (dated by year: as of that year's end) is out of date: the
// list pages leave it out of the rankings (scripts/seo.mjs).
const oldFigure = (year) => { if (!year) return true; const d = new Date(); d.setUTCMonth(d.getUTCMonth() - 18); return year < d.getUTCFullYear(); };

export default {
  key: 'companies',
  noun: { one: 'company', many: 'companies' },
  SECTORS,
  // The more a company is worth, the bigger its bubble: area grows with value^0.56, so the giants
  // stand out. Radius in degrees: $1 million ≈ 0.004°, $1 billion ≈ 0.029°, $100 billion ≈ 0.11°,
  // $3.9 trillion ≈ 0.30°. mr: minimum size in px when zoomed out.
  // "value" is the market value, else net worth, else an estimate (see scripts/finance.mjs).
  size: {
    basis: (c) => (c.value > 0 ? Math.max(1e6, c.value) : c.employees ? c.employees * 1e5 : 5e6),
    wr: (v) => 0.3 * Math.pow(v / 3.9e12, 0.28),
    mr: (v) => Math.max(1.2, 1 + 0.9 * Math.log10(v / 1e6))
  },
  prepare(c, h) {
    const employees = typeof c.employees === 'number' && c.employees > 0 ? c.employees : null;
    return {
      employees,
      sizeGroup: employees != null ? sizeFromEmployees(employees) : SIZE_LABEL[c.size] ? c.size : 'Unknown',
      city: c.city || 'Unknown',
      country: c.country || 'Unknown',
      url: h.safeUrl(c.website),
      importance: c.value > 0 ? c.value : employees ? employees * 1e5 : (c.wikipedia ? c.wikipedia * 3e7 : 3e6)
    };
  },
  // Parent companies and subsidiaries.
  link(items, byId, byName) {
    for (const c of items) { c.children = []; c.parentObj = null; }
    for (const c of items) {
      const p = c.parent != null ? byId.get(String(c.parent)) || byName.get(c.parent) : null;
      if (p && p !== c) { c.parentObj = p; p.children.push(c); }
    }
    items.forEach((c) => c.children.sort((a, b) => b.importance - a.importance));
  },
  tip: (c) => `${c.sectorInfo.short} · ${c.country}`,
  searchMeta: (c) => c.country,
  card(c, h) {
    const { el, row, money, fmt } = h;
    if (c.industry) h.body.append(el('p', 'industry', c.industry));
    h.body.append(el('p', 'desc', c.description || `${c.industry ? `${c.industry} company` : 'Company'} based in ${c.city === 'Unknown' ? c.country : `${c.city}, ${c.country}`}.`));
    row('Headquarters', c.city === 'Unknown' ? c.country : `${c.city}, ${c.country}`);
    row('Employees', c.employees == null ? 'Unknown' : `≈ ${fmt.format(c.employees)} (approximate${c.employeesYear ? `, ${c.employeesYear}` : ''})`);
    if (c.value > 0) {
      const how = {
        market: 'market value', equity: 'net worth (total equity)',
        'est-revenue': 'estimate from revenue', 'est-employees': 'estimate from employees', 'est-type': 'estimate: typical for its type'
      }[c.valueKind] || 'value';
      const est = c.valueKind?.startsWith('est');
      const box = el('span');
      box.append(el('span', null, `≈ ${money(c.value)}`), el('span', est ? 'est' : 'muted', ` ${how}${c.valueYear && c.valueKind !== 'est-type' ? `, ${c.valueYear}` : ''}${!est && oldFigure(c.valueYear) ? ' · out of date, not ranked' : ''}`));
      row(est ? 'Value (estimate)' : 'Value', box);
    }
    if (c.revenue > 0) row('Revenue', `≈ ${money(c.revenue)}${c.revenueYear ? ` (${c.revenueYear})` : ''}`);
    row('Founded', c.founded ? String(c.founded) : 'Unknown');
    row('Listing', c.ownership === 'Public' ? 'Public (stock exchange)' : c.ownership === 'Private' ? 'Private' : 'Unknown');
    if (c.parentObj) row('Parent', h.itemLink(c.parentObj));
    if (c.children.length) {
      const box = el('div', 'related');
      c.children.slice(0, 6).forEach((x) => box.append(h.itemLink(x)));
      if (c.children.length > 6) box.append(el('span', 'muted', `and ${c.children.length - 6} more`));
      row(`Subsidiaries (${c.children.length})`, box);
    }
    h.done();
    if (c.url) h.siteLink(c.url, `${new URL(c.url).hostname.replace(/^www\./, '')} ↗`);
    if (c.value > 0) h.note('Values in US$ at approximate 2024 exchange rates. Estimates are not reported figures. ');
  }
};
