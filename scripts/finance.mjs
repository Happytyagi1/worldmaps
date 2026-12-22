// Company value used to size the bubbles, in US dollars.
//
// For each company, the first that is available:
//   1. market capitalisation (Wikidata P2226)            valueKind "market"
//   2. total equity, i.e. net worth (P2137)              valueKind "equity"
//   3. ESTIMATE from revenue (P2139): revenue × the median market-value-to-revenue ratio of
//      companies of the same type that have both          valueKind "est-revenue"
//   4. ESTIMATE from employees: employees × the median market value per employee
//      of companies of the same type                      valueKind "est-employees"
//   5. ESTIMATE: the median value of companies of the same type   valueKind "est-type"
// Estimates are labelled as such on the page; they are not reported figures.
// The ratios for 3–5 are learned from every company with a (plausible) market value or net worth.
//
// Wikidata figures are crowd-sourced and sometimes wrong (total assets entered as market value,
// a whole stock exchange's market value, wrong units). A reported market value or net worth is
// rejected when it does not fit the company's revenue or employee count (see plausible()).
//
// Amounts in other currencies are converted with APPROXIMATE 2024 average exchange rates
// (US$ per unit), whatever year the figure is from, so converted values are rough.
// Currencies not in this table are ignored.
export const USD_PER_UNIT = {
  USD: 1, EUR: 1.08, GBP: 1.28, JPY: 0.0066, CNY: 0.139, CHF: 1.14, CAD: 0.73, AUD: 0.66, NZD: 0.61,
  SEK: 0.095, NOK: 0.093, DKK: 0.145, ISK: 0.0072, PLN: 0.25, CZK: 0.043, HUF: 0.0027, RON: 0.22,
  BGN: 0.55, RSD: 0.0092, BAM: 0.55, MKD: 0.0175, MDL: 0.056, UAH: 0.025, BYN: 0.31, RUB: 0.011,
  GEL: 0.37, AMD: 0.0026, KZT: 0.0021, UZS: 0.000079, TRY: 0.031, ILS: 0.27, SAR: 0.267, AED: 0.272,
  QAR: 0.275, KWD: 3.25, EGP: 0.021, DZD: 0.0074, IQD: 0.00076, INR: 0.012, PKR: 0.0036, BDT: 0.0088,
  IDR: 0.000063, MYR: 0.22, THB: 0.028, PHP: 0.0175, VND: 0.00004, SGD: 0.75, HKD: 0.128, TWD: 0.031,
  KRW: 0.00073, ZAR: 0.054, NGN: 0.00075, BWP: 0.073, MXN: 0.055, BRL: 0.185, COP: 0.00025,
  CLP: 0.00107, UYU: 0.025, FJD: 0.44,
  // Former currencies at their fixed euro conversion rates.
  FIM: 1.08 / 5.94573, DEM: 1.08 / 1.95583, HRK: 1.08 / 7.5345
};
// Plausibility limits (US$); figures outside them are treated as errors.
const LIMITS = { market: [1e5, 5e12], equity: [1e4, 1.5e12], revenue: [1e4, 1e12] };

// Pick one figure per kind: preferred rank first, then the most recent year.
function pick(list, kind) {
  const seen = new Set();
  const usable = [];
  for (const r of list || []) {
    const rate = USD_PER_UNIT[r.code];
    if (!rate) continue;
    const usd = r.amount * rate;
    const key = `${r.amount}|${r.year}`;
    if (seen.has(key)) continue; // the same statement listed once per currency code
    seen.add(key);
    if (usd < LIMITS[kind][0] || usd > LIMITS[kind][1]) continue;
    usable.push({ usd, year: r.year, preferred: r.preferred });
  }
  usable.sort((a, b) => (b.preferred - a.preferred) || ((b.year ?? 0) - (a.year ?? 0)));
  return usable[0] || null;
}
const median = (xs) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.sqrt(s[m - 1] * s[m]);
};
const round3 = (x) => Number(x.toPrecision(3));

// Checks a reported value against revenue and employees (wide bounds: Nvidia is worth ~30× its
// revenue and ~$100M per employee; banks are worth far less than their revenue suggests).
// Net worth (book value) is far closer to revenue than market value can be, so its bound is tighter.
function plausible(v, c, rev, maxPerRevenue) {
  if (!v) return false;
  if (rev && (v / rev.usd > maxPerRevenue || v / rev.usd < 0.02)) return false;
  if (c.employees && (v / c.employees > 2.5e8 || v / c.employees < 1500)) return false;
  return true;
}

// Adds value, valueYear, valueKind, revenue, revenueYear to each company. Returns stats.
export function addValues(companies, finance) {
  let rejected = 0;
  for (const c of companies) {
    const f = finance[c.id] || {};
    c._r = pick(f.revenue, 'revenue');
    c._m = pick(f.market, 'market');
    c._e = pick(f.equity, 'equity');
    if (c._m && !plausible(c._m.usd, c, c._r, 45)) { c._m = null; rejected++; }
    if (c._e && !plausible(c._e.usd, c, c._r, 12)) { c._e = null; rejected++; }
    c._v = c._m || c._e; // reported value used to learn the estimation ratios
  }
  // Ratios learned from companies that report a market value.
  const ratio = (key, of) => {
    const all = [], bySector = {};
    for (const c of companies) {
      const base = of(c);
      if (!c._v || !base) continue;
      const x = c._v.usd / base;
      all.push(x);
      (bySector[c.sector] ??= []).push(x);
    }
    const overall = median(all);
    const out = {};
    for (const c of companies) out[c.sector] ??= (bySector[c.sector]?.length >= 12 ? median(bySector[c.sector]) : overall);
    return { overall, bySector: out, n: all.length };
  };
  const perRevenue = ratio('rev', (c) => c._r?.usd);
  const perEmployee = ratio('emp', (c) => c.employees);
  const stats = { market: 0, equity: 0, 'est-revenue': 0, 'est-employees': 0, 'est-type': 0 };
  for (const c of companies) {
    let v = null, year = null, kind = null;
    if (c._m) { v = c._m.usd; year = c._m.year; kind = 'market'; }
    else if (c._e) { v = c._e.usd; year = c._e.year; kind = 'equity'; }
    else if (c._r && perRevenue.bySector[c.sector]) { v = c._r.usd * perRevenue.bySector[c.sector]; year = c._r.year; kind = 'est-revenue'; }
    else if (c.employees && perEmployee.bySector[c.sector]) { v = c.employees * perEmployee.bySector[c.sector]; year = c.employeesYear; kind = 'est-employees'; }
    c.value = v ? round3(v) : null;
    c.valueYear = year;
    c.valueKind = kind;
    c.revenue = c._r ? round3(c._r.usd) : null;
    c.revenueYear = c._r?.year ?? null;
    delete c._m; delete c._e; delete c._r; delete c._v;
  }
  // Last resort: typical value of the type.
  const byType = {};
  for (const c of companies) if (c.value && c.valueKind !== 'est-type') (byType[c.sector] ??= []).push(c.value);
  for (const c of companies) {
    if (c.value) { stats[c.valueKind]++; continue; }
    c.value = round3(median(byType[c.sector] || [1e7]));
    c.valueYear = null;
    c.valueKind = 'est-type';
    stats['est-type']++;
  }
  stats.rejected = rejected;
  stats.ratios = {
    valuePerRevenue: Object.fromEntries(Object.entries(perRevenue.bySector).map(([k, x]) => [k, Number(x.toFixed(2))])),
    valuePerEmployee: Object.fromEntries(Object.entries(perEmployee.bySector).map(([k, x]) => [k, Math.round(x)])),
    learnedFrom: { revenue: perRevenue.n, employees: perEmployee.n }
  };
  return stats;
}
