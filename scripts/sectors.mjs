// Sector keys, and rules that map Wikidata industry labels onto them.
export const SECTOR_KEYS = {
  tech: 'Technology',
  finance: 'Finance',
  health: 'Healthcare',
  energy: 'Energy and utilities',
  consumer: 'Consumer goods and retail',
  industrial: 'Industrial and manufacturing',
  auto: 'Automotive and transport',
  media: 'Media and telecom',
  food: 'Food and agriculture',
  materials: 'Materials and construction',
  other: 'Other'
};

// Checked in order: the first rule that matches a label wins for that label.
const RULES = [
  ['health', /pharma|biotech|biopharm|medic|health|hospital(?!ity)|drug|diagnostic|life science|dental|vaccin|clinical|nursing|surgical|veterinar|optical|laborator|genomic/],
  ['energy', /petroleum|\boil\b|natural gas|gas industry|liquefied|energy|electric(al)? (power|utility|utilities)|electricity|power (generation|station|plant|industry)|renewable|solar|wind (power|energy|turbine)|nuclear|hydroelectric|utilit|fuel|refin|coal|district heating|water (supply|utility|industry)/],
  ['finance', /bank|financ|insurance|reinsurance|invest|asset management|wealth|private equity|venture capital|stock exchange|securities|payment|fintech|credit|brokerage|mortgage|lending|fund|accounting|audit/],
  ['media', /telecom|mobile (phone )?(network|operator|telecom)|wireless|internet service provider|broadband|cable television|satellite (communication|television)|broadcast|television|\bradio\b|film|motion picture|cinema|movie|music|record label|publishing|publisher|newspaper|magazine|mass media|media|news|journalism|advertising|marketing|public relations|entertainment|animation|streaming|video on demand|theme park|book/],
  ['auto', /automo|motor vehicle|\bcar\b|cars|vehicle|motorcycle|truck|bus manufactur|\btires?\b|\btyres?\b|airline|air transport|aviation services|transport|logistic|shipping|freight|courier|delivery|postal|\brail|maritime|port operator|airport operator|\bride|taxi|trucking|car rental|mobility|auto parts/],
  ['tech', /software|computer|information technology|internet|semiconductor|electronics|electronic|it service|cloud|data processing|data center|artificial intelligence|cybersecurity|video game|game industry|e-?sports|technology|digital|web|search engine|social (media|network)|consumer electronics|telecommunications equipment|networking/],
  ['food', /food|beverage|drink|brew|beer|wine|spirit|distill|dairy|meat|poultry|agricultur|agribusiness|farming|crop|fishing|seafood|restaurant|fast food|coffee|\btea\b|confection|chocolate|snack|bakery|sugar|catering|tobacco|fertili[sz]er|grain|livestock|aquaculture|horticulture/],
  ['consumer', /retail|supermarket|grocery|hypermarket|department store|convenience store|e-?commerce|online shopping|fashion|clothing|apparel|textile|garment|footwear|shoe|cosmetic|beauty|personal care|luxury|jewel|watch|toy|furniture|home improvement|household|consumer goods|consumer products|sporting goods|wholesale|hotel|hospitality|tourism|travel|cruise|gambling|casino|lottery|leisure|fitness|\bpets?\b|appliance|perfume|eyewear/],
  ['materials', /construction|building|cement|concrete|steel|\biron\b|metal|mining|mineral|chemical|plastic|rubber|paper|pulp|forestry|wood|timber|glass|alumin|copper|gold|real estate|property|civil engineering|infrastructure|architecture|materials|packaging|lumber|gas \(industrial\)|industrial gases|paint|coating|ceramic|engineering procurement/],
  ['industrial', /manufactur|industr(?!ies$)|machinery|machine|engineering|aerospace|defen[cs]e|\barms\b|weapon|electrical equipment|conglomerate|shipbuilding|robot|automation|tools|heavy equipment|equipment|elevator|hvac|security|business services|professional services|consulting|outsourcing|staffing|facility management|waste management|printing|holding company|trading company|sogo shosha|instrument|optics|battery|batteries/]
];

export function sectorFor(industries = [], description = '') {
  const votes = {};
  industries.forEach((label, i) => {
    const l = String(label).toLowerCase();
    for (const [key, re] of RULES) {
      if (re.test(l)) { votes[key] = (votes[key] || 0) + (i === 0 ? 1.5 : 1); break; }
    }
  });
  let best = null;
  for (const [key] of RULES) if (votes[key] && (!best || votes[key] > votes[best])) best = key;
  if (best) return best;
  const d = String(description || '').toLowerCase();
  if (d) for (const [key, re] of RULES) if (re.test(d)) return key;
  return 'other';
}

// Natural Earth short names → readable names.
const COUNTRY_NAMES = {
  'United States of America': 'United States', "People's Republic of China": 'China',
  'Kingdom of the Netherlands': 'Netherlands', 'Republic of Ireland': 'Ireland',
  'Dem. Rep. Congo': 'DR Congo', 'Democratic Republic of the Congo': 'DR Congo',
  'Republic of the Congo': 'Congo', 'Bosnia and Herz.': 'Bosnia and Herzegovina',
  'Central African Rep.': 'Central African Republic', 'Dominican Rep.': 'Dominican Republic',
  'Eq. Guinea': 'Equatorial Guinea', 'S. Sudan': 'South Sudan', 'Solomon Is.': 'Solomon Islands',
  'Czech Republic': 'Czechia', "Côte d'Ivoire": 'Ivory Coast', 'Cayman Is.': 'Cayman Islands',
  'British Virgin Is.': 'British Virgin Islands', 'U.S. Virgin Is.': 'US Virgin Islands',
  'Faeroe Is.': 'Faroe Islands', 'Marshall Is.': 'Marshall Islands', 'Falkland Is.': 'Falkland Islands',
  'N. Cyprus': 'Northern Cyprus', 'W. Sahara': 'Western Sahara', 'Fr. Polynesia': 'French Polynesia',
  'St. Kitts and Nevis': 'Saint Kitts and Nevis', 'St. Vin. and Gren.': 'Saint Vincent and the Grenadines',
  'Antigua and Barb.': 'Antigua and Barbuda', 'Turks and Caicos Is.': 'Turks and Caicos Islands',
  'N. Mariana Is.': 'Northern Mariana Islands', 'Cook Is.': 'Cook Islands', 'eSwatini': 'Eswatini',
  'Macedonia': 'North Macedonia', 'Russian Federation': 'Russia', 'Republic of Korea': 'South Korea',
  'Korea, Republic of': 'South Korea', 'Viet Nam': 'Vietnam', 'Türkiye': 'Turkey',
  'St. Pierre and Miquelon': 'Saint Pierre and Miquelon', 'Wallis and Futuna Is.': 'Wallis and Futuna',
  'Heard I. and McDonald Is.': 'Heard and McDonald Islands', 'Br. Indian Ocean Ter.': 'British Indian Ocean Territory',
  'Fr. S. Antarctic Lands': 'French Southern Lands', 'S. Geo. and the Is.': 'South Georgia',
  'Ashmore and Cartier Is.': 'Ashmore and Cartier Islands', 'Indian Ocean Ter.': 'Indian Ocean Territories',
  'Hong Kong (China)': 'Hong Kong'
};
export const prettyCountry = (n) => COUNTRY_NAMES[n] || n;
