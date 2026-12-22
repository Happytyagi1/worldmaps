// Turning Wikidata amounts ({amount, code, year, preferred}) into one US$ figure.
import { USD_PER_UNIT } from './finance.mjs';

// The figure to use: preferred rank first, then the most recent year, then (same year) the largest
// (e.g. worldwide rather than one country's box office). Figures outside [lo, hi] US$ are dropped
// as entry errors. Returns { usd, year } or null.
export function bestUsd(list, lo, hi) {
  const usable = [];
  for (const r of list || []) {
    const rate = USD_PER_UNIT[r.code];
    if (!rate) continue;
    const usd = r.amount * rate;
    if (usd >= lo && usd <= hi) usable.push({ ...r, usd });
  }
  if (!usable.length) return null;
  usable.sort((a, b) => (b.preferred - a.preferred) || ((b.year || 0) - (a.year || 0)) || (b.usd - a.usd));
  return { usd: Math.round(usable[0].usd), year: usable[0].year || null };
}
// Largest plausible figure (for box office, where several partial figures are common).
export function maxUsd(list, lo, hi) {
  let best = null;
  for (const r of list || []) {
    const rate = USD_PER_UNIT[r.code];
    if (!rate) continue;
    const usd = r.amount * rate;
    if (usd >= lo && usd <= hi && (!best || usd > best.usd)) best = { usd: Math.round(usd), year: r.year || null };
  }
  return best;
}
export const median = (xs) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
export const notQid = (s) => typeof s === 'string' && s && !/^Q\d+$/.test(s);
