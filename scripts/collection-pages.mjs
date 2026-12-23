// Pages for the "collection" maps (scripts/collections.mjs), in the shape scripts/pages.mjs uses.
// Only maps whose data file exists are included (data/<key>.json, made by
// scripts/fetch-collection.mjs), so a map that has never been downloaded does not break the build.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { COLLECTIONS, EXTERNAL, PLACE_KINDS } from './collections.mjs';

// "castles and palaces" → "Castles and Palaces" (search-result titles).
const SMALL = new Set(['a', 'an', 'and', 'or', 'of', 'the', 'in', 'on', 'to', 'for', 'by', 'at', 'per']);
export const titleCase = (s) => s.replace(/&/g, 'and').split(' ').map((w, i) => (i && SMALL.has(w) ? w : w.replace(/^./, (x) => x.toUpperCase()))).join(' ');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIELDS = ['id', 'name', 'sector', 'status', 'description', 'country', 'place', 'placeKind', 'lat', 'lon', 'value', 'valueKind', 'facts', 'wikipedia', 'wiki', 'link'];

export function collectionPages(validateItems) {
  // External maps carry their types and size label in their data file.
  const external = EXTERNAL.filter((d) => existsSync(path.join(root, `data/${d.key}.json`))).map((d) => {
    const file = JSON.parse(readFileSync(path.join(root, `data/${d.key}.json`), 'utf8'));
    return { ...d, types: file.types, size: file.sizeLabel ? { label: file.sizeLabel } : null, external: true };
  });
  return [...COLLECTIONS.filter((d) => existsSync(path.join(root, `data/${d.key}.json`))), ...external].map((d) => {
    const types = d.types.map(({ key, name, short, color }) => ({ key, name, short, color }));
    const status = d.status ? { label: d.status.label, options: d.status.options.map(({ key, name }) => ({ key, name })) } : null;
    const noun = d.noun[1];
    return {
      key: d.key, out: `${d.key}.html`, navName: d.name, noun, group: d.category, types,
      data: `data/${d.key}.json`, listKey: 'items', makeData: d.external ? `node ${d.script} data/${d.key}.json` : `node scripts/fetch-collection.mjs ${d.key}`,
      fields: FIELDS,
      dictFields: ['sector', 'status', 'country', 'place', 'placeKind', 'valueKind'],
      docText: [
        d.external ? `     ${d.name.toUpperCase()} DATA (made by ${d.script}). ${d.credit}` : `     ${d.name.toUpperCase()} DATA (made by scripts/fetch-collection.mjs from scripts/collections.mjs)`,
        `     ${d.home}${d.external ? '' : ' From Wikidata (CC0).'}`,
        d.external ? '       id              the source’s own id; link = its record there (https)' : '       id              Wikidata id (Q…)',
        `       sector          type: ${types.map((t) => t.key).join(', ')}${status ? `; status: ${status.options.map((o) => o.key).join(', ')}` : ''}`,
        `       value           bubble size: ${d.size ? `${d.size.label} (valueKind measured), or the median when not known (valueKind typical); or ` : ''}the number of Wikipedia languages (valueKind coverage)`,
        '       country, place, placeKind, lat, lon   where it is shown and why',
        '       facts           [label, text] pairs for the card, all from Wikidata',
        '       wikipedia       number of Wikipedia language editions; wiki = English Wikipedia article name',
        ''
      ].join('\n'),
      // The kind module is made by the build from these settings and the data (its size scale).
      makeKind: (items) => {
        const sizeMode = items.some((c) => c.valueKind === 'coverage') ? 'coverage' : 'measured';
        const max = Math.max(1, ...items.map((c) => c.value || 0));
        const R = Math.min(2.2, Math.max(0.22, 11 / Math.sqrt(items.length)));
        return {
          key: d.key, noun: { one: d.noun[0], many: noun }, SECTORS: types, status,
          scale: { max, R, p: sizeMode === 'coverage' ? 0.6 : 0.4 },
          sizeMode, sizeLabel: d.size?.label || null, placeKinds: PLACE_KINDS, credit: d.credit || null
        };
      },
      validate: (items) => {
        const r = validateItems(items, types, (c, at, errors) => {
        if (!(c.value > 0)) errors.push(`${at}: missing size value`);
        if (!['measured', 'typical', 'coverage'].includes(c.valueKind)) errors.push(`${at}: bad valueKind`);
        if (!PLACE_KINDS[c.placeKind]) errors.push(`${at}: bad placeKind ${c.placeKind}`);
        if (status && !status.options.some((o) => o.key === c.status)) errors.push(`${at}: bad status ${c.status}`);
        if (d.external ? !(c.link == null || (typeof c.link.url === 'string' && /^https:\/\/[^\s]+$/.test(c.link.url) && typeof c.link.text === 'string')) : !/^Q\d+$/.test(c.id)) errors.push(`${at}: bad id or link`);
        if (c.facts != null && !(Array.isArray(c.facts) && c.facts.every((f) => Array.isArray(f) && f.length === 2 && f.every((s) => typeof s === 'string' && s.length <= 200)))) errors.push(`${at}: bad facts`);
        });
        // A map whose entries all fall in one type has a broken classification (a filter that does nothing).
        if (Array.isArray(items) && items.length >= 20 && types.length > 1 && items.every((c) => c.sector === items[0].sector)) r.errors.push(`every entry is of type ${items[0].sector}: the classification is broken`);
        return r;
      },
      text: {
        HOME: d.home, TITLE: d.title || `${titleCase(d.name)} Map: {N} ${titleCase(noun)} Worldwide`, H1: `${d.name} map`, DESCRIPTION: `${d.home} On a 3D globe, from Wikidata.`,
        STAGE_LABEL: `Globe of ${noun}.`, OVERLAY_LABEL: `${d.name} on a globe`,
        SEARCH_PLACEHOLDER: `Find ${d.noun[0] === d.noun[1] ? 'a name' : `a ${d.noun[0]}`}`.replace(/^Find a ([aeiou])/i, 'Find an $1'), SEARCH_LABEL: `Find ${noun} by name`,
        TYPES_LABEL: d.typesLabel || 'Type', SPONSOR_LABEL: 'Sponsor of the day',
        CREDITS: `Data: ${d.external ? d.credit.split(' (')[0].replace(/^\w+ from /, '') : 'Wikidata (CC0)'} · Earth: NASA Blue Marble · Borders: Natural Earth`
      }
    };
  });
}
