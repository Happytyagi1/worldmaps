// Downloads the Moon and Mars maps from Wikidata (CC0): landers, rovers and crewed landings with
// coordinates on that body, plus its best-known named surface features (craters, maria, volcanoes…).
// Usage: node scripts/fetch-body-sites.mjs [moon|mars]   → data/moon.json, data/mars.json
// Coordinates are as Wikidata records them on that globe; longitudes are put in -180..180 (east positive).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sparql, sleep, qid } from './wd.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BODIES = { moon: { globe: 'Q405', name: 'Moon', minFeature: 25 }, mars: { globe: 'Q111', name: 'Mars', minFeature: 20 } };
// A landing (spacecraft, rover, crewed landing) by its classes; everything else with coordinates is a feature.
const LANDING = /lander|rover|spacecraft|space probe|mission|spaceflight|landing|lunar module|impactor|robotic|sample return/i;
const today = new Date().toISOString().slice(0, 10);
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BODIES);
let failed = 0;
for (const key of wanted) {
  const b = BODIES[key];
  if (!b) throw new Error(`Unknown body "${key}"`);
  console.log(`${key}…`);
  try {
    const rows = await sparql(`SELECT ?item ?lat ?lon ?sl ?label ?desc ?enwiki (GROUP_CONCAT(DISTINCT ?tl; separator="|") AS ?classes) WHERE {
      ?item p:P625 ?st . ?st psv:P625 ?v . ?st wikibase:rank ?rank . FILTER(?rank != wikibase:DeprecatedRank)
      ?v wikibase:geoGlobe wd:${b.globe} ; wikibase:geoLatitude ?lat ; wikibase:geoLongitude ?lon .
      ?item wikibase:sitelinks ?sl .
      OPTIONAL { ?item wdt:P31 ?t . ?t rdfs:label ?tl FILTER(LANG(?tl) = "en") }
      OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "en") }
      OPTIONAL { ?item schema:description ?desc FILTER(LANG(?desc) = "en") }
      OPTIONAL { ?enwiki schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> }
    } GROUP BY ?item ?lat ?lon ?sl ?label ?desc ?enwiki`);
    const seen = new Set();
    const items = [];
    for (const r of rows) {
      const id = qid(r.item.value);
      if (seen.has(id) || !r.label) continue;
      const classes = r.classes?.value || '';
      const landing = LANDING.test(`${classes} ${r.desc?.value || ''}`);
      const sl = Number(r.sl.value);
      if (!landing && sl < b.minFeature) continue;
      let lon = Number(r.lon.value), lat = Number(r.lat.value);
      if (lon > 180) lon -= 360;
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) continue;
      seen.add(id);
      items.push({
        id, name: r.label.value, sector: landing ? 'landing' : 'feature', country: b.name,
        lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4,
        description: r.desc?.value || null, value: sl,
        wiki: r.enwiki?.value.startsWith('https://en.wikipedia.org/wiki/') ? r.enwiki.value.slice(30) : null
      });
    }
    items.sort((x, y) => (x.sector === y.sector ? y.value - x.value : x.sector === 'landing' ? -1 : 1));
    if (items.length < 10) throw new Error(`only ${items.length} sites`);
    mkdirSync(path.join(root, 'data'), { recursive: true });
    writeFileSync(path.join(root, `data/${key}.json`), JSON.stringify({ generated: today, source: 'Wikidata (CC0)', items }));
    console.log(`  ${items.length} sites: ${items.filter((i) => i.sector === 'landing').length} landings (${items.filter((i) => i.sector === 'landing').slice(0, 6).map((i) => i.name).join(', ')}), ${items.filter((i) => i.sector === 'feature').length} features`);
  } catch (err) {
    console.error(`  ${key} failed: ${err.message}`);
    failed++;
  }
  await sleep(1000);
}
process.exit(failed ? 1 : 0);
