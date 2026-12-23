// The "collection" maps: every map that is one Wikidata query away (craters, waterfalls, battles,
// theme parks…). Each entry here becomes data/<key>.json (scripts/fetch-collection.mjs) and
// <key>.html (scripts/build.mjs), using the generic kind in src/kinds/collection.js.
//
// An entry:
//   key, name (shown on the home page), category (home page section), noun [one, many], home (one line)
//   where   SPARQL that binds ?item and ?coord (a WKT point on Earth), and optionally ?place (the item
//           whose coordinates are used) and ?pk (how it is placed: a key of PLACE_KINDS)
//   minSl   least number of Wikipedia/Wikimedia sitelinks (filters out obscure entries); limit: most items
//   facts   [{ key, label, prop, kind }]: kind is len (metres), area (m²), speed (m/s), num, money,
//           year, item (labels, comma separated); 'num'/'len'… keep the largest value, 'year' the earliest
//   types   the colour groups ([key, name, short, regex]); an entry's type is the first whose regex
//           matches its classes (labels of typeProp, default P31), description and name, else the last
//   classify(x) optional: returns a type key from x = { classes, desc, name, f (facts), continent }
//   size    { fact, label } sizes bubbles by a measured fact; entries without it are shown at the
//           typical (median) size, and say so. Without size, bubbles are sized by Wikipedia coverage.
//   status  optional second filter: { label, options: [{ key, name, re }] } matched like types
// Every value shown comes from Wikidata. Nothing is estimated except where the card says so.

const PALETTE = ['#22d3ee', '#facc15', '#f97316', '#d946ef', '#84cc16', '#6366f1', '#f43f5e', '#2dd4bf', '#c08457', '#e2e8f0'];
const OTHER = '#94a3b8';
// types([[key, name, short, re], …]): colours in order; the last one is the catch-all (grey).
const types = (list) => list.map(([key, name, short, re], i) => ({ key, name, short, color: i === list.length - 1 ? OTHER : PALETTE[i % PALETTE.length], re: re || null }));

// Placement wording on the card (pk values in the queries).
export const PLACE_KINDS = {
  own: { label: 'Location', note: 'Placed at its coordinates on Wikidata.' },
  location: { label: 'Location', note: 'Placed at the place it is recorded in on Wikidata.' },
  hq: { label: 'Headquarters', note: 'Placed at its headquarters.' },
  venue: { label: 'Home ground', note: 'Placed at its home ground.' },
  founded: { label: 'Founded in', note: 'Placed where it was founded (its headquarters is not on record).' },
  origin: { label: 'Origin', note: 'Placed at its place of origin.' },
  'origin-country': { label: 'Country of origin', note: 'Placed at the capital of its country of origin (a more precise place of origin is not on record).' },
  capital: { label: 'Capital', note: 'Placed at its capital.' },
  range: { label: 'Lives in', note: 'Placed at the place it is endemic to, or its range, as recorded on Wikidata.' },
  setting: { label: 'Story set in', note: 'Placed where the story is set.' },
  birth: { label: 'Born in', note: 'Placed at their place of birth.' },
  host: { label: 'Host city', note: 'Placed at the host city.' },
  designer: { label: 'Designer born in', note: 'Placed at the birthplace of its designer (where its developer is based is not on record).' }
};

// Continents, for maps coloured by region (from the country's continent on Wikidata).
const CONTINENTS = types([
  ['europe', 'Europe', 'Europe', /europe/],
  ['asia', 'Asia', 'Asia', /asia/],
  ['africa', 'Africa', 'Africa', /africa/],
  ['namerica', 'North and Central America', 'North America', /north america|central america|caribbean/],
  ['samerica', 'South America', 'South America', /south america/],
  ['oceania', 'Oceania', 'Oceania', /oceania|australia/],
  ['other', 'Other or unknown', 'Other', null]
]);
const byContinent = (x) => (CONTINENTS.find((t) => t.re && t.re.test((x.continent || '').toLowerCase()))?.key || 'other');

// Eras, from a year (negative = BC).
const eraTypes = types([
  ['ancient', 'Ancient (before 500)', 'Ancient', null],
  ['medieval', 'Medieval (500–1499)', 'Medieval', null],
  ['early', 'Early modern (1500–1799)', 'Early modern', null],
  ['c19', '19th century', '1800s', null],
  ['c20', '20th century and later', '1900s +', null],
  ['unknown', 'Date unknown', 'Unknown', null]
]);
const era = (y) => (y == null ? 'unknown' : y < 500 ? 'ancient' : y < 1500 ? 'medieval' : y < 1800 ? 'early' : y < 1900 ? 'c19' : 'c20');

// Bands of a measured fact: bands(f, [[limit, key], …], 'unknown').
const band = (v, list, none) => (v == null ? none : (list.find(([lim]) => v >= lim) || list[list.length - 1])[1]);

// Animal and plant groups, from the Wikidata description ("species of bird", "species of plant"…).
const LIFE = types([
  ['mammal', 'Mammals', 'Mammals', /mammal|\bbat\b|rodent|primate|marsupial|whale|dolphin|antelope|deer/],
  ['bird', 'Birds', 'Birds', /\bbird|parrot|\bowl\b|pigeon|\bduck|hummingbird|passerine|\brail\b/],
  ['reptile', 'Reptiles', 'Reptiles', /reptile|lizard|snake|turtle|tortoise|gecko|skink|crocodil|iguana/],
  ['amphibian', 'Amphibians', 'Amphibians', /amphibian|\bfrog|\btoad|salamander|newt|caecilian/],
  ['fish', 'Fish', 'Fish', /\bfish|shark|\bray\b|cichlid|catfish|carp|goby|killifish/],
  ['insect', 'Insects and other invertebrates', 'Invertebrates', /insect|beetle|butterfl|\bmoth|\bbee\b|\bant\b|dragonfl|spider|snail|mollus|crab|crustacean|arthropod|invertebrate|worm|coral|gastropod|bivalve|mussel/],
  ['plant', 'Plants and fungi', 'Plants & fungi', /plant|tree|shrub|\bherb|flower|orchid|\bfern|moss|palm|cactus|fung|lichen|alga|grass/],
  ['other', 'Other life', 'Other', null]
]);

// The five biggest European football leagues: [Wikidata id, key, name, short name].
const BIG5 = [['Q9448', 'pl', 'Premier League', 'Premier League'], ['Q324867', 'laliga', 'La Liga', 'La Liga'], ['Q82595', 'bundesliga', 'Bundesliga', 'Bundesliga'], ['Q15804', 'seriea', 'Serie A', 'Serie A'], ['Q13394', 'ligue1', 'Ligue 1', 'Ligue 1']];

// Shared query pieces.
const ownCoord = '?item wdt:P625 ?coord . BIND("own" AS ?pk)';
const originPlace = `{ ?item wdt:P1071 ?place . ?place wdt:P625 ?coord . BIND("origin" AS ?pk) }
  UNION { ?item wdt:P495 ?c . ?c wdt:P36 ?place . ?place wdt:P625 ?coord . BIND("origin-country" AS ?pk) }`;
const hqPlace = `{ ?item wdt:P159 ?place . ?place wdt:P625 ?coord . BIND("hq" AS ?pk) }
  UNION { ?item wdt:P740 ?place . ?place wdt:P625 ?coord . BIND("founded" AS ?pk) }`;

export const COLLECTIONS = [
  // ------------------------------------------------------------------ Space
  {
    key: 'craters', name: 'Impact craters', category: 'Space', noun: ['crater', 'craters'],
    home: 'Craters left on Earth by asteroids and comets, sized by diameter.',
    where: `?item wdt:P31/wdt:P279* wd:Q55818 . ${ownCoord}`,
    minSl: 1, limit: 3000,
    facts: [{ key: 'diameter', label: 'Diameter', prop: 'P2386', kind: 'len' }, { key: 'age', label: 'Age', prop: 'P7584', kind: 'num' }],
    size: { fact: 'diameter', label: 'diameter' },
    types: types([['giant', '50 km or more across', '50 km +'], ['large', '10–50 km across', '10–50 km'], ['medium', '1–10 km across', '1–10 km'], ['small', 'Under 1 km across', 'Under 1 km'], ['unknown', 'Size not known', 'Unknown']]),
    classify: (x) => band(x.f.diameter, [[50e3, 'giant'], [10e3, 'large'], [1e3, 'medium'], [0, 'small']], 'unknown')
  },
  {
    key: 'space-agencies', name: 'Space agencies', category: 'Space', noun: ['space agency', 'space agencies'],
    home: 'The world’s space agencies at their headquarters, sized by budget where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q17505024 . ${hqPlace} UNION { ${ownCoord} }`,
    minSl: 1, limit: 400,
    facts: [{ key: 'budget', label: 'Budget', prop: 'P2769', kind: 'money' }, { key: 'founded', label: 'Founded', prop: 'P571', kind: 'year' }, { key: 'employees', label: 'Employees', prop: 'P1128', kind: 'num' }],
    size: { fact: 'budget', label: 'budget' },
    types: types([['intl', 'International', 'International', /international|intergovernmental|european|regional|african|asia-pacific|arab/], ['national', 'National', 'National', /agency|government|national|state|federal|ministry|space/], ['other', 'Other', 'Other']])
  },
  // ------------------------------------------------------------------ Animals and nature
  {
    key: 'endangered', name: 'Endangered species', category: 'Nature', noun: ['species', 'species'],
    home: 'Critically endangered and endangered species, at the place they are found (IUCN Red List status on Wikidata).',
    where: `VALUES ?st { wd:Q219127 wd:Q11394 } ?item wdt:P141 ?st .
      { ?item wdt:P183 ?place . } UNION { ?item wdt:P9714 ?place . }
      ?place wdt:P625 ?coord . BIND("range" AS ?pk)`,
    minSl: 2, limit: 6000, typeProp: 'P141',
    facts: [{ key: 'status', label: 'IUCN status', prop: 'P141', kind: 'item' }, { key: 'taxon', label: 'Scientific name', prop: 'P225', kind: 'text' }, { key: 'range', label: 'Found in', prop: 'P183', kind: 'item' }],
    types: LIFE, classify: (x) => LIFE.find((t) => t.re && t.re.test(`${x.desc} ${x.name}`.toLowerCase()))?.key || 'other',
    status: { label: 'IUCN status', options: [{ key: 'cr', name: 'Critically endangered', re: /critically/ }, { key: 'en', name: 'Endangered', re: /endangered/ }] }
  },
  {
    key: 'extinct', name: 'Extinct animals', category: 'Nature', noun: ['species', 'species'],
    home: 'Animals and plants that are extinct, or extinct in the wild, at the place they lived.',
    where: `VALUES ?st { wd:Q237350 wd:Q239509 } ?item wdt:P141 ?st .
      { ?item wdt:P183 ?place . } UNION { ?item wdt:P9714 ?place . }
      ?place wdt:P625 ?coord . BIND("range" AS ?pk)`,
    minSl: 1, limit: 4000, typeProp: 'P141',
    facts: [{ key: 'status', label: 'IUCN status', prop: 'P141', kind: 'item' }, { key: 'taxon', label: 'Scientific name', prop: 'P225', kind: 'text' }, { key: 'range', label: 'Lived in', prop: 'P183', kind: 'item' }, { key: 'last', label: 'Last seen', prop: 'P582', kind: 'year' }],
    types: LIFE, classify: (x) => LIFE.find((t) => t.re && t.re.test(`${x.desc} ${x.name}`.toLowerCase()))?.key || 'other',
    status: { label: 'Status', options: [{ key: 'extinct', name: 'Extinct', re: /^extinct$|extinct(?! in the wild)/ }, { key: 'wild', name: 'Extinct in the wild', re: /in the wild/ }] }
  },
  {
    key: 'dog-breeds', name: 'Dog breeds', category: 'Nature', noun: ['dog breed', 'dog breeds'],
    home: 'Dog breeds where they come from, coloured by continent.',
    where: `?item wdt:P31 wd:Q39367 . ${originPlace}`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }, { key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }, { key: 'mass', label: 'Weight', prop: 'P2067', kind: 'mass' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'cat-breeds', name: 'Cat breeds', category: 'Nature', noun: ['cat breed', 'cat breeds'],
    home: 'Cat breeds where they come from, coloured by continent.',
    where: `?item wdt:P31 wd:Q43577 . ${originPlace}`,
    minSl: 1, limit: 600,
    facts: [{ key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'trees', name: 'Remarkable trees', category: 'Nature', noun: ['tree', 'trees'], maxR: 0.04,
    home: 'Famous, ancient and giant individual trees, sized by height where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q811534 . ${ownCoord}`,
    minSl: 1, limit: 4000,
    facts: [{ key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }, { key: 'planted', label: 'Dates from', prop: 'P571', kind: 'year' }, { key: 'taxon', label: 'Species', prop: 'P171', kind: 'item' }, { key: 'girth', label: 'Girth', prop: 'P2043', kind: 'len' }],
    size: { fact: 'height', label: 'height' },
    types: types([['oak', 'Oaks', 'Oaks', /\boak|quercus/], ['conifer', 'Conifers (yew, pine, sequoia, cedar…)', 'Conifers', /yew|taxus|pine|pinus|sequoia|redwood|cedar|cedrus|cypress|fir\b|spruce|larch|juniper|araucaria|kauri|ginkgo/], ['lime', 'Limes and lindens', 'Limes', /lime|linden|tilia/], ['olive', 'Olives and figs', 'Olives & figs', /olive|olea|\bfig\b|ficus|banyan/], ['baobab', 'Baobabs', 'Baobabs', /baobab|adansonia/], ['other', 'Other trees', 'Other']])
  },
  // ------------------------------------------------------------------ Extreme Earth
  {
    key: 'waterfalls', name: 'Waterfalls', category: 'Extreme Earth', noun: ['waterfall', 'waterfalls'],
    home: 'The world’s waterfalls, sized by height where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q34038 . ${ownCoord}`,
    minSl: 2, limit: 5000,
    facts: [{ key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }, { key: 'river', label: 'River', prop: 'P201', kind: 'item' }],
    size: { fact: 'height', label: 'height' },
    types: types([['huge', '500 m or higher', '500 m +'], ['tall', '200–500 m', '200–500 m'], ['mid', '50–200 m', '50–200 m'], ['low', 'Under 50 m', 'Under 50 m'], ['unknown', 'Height not known', 'Unknown']]),
    classify: (x) => band(x.f.height, [[500, 'huge'], [200, 'tall'], [50, 'mid'], [0, 'low']], 'unknown')
  },
  {
    key: 'caves', name: 'Caves', category: 'Extreme Earth', noun: ['cave', 'caves'],
    home: 'Caves and cave systems, sized by depth where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q35509 . ${ownCoord}`,
    minSl: 3, limit: 5000,
    facts: [{ key: 'depth', label: 'Depth', prop: 'P4511', kind: 'len' }, { key: 'length', label: 'Length', prop: 'P2043', kind: 'len' }],
    size: { fact: 'depth', label: 'depth' },
    types: types([['deep', '1,000 m deep or more', '1,000 m +'], ['mid', '200–1,000 m deep', '200–1,000 m'], ['shallow', 'Under 200 m deep', 'Under 200 m'], ['unknown', 'Depth not known', 'Unknown']]),
    classify: (x) => band(x.f.depth, [[1000, 'deep'], [200, 'mid'], [0, 'shallow']], 'unknown')
  },
  {
    key: 'ocean-deeps', name: 'Deepest ocean points', category: 'Extreme Earth', noun: ['deep', 'deeps'],
    home: 'Ocean trenches, deeps and basins, sized by how deep they go.',
    where: `VALUES ?cls { wd:Q119253 wd:Q570554 wd:Q963729 } ?item wdt:P31 ?cls . ${ownCoord}`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'depth', label: 'Deepest point', prop: 'P4511', kind: 'len' }, { key: 'elev', label: 'Lowest point', prop: 'P2044', kind: 'len', min: true }, { key: 'length', label: 'Length', prop: 'P2043', kind: 'len' }],
    size: { fact: 'deep', label: 'depth' },
    derive: (f) => ({ deep: f.depth ?? (f.elev < 0 ? -f.elev : null) }),
    types: types([['trench', 'Trenches', 'Trenches', /trench/], ['deep', 'Deeps and abyssal plains', 'Deeps & plains', /deep|abyss|plain|basin/], ['canyon', 'Submarine canyons', 'Canyons', /canyon/], ['other', 'Other', 'Other']])
  },
  {
    key: 'tornadoes', name: 'Tornadoes', category: 'Extreme Earth', noun: ['tornado', 'tornadoes'],
    home: 'Recorded tornadoes and tornado outbreaks, sized by deaths where they are known.',
    where: `VALUES ?cls { wd:Q8081 wd:Q2696963 wd:Q7826011 } ?item wdt:P31 ?cls . { ${ownCoord} } UNION { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'date', label: 'Date', prop: 'P585', kind: 'year' }, { key: 'deaths', label: 'Deaths', prop: 'P1120', kind: 'num' }, { key: 'injured', label: 'Injured', prop: 'P1339', kind: 'num' }],
    size: { fact: 'deaths', label: 'deaths' },
    types: types([['outbreak', 'Tornado outbreaks', 'Outbreaks', /outbreak/], ['tornado', 'Single tornadoes', 'Tornadoes', /tornado/], ['other', 'Other', 'Other']])
  },
  {
    key: 'tsunamis', name: 'Tsunamis', category: 'Extreme Earth', noun: ['tsunami', 'tsunamis'],
    home: 'Tsunamis and the earthquakes that caused them, sized by deaths where they are known.',
    where: `{ ?item wdt:P31 wd:Q8070 . } UNION { ?item wdt:P31 wd:Q7944 ; wdt:P1542 ?ts . ?ts wdt:P31 wd:Q8070 . } UNION { ?item wdt:P31 wd:Q7944 ; wdt:P1542 wd:Q8070 . }
      { ${ownCoord} } UNION { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 2, limit: 1000,
    facts: [{ key: 'date', label: 'Date', prop: 'P585', kind: 'year' }, { key: 'deaths', label: 'Deaths', prop: 'P1120', kind: 'num' }, { key: 'magnitude', label: 'Magnitude', prop: 'P2528', kind: 'num' }],
    size: { fact: 'deaths', label: 'deaths' },
    types: types([['tsunami', 'Tsunamis', 'Tsunamis', /tsunami/], ['quake', 'Earthquakes that caused a tsunami', 'Earthquakes', /earthquake/], ['other', 'Other', 'Other']])
  },
  {
    key: 'volcanoes', name: 'Volcanoes', category: 'Extreme Earth', noun: ['volcano', 'volcanoes'],
    home: 'The world’s volcanoes, sized by height above sea level.',
    where: `?item wdt:P31/wdt:P279* wd:Q8072 . ${ownCoord}`,
    minSl: 3, limit: 4000,
    facts: [{ key: 'elevation', label: 'Height above sea level', prop: 'P2044', kind: 'len' }, { key: 'eruption', label: 'Last eruption', prop: 'P8008', kind: 'year', max: true }],
    size: { fact: 'elevation', label: 'height above sea level' },
    types: types([['strato', 'Stratovolcanoes', 'Stratovolcanoes', /stratovolcano|composite/], ['shield', 'Shield volcanoes', 'Shield', /shield/], ['caldera', 'Calderas', 'Calderas', /caldera/], ['submarine', 'Submarine volcanoes', 'Submarine', /submarine|seamount/], ['field', 'Volcanic fields and cones', 'Fields & cones', /field|cinder|cone|scoria|maar|lava dome|dome/], ['other', 'Other volcanoes', 'Other']])
  },
  // ------------------------------------------------------------------ History
  {
    key: 'empires', name: 'Empires', category: 'History', noun: ['empire', 'empires'],
    home: 'Empires of history at their capitals, sized by the largest area they covered.',
    where: `?item wdt:P31/wdt:P279* wd:Q48349 . { ?item wdt:P36 ?place . ?place wdt:P625 ?coord . BIND("capital" AS ?pk) } UNION { ${ownCoord} }`,
    minSl: 3, limit: 800,
    facts: [{ key: 'start', label: 'Began', prop: 'P571', kind: 'year' }, { key: 'end', label: 'Ended', prop: 'P576', kind: 'year', max: true }, { key: 'area', label: 'Area', prop: 'P2046', kind: 'area' }, { key: 'capital', label: 'Capital', prop: 'P36', kind: 'item' }],
    size: { fact: 'area', label: 'area' },
    types: eraTypes, classify: (x) => era(x.f.end ?? x.f.start), eraNote: 'by when it ended'
  },
  {
    key: 'former-countries', name: 'Countries that no longer exist', category: 'History', noun: ['former country', 'former countries'],
    home: 'States, kingdoms and republics that no longer exist, at their old capitals.',
    where: `?item wdt:P31/wdt:P279* wd:Q3024240 ; wdt:P576 [] . { ?item wdt:P36 ?place . ?place wdt:P625 ?coord . BIND("capital" AS ?pk) } UNION { ${ownCoord} }`,
    minSl: 4, limit: 4000,
    facts: [{ key: 'start', label: 'Founded', prop: 'P571', kind: 'year' }, { key: 'end', label: 'Ended', prop: 'P576', kind: 'year', max: true }, { key: 'capital', label: 'Capital', prop: 'P36', kind: 'item' }, { key: 'replaced', label: 'Replaced by', prop: 'P1366', kind: 'item' }],
    types: eraTypes, classify: (x) => era(x.f.end), eraNote: 'by when it ended'
  },
  {
    key: 'battles', name: 'Famous battles', category: 'History', noun: ['battle', 'battles'],
    home: 'Battles through history, coloured by era and sized by how widely they are written about.',
    where: `?item wdt:P31/wdt:P279* wd:Q178561 . { ${ownCoord} } UNION { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 8, limit: 5000,
    facts: [{ key: 'date', label: 'Date', prop: 'P585', kind: 'year' }, { key: 'start', label: 'Began', prop: 'P580', kind: 'year' }, { key: 'war', label: 'Part of', prop: 'P361', kind: 'item' }, { key: 'deaths', label: 'Deaths', prop: 'P1120', kind: 'num' }],
    types: eraTypes, classify: (x) => era(x.f.date ?? x.f.start)
  },
  {
    key: 'world-heritage', name: 'Wonders and monuments', category: 'History', noun: ['World Heritage Site', 'World Heritage Sites'],
    home: 'UNESCO World Heritage Sites: ancient wonders, monuments and natural marvels.',
    where: `?item wdt:P1435 wd:Q9259 . ${ownCoord}`,
    minSl: 2, limit: 2500, typeProp: 'P2614',
    facts: [{ key: 'inscribed', label: 'Inscribed', prop: 'P1435', kind: 'year', qualifier: 'P580' }, { key: 'area', label: 'Area', prop: 'P2046', kind: 'area' }],
    types: types([['mixed', 'Cultural and natural', 'Mixed'], ['natural', 'Natural', 'Natural'], ['cultural', 'Cultural', 'Cultural'], ['other', 'Not recorded', 'Other']]),
    classify: (x) => {
      const c = x.classes.join(' ');
      const nat = /\((vii|viii|ix|x)\)/i.test(c), cul = /\((i|ii|iii|iv|v|vi)\)/i.test(c);
      return nat && cul ? 'mixed' : nat ? 'natural' : cul ? 'cultural' : 'other';
    }
  },
  {
    key: 'pyramids', name: 'Pyramids', category: 'History', noun: ['pyramid', 'pyramids'],
    home: 'Pyramids around the world, from Egypt and Sudan to Mexico and China, sized by height.',
    where: `?item wdt:P31/wdt:P279* wd:Q12516 . ${ownCoord}`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }, { key: 'built', label: 'Built', prop: 'P571', kind: 'year' }],
    size: { fact: 'height', label: 'height' },
    types: types([['egypt', 'Egyptian', 'Egypt', /egypt/], ['nubia', 'Nubian (Sudan)', 'Nubia', /sudan|nubia|meroe|kush/], ['meso', 'Mesoamerican and Andean', 'Americas', /mexico|guatemala|belize|honduras|peru|maya|aztec|mesoamerica/], ['other', 'Other', 'Other']])
  },
  {
    key: 'heists', name: 'Famous heists', category: 'History', noun: ['heist', 'heists'],
    home: 'Famous robberies and thefts, from bank jobs to stolen art.',
    where: `VALUES ?cls { wd:Q53706 wd:Q2727213 wd:Q1756454 wd:Q806824 wd:Q7832904 } ?item wdt:P31 ?cls . { ${ownCoord} } UNION { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 3, limit: 800,
    facts: [{ key: 'date', label: 'Date', prop: 'P585', kind: 'year' }],
    types: types([['bank', 'Bank and cash robberies', 'Banks & cash', /bank|cash|vault|armou?red|depot|money/], ['art', 'Art thefts', 'Art', /art|painting|museum|gallery/], ['jewel', 'Jewels and gold', 'Jewels & gold', /jewel|diamond|gold|gem/], ['train', 'Train and mail robberies', 'Trains & mail', /train|mail|rail/], ['other', 'Other thefts', 'Other']])
  },
  // ------------------------------------------------------------------ Entertainment
  {
    key: 'anime', name: 'Anime settings', category: 'Entertainment', noun: ['anime', 'anime'],
    home: 'Anime series and films at the real places where their stories are set.',
    where: `VALUES ?cls { wd:Q63952888 wd:Q20650540 wd:Q1107 } ?item wdt:P31 ?cls ; wdt:P840 ?place . ?place wdt:P625 ?coord . BIND("setting" AS ?pk)`,
    minSl: 2, limit: 3000,
    facts: [{ key: 'start', label: 'First aired', prop: 'P580', kind: 'year' }, { key: 'date', label: 'Released', prop: 'P577', kind: 'year' }, { key: 'studio', label: 'Studio', prop: 'P272', kind: 'item' }, { key: 'setIn', label: 'Story set in', prop: 'P840', kind: 'item' }],
    types: types([['film', 'Anime films', 'Films', /film/], ['series', 'Anime series', 'Series', /series|television|anime/], ['other', 'Other', 'Other']])
  },
  {
    key: 'superheroes', name: 'Superhero home towns', category: 'Entertainment', noun: ['superhero', 'superheroes'],
    home: 'Superheroes at the real places where they were born or live in their stories.',
    where: `?item wdt:P106 wd:Q188784 .
      { ?item wdt:P19 ?place . BIND("birth" AS ?pk) } UNION { ?item wdt:P551 ?place . BIND("location" AS ?pk) } ?place wdt:P625 ?coord .`,
    minSl: 2, limit: 2000, typeProp: 'P1080',
    facts: [{ key: 'universe', label: 'Universe', prop: 'P1080', kind: 'item' }, { key: 'creator', label: 'Created by', prop: 'P170', kind: 'item' }, { key: 'first', label: 'First appeared in', prop: 'P4584', kind: 'item' }],
    types: types([['marvel', 'Marvel', 'Marvel', /marvel/], ['dc', 'DC', 'DC', /\bdc\b|dc universe|dc comics/], ['other', 'Other publishers', 'Other']])
  },
  {
    key: 'theme-parks', name: 'Theme parks', category: 'Entertainment', noun: ['park', 'parks'],
    home: 'Theme parks, amusement parks and water parks around the world.',
    where: `?item wdt:P31/wdt:P279* wd:Q194195 . ${ownCoord}`,
    minSl: 2, limit: 4000,
    facts: [{ key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'visitors', label: 'Visitors a year', prop: 'P1174', kind: 'num' }, { key: 'owner', label: 'Owned by', prop: 'P127', kind: 'item' }],
    size: { fact: 'visitors', label: 'visitors a year' },
    types: types([['theme', 'Theme parks', 'Theme parks', /theme park/], ['water', 'Water parks', 'Water parks', /water park|aquapark/], ['amusement', 'Amusement parks', 'Amusement parks', /amusement|fun ?fair|pleasure/], ['other', 'Other', 'Other']])
  },
  {
    key: 'roller-coasters', name: 'Roller coasters', category: 'Entertainment', noun: ['roller coaster', 'roller coasters'],
    home: 'Roller coasters, sized by height and coloured by how they are built.',
    where: `?item wdt:P31/wdt:P279* wd:Q204832 . { ${ownCoord} } UNION { ?item wdt:P276|wdt:P361 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 1, limit: 4000,
    facts: [{ key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }, { key: 'speed', label: 'Top speed', prop: 'P2052', kind: 'speed' }, { key: 'length', label: 'Track length', prop: 'P2043', kind: 'len' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'park', label: 'Park', prop: 'P361', kind: 'item' }],
    size: { fact: 'height', label: 'height' },
    types: types([['steel', 'Steel roller coasters', 'Steel', /steel/], ['wood', 'Wooden roller coasters', 'Wooden', /wood/], ['launched', 'Launched roller coasters', 'Launched', /launch/], ['inverted', 'Inverted and flying', 'Inverted & flying', /invert|flying|suspended|wing/], ['other', 'Other roller coasters', 'Other']])
  },
  {
    key: 'music-genres', name: 'Music genres', category: 'Entertainment', noun: ['genre', 'genres'],
    home: 'Music genres where they were born, from jazz and reggae to K-pop.',
    where: `?item wdt:P31/wdt:P279* wd:Q188451 . { ?item wdt:P740 ?place . ?place wdt:P625 ?coord . BIND("origin" AS ?pk) } UNION { ${originPlace} }`,
    minSl: 3, limit: 2500, typeProp: 'P279',
    facts: [{ key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }, { key: 'start', label: 'Emerged', prop: 'P571', kind: 'year' }, { key: 'parent', label: 'Grew out of', prop: 'P279', kind: 'item' }],
    types: types([['rock', 'Rock and metal', 'Rock & metal', /rock|metal|punk|grunge|indie/], ['electronic', 'Electronic and dance', 'Electronic', /electronic|house|techno|trance|dance|dubstep|drum and bass|disco/], ['hiphop', 'Hip hop, R&B and soul', 'Hip hop & soul', /hip hop|rap|r&b|rhythm and blues|soul|funk|trap/], ['jazz', 'Jazz and blues', 'Jazz & blues', /jazz|blues|swing/], ['pop', 'Pop', 'Pop', /\bpop/], ['folk', 'Folk and traditional', 'Folk & traditional', /folk|traditional|country|world|reggae|latin|salsa|samba|tango|flamenco|cumbia/], ['classical', 'Classical and art music', 'Classical', /classical|opera|baroque|chamber|art music/], ['other', 'Other genres', 'Other']])
  },
  {
    key: 'board-games', name: 'Board games', category: 'Entertainment', noun: ['board game', 'board games'],
    home: 'Board games where they come from, from chess and Go to modern hits.',
    where: `?item wdt:P31/wdt:P279* wd:Q131436 . ${originPlace}`,
    minSl: 2, limit: 2000,
    facts: [{ key: 'published', label: 'First published', prop: 'P577', kind: 'year' }, { key: 'designer', label: 'Designed by', prop: 'P178', kind: 'item' }, { key: 'players', label: 'Players', prop: 'P1872', kind: 'num' }],
    types: types([['abstract', 'Abstract strategy (chess, Go…)', 'Abstract strategy', /abstract|chess|draughts|checkers|\bgo\b|mancala|shogi|xiangqi|connection/], ['race', 'Race and roll-and-move', 'Race games', /race|roll|dice/], ['eurogame', 'Strategy and eurogames', 'Strategy', /eurogame|strategy|german-style|economic|war/], ['party', 'Party, word and family games', 'Party & family', /party|word|trivia|family|children/], ['other', 'Other board games', 'Other']])
  },
  // ------------------------------------------------------------------ Sports
  {
    key: 'football-clubs', name: 'Football clubs', category: 'Sports', noun: ['club', 'clubs'],
    home: 'Football clubs at their home grounds, sized by how widely they are covered on Wikipedia.',
    where: `?item wdt:P31 wd:Q476028 . { ?item wdt:P115 ?place . ?place wdt:P625 ?coord . BIND("venue" AS ?pk) } UNION { ${ownCoord} }`,
    minSl: 25, limit: 4000,
    facts: [{ key: 'founded', label: 'Founded', prop: 'P571', kind: 'year' }, { key: 'venue', label: 'Home ground', prop: 'P115', kind: 'item' }, { key: 'league', label: 'League', prop: 'P118', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'olympics', name: 'Olympic host cities', category: 'Sports', noun: ['Olympic Games', 'Olympic Games'],
    home: 'Summer and Winter Olympics at their host cities, sized by the number of athletes.',
    where: `VALUES ?cls { wd:Q135976384 wd:Q137592217 } ?item wdt:P31 ?cls ; wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("host" AS ?pk)`,
    minSl: 1, limit: 200, typeProp: 'P31',
    facts: [{ key: 'start', label: 'Opened', prop: 'P580', kind: 'year' }, { key: 'athletes', label: 'Athletes', prop: 'P1132', kind: 'num', of: ['P11279', 'Q2066131'] }, { key: 'nations', label: 'Nations taking part', prop: 'P1132', kind: 'num', of: ['P11279', 'Q26213387'] }],
    size: { fact: 'athletes', label: 'number of athletes' },
    types: types([['summer', 'Summer Olympics', 'Summer', /summer/], ['winter', 'Winter Olympics', 'Winter', /winter/], ['other', 'Other', 'Other']]),
    status: { label: 'When', options: [{ key: 'past', name: 'Held', re: null }, { key: 'future', name: 'Upcoming', re: null }] },
    statusOf: (x) => ((x.f.start ?? 0) > new Date().getFullYear() ? 'future' : 'past')
  },
  {
    key: 'f1-circuits', name: 'Formula 1 circuits', category: 'Sports', noun: ['circuit', 'circuits'],
    home: 'Circuits that have hosted a Formula One Grand Prix, sized by the races Wikidata records there.',
    where: `?race wdt:P31 wd:Q11924610 ; wdt:P276 ?item . VALUES ?t { wd:Q2338524 wd:Q926439 } ?item wdt:P31 ?t ; wdt:P625 ?coord . BIND("own" AS ?pk)`,
    minSl: 1, limit: 200,
    count: { key: 'races', label: 'Formula One races held', where: '?race wdt:P31 wd:Q11924610 ; wdt:P276 ?item . VALUES ?t { wd:Q2338524 wd:Q926439 } ?item wdt:P31 ?t .' },
    facts: [{ key: 'length', label: 'Lap length', prop: 'P2043', kind: 'len' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }],
    size: { fact: 'races', label: 'number of Formula One races held' },
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'marathons', name: 'Marathons', category: 'Sports', noun: ['marathon', 'marathons'],
    home: 'City marathons around the world, sized by number of runners where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q40244 . { ${ownCoord} } UNION { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }
      FILTER NOT EXISTS { ?item wdt:P3450 [] } FILTER NOT EXISTS { ?item wdt:P179 [] }`,
    minSl: 2, limit: 1500,
    facts: [{ key: 'first', label: 'First held', prop: 'P571', kind: 'year' }, { key: 'runners', label: 'Runners', prop: 'P1132', kind: 'num' }],
    size: { fact: 'runners', label: 'number of runners' },
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'surf-spots', name: 'Surf spots', category: 'Sports', noun: ['surf spot', 'surf spots'],
    home: 'Surf breaks around the world, coloured by the kind of break.',
    where: `?item wdt:P31/wdt:P279* wd:Q3482498 . ${ownCoord}`,
    minSl: 1, limit: 1500,
    facts: [],
    types: types([['reef', 'Reef breaks', 'Reef breaks', /reef/], ['point', 'Point breaks', 'Point breaks', /point/], ['beach', 'Beach breaks', 'Beach breaks', /beach|sand/], ['other', 'Other surf spots', 'Other']])
  },
  {
    key: 'ski-resorts', name: 'Ski resorts', category: 'Sports', noun: ['ski resort', 'ski resorts'],
    home: 'Ski resorts, sized by their highest point where it is known.',
    where: `?item wdt:P31/wdt:P279* wd:Q130003 . ${ownCoord}`,
    minSl: 1, limit: 4000,
    facts: [{ key: 'top', label: 'Highest point', prop: 'P2044', kind: 'len', max: true }, { key: 'pistes', label: 'Pistes', prop: 'P2043', kind: 'len' }],
    size: { fact: 'top', label: 'highest point' },
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'chess-grandmasters', name: 'Chess grandmasters', category: 'Sports', noun: ['grandmaster', 'grandmasters'],
    home: 'Chess grandmasters at their birthplaces, sized by their highest recorded Elo rating.',
    where: `?item wdt:P2962 wd:Q105269 ; wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("birth" AS ?pk)`,
    minSl: 1, limit: 3000,
    facts: [{ key: 'elo', label: 'Highest Elo rating', prop: 'P1087', kind: 'num' }, { key: 'born', label: 'Born', prop: 'P569', kind: 'year' }, { key: 'died', label: 'Died', prop: 'P570', kind: 'year' }, { key: 'nation', label: 'Country', prop: 'P27', kind: 'item' }],
    size: { fact: 'eloAbove', label: 'highest Elo rating' },
    derive: (f) => ({ eloAbove: f.elo > 2000 && f.elo < 3000 ? f.elo - 2300 : null }),
    types: CONTINENTS, classify: byContinent,
    status: { label: 'Living', options: [{ key: 'living', name: 'Living', re: null }, { key: 'dead', name: 'Died', re: null }] },
    statusOf: (x) => (x.f.died ? 'dead' : 'living')
  },
  {
    key: 'martial-arts', name: 'Martial arts', category: 'Sports', noun: ['martial art', 'martial arts'],
    home: 'Martial arts and combat sports where they come from.',
    where: `{ ?item wdt:P31/wdt:P279* wd:Q11417 . } UNION { ?item wdt:P279+ wd:Q11417 . } ${originPlace}`,
    minSl: 2, limit: 1500, typeProp: 'P279',
    facts: [{ key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }, { key: 'creator', label: 'Founded by', prop: 'P61', kind: 'item' }],
    types: types([['striking', 'Striking (karate, boxing…)', 'Striking', /strik|karate|box|kick|taekwondo|muay|punch/], ['grappling', 'Grappling (judo, wrestling…)', 'Grappling', /grappl|judo|wrestl|jiu|jujutsu|sambo|aikido|throw/], ['weapons', 'Weapons (fencing, kendo…)', 'Weapons', /weapon|sword|fenc|kendo|stick|staff|archery|spear|blade/], ['mixed', 'Mixed and other styles', 'Mixed', /mixed|hybrid|kung fu|wushu|self-defen/], ['other', 'Other', 'Other']])
  },
  // ------------------------------------------------------------------ Money and things
  {
    key: 'mines', name: 'Gold, diamond and lithium mines', category: 'Money and things', noun: ['mine', 'mines'],
    home: 'Gold, diamond and lithium mines, coloured by what they produce.',
    where: `VALUES ?prod { wd:Q897 wd:Q5283 wd:Q568 } ?item wdt:P31/wdt:P279* wd:Q820477 ; wdt:P1056 ?prod . ${ownCoord}`,
    minSl: 1, limit: 4000, typeProp: 'P1056',
    facts: [{ key: 'product', label: 'Produces', prop: 'P1056', kind: 'item' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'operator', label: 'Operator', prop: 'P137', kind: 'item' }],
    types: types([['lithium', 'Lithium', 'Lithium', /lithium/], ['diamond', 'Diamonds', 'Diamonds', /diamond/], ['gold', 'Gold', 'Gold', /gold/], ['other', 'Other', 'Other']])
  },
  {
    key: 'car-brands', name: 'Car brands', category: 'Money and things', noun: ['car brand', 'car brands'],
    home: 'Car makers and car brands at their headquarters, coloured by continent.',
    where: `VALUES ?cls { wd:Q786820 wd:Q10429667 } ?item wdt:P31 ?cls . ${hqPlace}`,
    minSl: 4, limit: 2500,
    facts: [{ key: 'founded', label: 'Founded', prop: 'P571', kind: 'year' }, { key: 'parent', label: 'Owned by', prop: 'P749', kind: 'item' }, { key: 'ended', label: 'Defunct', prop: 'P576', kind: 'year' }],
    types: CONTINENTS, classify: byContinent,
    status: { label: 'Today', options: [{ key: 'active', name: 'Still making cars', re: null }, { key: 'defunct', name: 'Defunct', re: null }] },
    statusOf: (x) => (x.f.ended ? 'defunct' : 'active')
  },
  {
    key: 'luxury-brands', name: 'Luxury fashion houses', category: 'Money and things', noun: ['brand', 'brands'],
    home: 'Luxury brands and fashion houses at their headquarters, coloured by continent.',
    where: `VALUES ?cls { wd:Q135409642 wd:Q1941779 } ?item wdt:P31 ?cls . ${hqPlace}`,
    minSl: 3, limit: 1500,
    facts: [{ key: 'founded', label: 'Founded', prop: 'P571', kind: 'year' }, { key: 'founder', label: 'Founded by', prop: 'P112', kind: 'item' }, { key: 'parent', label: 'Owned by', prop: 'P749', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'cheeses', name: 'Cheeses', category: 'Food and drink', noun: ['cheese', 'cheeses'],
    home: 'Cheeses where they come from, coloured by the milk they are made from.',
    where: `?item wdt:P31/wdt:P279* wd:Q10943 . ${originPlace}`,
    minSl: 2, limit: 2500, typeProp: 'P186',
    facts: [{ key: 'milk', label: 'Made from', prop: 'P186', kind: 'item' }, { key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }],
    types: types([['cow', 'Cow’s milk', 'Cow', /cow|cattle/], ['sheep', 'Sheep’s milk', 'Sheep', /sheep|ewe/], ['goat', 'Goat’s milk', 'Goat', /goat/], ['buffalo', 'Buffalo and other milk', 'Buffalo & other', /buffalo|yak|camel|mare|donkey|reindeer/], ['other', 'Milk not recorded', 'Other']])
  },
  {
    key: 'coffee', name: 'Coffee', category: 'Food and drink', noun: ['coffee', 'coffees'],
    home: 'Coffee-growing regions and coffee varieties where they come from.',
    where: `{ ?item wdt:P31/wdt:P279* wd:Q1054321 . } UNION { ?item wdt:P279 wd:Q1054321 . }
      { ${ownCoord} } UNION { ${originPlace} } UNION { ?item wdt:P17 ?c . ?c wdt:P36 ?place . ?place wdt:P625 ?coord . BIND("origin-country" AS ?pk) }`,
    minSl: 1, limit: 800,
    facts: [{ key: 'origin', label: 'Country', prop: 'P17', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  // ------------------------------------------------------------------ More from the second list
  {
    key: 'national-parks', name: 'National parks', category: 'Nature', noun: ['national park', 'national parks'],
    home: 'National parks of the world, sized by their area where it is known.',
    where: `?item wdt:P31 wd:Q46169 . ${ownCoord}`,
    minSl: 1, limit: 3000,
    facts: [{ key: 'area', label: 'Area', prop: 'P2046', kind: 'area', max: true }, { key: 'founded', label: 'Established', prop: 'P571', kind: 'year' }, { key: 'visitors', label: 'Visitors a year', prop: 'P1174', kind: 'num' }],
    size: { fact: 'area', label: 'area' },
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'metro-systems', name: 'Metro systems', category: 'Odd and amazing', noun: ['metro system', 'metro systems'],
    home: 'Underground and metro railways of the world’s cities, sized by the length of their lines.',
    where: `?item wdt:P31 wd:Q5503 . { ${ownCoord} } UNION { ?item wdt:P131 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) }`,
    minSl: 1, limit: 1000,
    facts: [{ key: 'length', label: 'Network length', prop: 'P2043', kind: 'len', max: true }, { key: 'stations', label: 'Stations', prop: 'P1192', kind: 'num' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'riders', label: 'Passengers a year', prop: 'P3872', kind: 'num' }],
    size: { fact: 'length', label: 'network length' },
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'oscar-winners', name: 'Oscar winners', category: 'Entertainment', noun: ['Oscar winner', 'Oscar winners'],
    home: 'Everyone who has won an Academy Award, at their birthplace, sized by how many they won.',
    where: `?item wdt:P166 ?aw . ?aw wdt:P31 wd:Q19020 . ?item wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("birth" AS ?pk)`,
    minSl: 1, limit: 3000,
    count: { key: 'oscars', label: 'Academy Awards won', where: '?item p:P166 ?race . ?race ps:P166 ?aw . ?aw wdt:P31 wd:Q19020 .' },
    facts: [{ key: 'born', label: 'Born', prop: 'P569', kind: 'year' }, { key: 'died', label: 'Died', prop: 'P570', kind: 'year' }, { key: 'job', label: 'Occupation', prop: 'P106', kind: 'item' }],
    size: { fact: 'oscars', label: 'number of Academy Awards won' },
    types: CONTINENTS, classify: byContinent,
    status: { label: 'Living', options: [{ key: 'living', name: 'Living', re: null }, { key: 'dead', name: 'Died', re: null }] },
    statusOf: (x) => (x.f.died ? 'dead' : 'living')
  },
  {
    key: 'mma-fighters', name: 'MMA fighters', category: 'Sports', noun: ['fighter', 'fighters'],
    home: 'Mixed martial arts fighters at their birthplaces, sized by how widely they are covered on Wikipedia.',
    where: `?item wdt:P106 wd:Q11607585 ; wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("birth" AS ?pk)`,
    minSl: 3, limit: 3000,
    facts: [{ key: 'born', label: 'Born', prop: 'P569', kind: 'year' }, { key: 'died', label: 'Died', prop: 'P570', kind: 'year' }, { key: 'nation', label: 'Country', prop: 'P1532', kind: 'item' }, { key: 'height', label: 'Height', prop: 'P2048', kind: 'len' }],
    types: CONTINENTS, classify: byContinent,
    status: { label: 'Living', options: [{ key: 'living', name: 'Living', re: null }, { key: 'dead', name: 'Died', re: null }] },
    statusOf: (x) => (x.f.died ? 'dead' : 'living')
  },
  {
    key: 'programming-languages', name: 'Programming languages', category: 'Science and tech', noun: ['language', 'languages'],
    home: 'Programming languages where they were made: at their developer’s headquarters, or their designer’s birthplace.',
    where: `?item wdt:P31 wd:Q9143 . { ?item wdt:P178 ?dev . ?dev wdt:P159 ?place . ?place wdt:P625 ?coord . BIND("hq" AS ?pk) } UNION { ?item wdt:P287 ?des . ?des wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("designer" AS ?pk) }`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'first', label: 'First appeared', prop: 'P571', kind: 'year' }, { key: 'designer', label: 'Designed by', prop: 'P287', kind: 'item' }, { key: 'developer', label: 'Developed by', prop: 'P178', kind: 'item' }, { key: 'paradigm', label: 'Paradigm', prop: 'P3966', kind: 'item' }],
    types: types([['oop', 'Object-oriented', 'Object-oriented', null], ['functional', 'Functional', 'Functional', null], ['procedural', 'Procedural and imperative', 'Procedural', null], ['other', 'Other or not recorded', 'Other', null]]),
    classify: (x) => { const p = String(x.f.paradigm || '').toLowerCase(); return /object/.test(p) ? 'oop' : /functional/.test(p) ? 'functional' : /procedural|imperative|structured/.test(p) ? 'procedural' : 'other'; }
  },
  {
    key: 'memes', name: 'Internet memes', category: 'Entertainment', noun: ['meme', 'memes'],
    home: 'Internet memes where they started, as far as Wikidata records it.',
    where: `?item wdt:P31 wd:Q2927074 . { ?item wdt:P276 ?place . ?place wdt:P625 ?coord . BIND("location" AS ?pk) } UNION ${originPlace}`,
    minSl: 1, limit: 1000,
    facts: [{ key: 'started', label: 'Started', prop: 'P571', kind: 'year' }, { key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'fairy-tales', name: 'Fairy tales', category: 'Entertainment', noun: ['fairy tale', 'fairy tales'],
    home: 'Fairy tales where they come from.',
    where: `?item wdt:P31 wd:Q699 . ${originPlace}`,
    minSl: 1, limit: 1500,
    facts: [{ key: 'author', label: 'Written or collected by', prop: 'P50', kind: 'item' }, { key: 'published', label: 'Published', prop: 'P577', kind: 'year' }, { key: 'origin', label: 'Country of origin', prop: 'P495', kind: 'item' }],
    types: CONTINENTS, classify: byContinent
  },
  {
    key: 'footballers', name: 'Footballers of the big five leagues', category: 'Sports', noun: ['footballer', 'footballers'], typesLabel: 'League',
    home: 'Where the best-known players of England’s, Spain’s, Germany’s, Italy’s and France’s top leagues were born.',
    where: `VALUES ?lg { ${BIG5.map((l) => `wd:${l[0]}`).join(' ')} } ?club wdt:P118 ?lg . ?item wdt:P54 ?club ; wdt:P19 ?place . ?place wdt:P625 ?coord . BIND("birth" AS ?pk)`,
    minSl: 15, limit: 4000,
    facts: [{ key: 'leagues', label: 'Clubs in', prop: 'P54', path: 'wdt:P54/wdt:P118', only: BIG5.map((l) => l[0]), kind: 'item' }, { key: 'born', label: 'Born', prop: 'P569', kind: 'year' }, { key: 'nation', label: 'Country', prop: 'P1532', kind: 'item' }],
    types: types([...BIG5.map(([, k, n, sh]) => [k, n, sh, null]), ['several', 'Clubs in more than one', 'Several'], ['other', 'Other', 'Other']]),
    classify: (x) => { const ls = String(x.f.leagues || '').split(', ').filter(Boolean); if (ls.length > 1) return 'several'; return BIG5.find((l) => l[2] === ls[0])?.[1] || 'other'; }
  },
  // ------------------------------------------------------------------ Odd and amazing
  {
    key: 'antipodes', name: 'Antipodes of big cities', category: 'Odd and amazing', noun: ['city', 'cities'],
    home: 'Every city of a million people, with the point on the exact other side of the Earth: usually open ocean.',
    where: `VALUES ?cls { wd:Q1637706 wd:Q1549591 wd:Q200250 wd:Q174844 wd:Q515 wd:Q5119 } ?item wdt:P31 ?cls ; wdt:P1082 ?pop . FILTER(?pop >= 1000000) ${ownCoord}`,
    minSl: 1, limit: 2000, antipode: true,
    facts: [{ key: 'population', label: 'Population', prop: 'P1082', kind: 'num' }],
    size: { fact: 'population', label: 'population' },
    types: types([['land', 'Antipode on land', 'On land', null], ['sea', 'Antipode at sea', 'At sea', null]]),
    classify: (x) => (x.antipode ? 'land' : 'sea')
  },
  {
    key: 'bridges', name: 'Longest bridges', category: 'Odd and amazing', noun: ['bridge', 'bridges'],
    home: 'Bridges 1 km long or more, sized by length.',
    where: `?item wdt:P31/wdt:P279* wd:Q12280 ; p:P2043/psn:P2043/wikibase:quantityAmount ?len . FILTER(?len >= 1000) ${ownCoord}`,
    minSl: 1, limit: 4000,
    facts: [{ key: 'length', label: 'Length', prop: 'P2043', kind: 'len' }, { key: 'span', label: 'Longest span', prop: 'P2787', kind: 'len' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'crosses', label: 'Crosses', prop: 'P177', kind: 'item' }],
    size: { fact: 'length', label: 'length' },
    types: types([['suspension', 'Suspension bridges', 'Suspension', /suspension/], ['cable', 'Cable-stayed bridges', 'Cable-stayed', /cable-stayed|cable stayed/], ['arch', 'Arch bridges', 'Arch', /\barch/], ['viaduct', 'Viaducts and causeways', 'Viaducts', /viaduct|causeway|trestle/], ['beam', 'Beam, girder and truss bridges', 'Beam & truss', /beam|girder|truss|box|cantilever|concrete|steel/], ['other', 'Other bridges', 'Other']])
  },
  {
    key: 'tunnels', name: 'Longest tunnels', category: 'Odd and amazing', noun: ['tunnel', 'tunnels'],
    home: 'Tunnels 1 km long or more, sized by length.',
    where: `?item wdt:P31/wdt:P279* wd:Q44377 ; p:P2043/psn:P2043/wikibase:quantityAmount ?len . FILTER(?len >= 1000) ${ownCoord}`,
    minSl: 1, limit: 4000,
    facts: [{ key: 'length', label: 'Length', prop: 'P2043', kind: 'len' }, { key: 'opened', label: 'Opened', prop: 'P1619', kind: 'year' }, { key: 'crosses', label: 'Goes under', prop: 'P177', kind: 'item' }],
    size: { fact: 'length', label: 'length' },
    types: types([['rail', 'Railway tunnels', 'Railway', /rail|train|metro|subway|underground/], ['road', 'Road tunnels', 'Road', /road|motorway|highway|car|traffic/], ['water', 'Water and canal tunnels', 'Water', /water|canal|aqueduct|hydro|sewer|penstock|irrigation/], ['other', 'Other tunnels', 'Other']])
  },
  {
    key: 'beaches', name: 'Famous beaches', category: 'Odd and amazing', noun: ['beach', 'beaches'],
    home: 'The world’s best-known beaches, sized by how widely they are written about.',
    where: `?item wdt:P31/wdt:P279* wd:Q40080 . ${ownCoord}`,
    minSl: 4, limit: 4000,
    facts: [{ key: 'length', label: 'Length', prop: 'P2043', kind: 'len' }],
    types: CONTINENTS, classify: byContinent
  }
];

// Home page sections for these maps, in order (after the groups in scripts/pages.mjs; Nature is shared).
export const CATEGORIES = ['Space', 'Nature', 'Extreme Earth', 'History', 'Entertainment', 'Sports', 'Money and things', 'Food and drink', 'Science and tech', 'Odd and amazing'];

// Maps from other open sources, each with its own download script. The script writes
// data/<key>.json in the same shape as above, plus "types" (the colour groups) and a "link"
// per item (its source record, https only). credit: the source and licence, shown on every card.
export const EXTERNAL = [
  {
    key: 'whales', name: 'Whale sightings', category: 'Nature', noun: ['sighting', 'sightings'], typesLabel: 'Whales',
    home: 'Recent sightings of whales, dolphins and porpoises recorded by observers around the world.',
    script: 'scripts/fetch-whales.mjs', credit: 'Sightings from GBIF.org (CC0 and CC BY 4.0 records), one bubble per sighting.'
  },
  {
    key: 'bigmac', name: 'Big Mac prices', category: 'Money and things', noun: ['country', 'countries'], typesLabel: 'Price',
    home: 'What a Big Mac costs around the world, in US dollars: The Economist’s Big Mac index.',
    script: 'scripts/fetch-bigmac.mjs', credit: 'Prices from The Economist’s Big Mac index (CC BY 4.0). Placed at each country’s capital.'
  },
  {
    key: 'gdp-per-person', name: 'GDP per person', category: 'Money and things', noun: ['country', 'countries'], typesLabel: 'GDP per person',
    home: 'How much each country produces per person a year, in US dollars: the World Bank’s latest figures.',
    script: 'scripts/fetch-worldbank.mjs', credit: 'GDP per person in current US dollars from the World Bank (CC BY 4.0). Placed at each country’s capital.'
  },
  {
    key: 'school-age', name: 'School starting age', category: 'Odd and amazing', noun: ['country', 'countries'], typesLabel: 'Starting age',
    home: 'The age at which children start primary school in each country, from the World Bank.',
    script: 'scripts/fetch-worldbank.mjs', credit: 'Official primary school starting ages from the World Bank (CC BY 4.0). Placed at each country’s capital.'
  },
  {
    key: 'radio', name: 'Radio stations', category: 'Entertainment', noun: ['station', 'stations'], typesLabel: 'Genre',
    home: 'Radio stations around the world, coloured by genre and sized by listens in the last 24 hours.',
    script: 'scripts/fetch-radio.mjs', credit: 'Stations from Radio Browser (radio-browser.info, public domain), at the location its community recorded.'
  }
];
