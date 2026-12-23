// The shared "kind" for the maps defined in src/maps/*.js: one bubble per item, coloured by its
// type and sized by one real value (a lake's area, a skyscraper's height, a YouTuber's subscribers…).
// Each src/maps/<key>.js calls makeKind() with its definition; see src/maps/README.md.

// How a value is written, by unit.
const UNITS = {
  km2: (v, fmt) => `${fmt.format(Math.round(v))} km²`,
  m: (v, fmt) => `${fmt.format(Math.round(v))} m`,
  count: (v, fmt) => (v >= 1e9 ? `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)} billion` : v >= 1e6 ? `${(v / 1e6).toFixed(v >= 1e7 ? 0 : 1)} million` : fmt.format(Math.round(v))),
  langs: (v) => `${v} language${v === 1 ? '' : 's'}`,
  prizes: (v) => (v === 1 ? '1 prize' : `${v} prizes`)
};
// Every country it is in (most items: one).
export const countriesOf = (c) => (Array.isArray(c.countries) && c.countries.length ? c.countries : [c.country]);
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
export const formatValue = (unit, v, fmt) => (UNITS[unit] || UNITS.count)(v, fmt);

// def: { key, noun: {one, many}, types: [{key, name, short, color}], value: {label, unit, note?},
//        size: {exp?, minPx?, max?}, place?: {label, note?}, year?: label, cardNote }
export function makeKind(def) {
  const exp = def.size?.exp ?? 0.4, maxR = def.size?.max ?? 0.3;
  let top = 1;
  const kind = {
    key: def.key,
    noun: def.noun,
    SECTORS: def.types,
    // The value's label and unit, for the text list pages (scripts/pages.mjs).
    valueDef: def.value,
    // Radius in degrees grows with (value / the map's biggest value)^exp, up to max (0.3°): the
    // biggest bubble is the same size on most maps, and exp sets how much smaller the rest are.
    // A map of many items packed close together (mountains in a range) needs a smaller max, or
    // they cannot all sit near their true place.
    size: {
      basis: (c) => c.value,
      wr: (v) => maxR * Math.pow(Math.max(v, top * 1e-6) / top, exp),
      mr: (v) => Math.max(1.2, (def.size?.minPx ?? 1.2) + 3.2 * Math.pow(v / top, exp))
    },
    prepare(c, h) {
      if (!(c.value > 0)) return null;
      return { url: c.wiki ? h.safeUrl(`https://en.wikipedia.org/wiki/${c.wiki}`, true) : null, importance: c.value * (1 + (c.wikipedia || 0) / 50) };
    },
    link(items) { top = Math.max(1, ...items.map((c) => c.value)); },
    tip: (c) => `${formatValue(def.value.unit, c.value, new Intl.NumberFormat('en-US'))} · ${countriesOf(c).join(', ')}`,
    searchMeta: (c) => (c.countries ? c.countries.join(', ') : [c.city, c.country].filter(Boolean).join(', ')),
    card(c, h) {
      const { el, row, fmt } = h;
      if (c.description) h.body.append(el('p', 'desc', c.description.replace(/^./, (x) => x.toUpperCase())));
      const v = el('span');
      v.append(el('span', null, formatValue(def.value.unit, c.value, fmt)));
      if (c.valueYear) v.append(el('span', 'muted', ` (${c.valueYear})`));
      row(def.value.label, v);
      if (c.year != null && def.year) row(def.year, c.year < 0 ? `${-c.year} BC` : String(c.year));
      if (c.extra && def.extra) row(def.extra, c.extra);
      // On a border (Lake Superior): every country, not one town.
      const where = c.countries ? andList(c.countries) : [c.city, c.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ');
      if (where) row(def.place?.label || 'Location', where);
      h.done();
      if (c.url) h.siteLink(c.url, 'Wikipedia ↗');
      h.note(def.cardNote);
    }
  };
  return kind;
}
