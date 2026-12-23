// The maps defined in src/maps/*.js (one file each), in the order they appear on the home page
// within their group. To add a map: write src/maps/<key>.js (see an existing one), add its key
// here, run: node scripts/fetch-simple.mjs <key> && npm run build, then npm test.
export const SIMPLE_KEYS = [
  'youtubers', 'nobel',
  'museums', 'castles', 'skyscrapers', 'stadiums', 'statues',
  'universities', 'observatories',
  'mountains', 'lakes'
];

export const SIMPLE_MAPS = await Promise.all(SIMPLE_KEYS.map(async (key) => {
  const m = await import(`../src/maps/${key}.js`);
  for (const k of ['SECTORS', 'meta', 'source', 'default']) if (!m[k]) throw new Error(`src/maps/${key}.js has no "${k}" export`);
  if (m.default.key !== key) throw new Error(`src/maps/${key}.js: makeKind key "${m.default.key}" should be "${key}"`);
  return { key, SECTORS: m.SECTORS, meta: m.meta, source: m.source, valueDef: m.default.valueDef, kindFile: `src/maps/${key}.js` };
}));
