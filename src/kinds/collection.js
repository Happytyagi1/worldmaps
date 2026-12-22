// The generic kind for the "collection" maps (scripts/collections.mjs): one per map, made by
// scripts/build.mjs from the map's settings (types, status filter, size scale, wording).
// Every fact on the card comes from Wikidata and is shown as it is there; the only thing not
// measured is a bubble's size when the fact it is sized by is missing, and the card says so.
export default function makeKind(cfg) {
  const { max, R, p } = cfg.scale;
  const coverage = cfg.sizeMode === 'coverage';
  return {
    key: cfg.key,
    noun: cfg.noun,
    SECTORS: cfg.SECTORS,
    status: cfg.status || undefined,
    // Maps from other sources name their source in the card note (no 'Source unknown').
    ownSource: !!cfg.credit,
    // Radius in degrees grows with (value / largest)^p; R (the largest radius) is set from how many
    // entries the map has, so a map of 60 entries has bigger bubbles than one of 5,000.
    size: {
      basis: (c) => Math.max(max * 1e-4, c.value || 0),
      wr: (v) => R * Math.pow(v / max, p),
      mr: (v) => Math.max(1.4, 1.4 + 4.5 * Math.pow(v / max, p))
    },
    prepare(c, h) {
      return {
        url: c.wiki ? h.safeUrl(`https://en.wikipedia.org/wiki/${c.wiki}`, true) : null,
        sourceUrl: c.link?.url ? h.safeUrl(c.link.url, true) : null,
        importance: c.value || 0
      };
    },
    tip: (c) => `${c.sectorInfo.short} · ${c.place && c.place !== c.country ? `${c.place}, ` : ''}${c.country}`,
    searchMeta: (c) => c.country,
    card(c, h) {
      const { el, row } = h;
      if (c.description) h.body.append(el('p', 'desc', c.description.replace(/^./, (x) => x.toUpperCase())));
      for (const [label, value] of c.facts || []) row(label, value);
      const place = cfg.placeKinds[c.placeKind] || cfg.placeKinds.own;
      const where = c.place && c.place !== c.country ? `${c.place}, ${c.country}` : c.country;
      row(place.label, where);
      if (cfg.status && c.status) row(cfg.status.label, cfg.status.options.find((o) => o.key === c.status)?.name || c.status);
      if (cfg.credit) row('Bubble size', cfg.sizeLabel ? `by ${cfg.sizeLabel}` : `all the same: one per ${cfg.noun.one}`);
      else if (coverage) row('Bubble size', `covered in ${c.wikipedia} Wikipedia language${c.wikipedia === 1 ? '' : 's'}`);
      else if (c.valueKind === 'typical') {
        const box = el('span');
        box.append(el('span', 'est', `${cfg.sizeLabel} not known: shown at a typical size`));
        row('Bubble size', box);
      } else row('Bubble size', `by ${cfg.sizeLabel}`);
      h.done();
      if (c.url) h.siteLink(c.url, 'Wikipedia ↗');
      if (c.sourceUrl) h.siteLink(c.sourceUrl, c.link.text || 'Source ↗');
      h.note(cfg.credit ? `${cfg.credit} ` : `${place.note} `);
    }
  };
}
