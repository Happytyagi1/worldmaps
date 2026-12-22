// Turns data/wikidata-raw.json + the hand-checked rows in src/companies.src.js
// into data/companies.json (the dataset embedded in index.html).
// Usage: node scripts/process-data.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { feature } from 'topojson-client';
import { geoContains, geoBounds } from 'd3-geo';
import { loadCompanies, sizeFromEmployees } from './data-lib.mjs';
import { SECTOR_KEYS, sectorFor, prettyCountry } from './sectors.mjs';
import { addValues } from './finance.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = JSON.parse(readFileSync(path.join(root, 'data/wikidata-raw.json'), 'utf8'));
const typeLabels = raw.typeLabels;

/* ---------- Which items are companies ---------- */
const BUSINESS = /\b(business|company|companies|enterprise|corporation|conglomerate|subsidiary|firm|brand|manufacturer|bank|insurer|airline|retailer|carrier|operator|holding|startup|cooperative|joint venture|chain|publisher|studio|label|developer|maker|producer|utility|refinery|mine|brewery|winery|distillery|plc|aktiengesellschaft|gmbh|s\.a\.|kabushiki)/i;
const NOT_COMPANY = /\b(universit|college|school|academy|hospital|clinic|club|association|federation|confederation|agency|ministry|department|government|municipal|council|parliament|court|non-?profit|charit|foundation|museum|library|church|religious|political party|trade union|labor union|military|armed forces|police|research institute|institute|team|league|orchestra|theatre|theater|festival|scientific society|learned society|think tank|embassy|consulate|national park|city|town|village|human settlement|county|province|state of|country|organization of|intergovernmental|international organization|public body|statutory corporation|authority|central bank|regulator|commission|observatory|radio station|television station|newspaper|magazine|website|software|video game|product|building|skyscraper|stadium|airport|port|railway station|hotel)\b/i;

function isCompany(it) {
  const labels = (it.types || []).map((t) => typeLabels[t] || '').filter(Boolean);
  if (labels.some((l) => BUSINESS.test(l))) return true;
  // Without an industry, only items whose type says business (company, bank, manufacturer…).
  if (!it.industries?.length) return false;
  if (labels.some((l) => NOT_COMPANY.test(l))) return false;
  return true;
}

/* ---------- Geography: country from the polygon containing the HQ ---------- */
const topo = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const shapes = feature(topo, topo.objects.countries).features.map((f) => ({ f, b: geoBounds(f), name: f.properties.name }));
function countryAt(lon, lat) {
  const offsets = [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05], [0.12, 0.12], [-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]];
  for (const [dx, dy] of offsets) {
    const p = [lon + dx, lat + dy];
    for (const s of shapes) {
      const [[x0, y0], [x1, y1]] = s.b;
      if (p[1] < y0 || p[1] > y1) continue;
      if (x0 <= x1 && (p[0] < x0 || p[0] > x1)) continue;
      if (geoContains(s.f, p)) return prettyCountry(s.name);
    }
  }
  return null;
}

/* ---------- Wikidata items → records ---------- */
const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
function sentence(desc, it, industry, city, country) {
  let d = clean(desc);
  // No useful description: leave it empty; the page writes one from the industry and location.
  if (!d || /^Q\d+$/.test(d) || /^(company|business|enterprise|organization|organisation)$/i.test(d)) return null;
  d = d.charAt(0).toUpperCase() + d.slice(1);
  return /[.!?]$/.test(d) ? d : d + '.';
}
function safeUrl(u) {
  try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href.replace(/\/$/, '') : null; } catch { return null; }
}
function ownership(it) {
  const labels = (it.types || []).map((t) => (typeLabels[t] || '').toLowerCase());
  if (it.listed || labels.some((l) => l === 'public company' || l === 'listed company')) return 'Public';
  if (labels.some((l) => /privately held|private company|family business|state-owned|government-owned|mutual|cooperative/.test(l))) return 'Private';
  return 'Unknown';
}

// Employee counts we do not trust become "Unknown" (never guessed):
// - a giant count (100,000+) on an item almost no Wikipedia covers is far more often an error than a fact;
// - Ukrainian counts dated 2025 come from one bulk import whose values are clearly not headcounts
//   (e.g. 2,000,000+ for a broadcaster, 40,000 for a vitamin plant), so counts of 1,000+ from it are dropped.
function plausibleEmployees(it) {
  const n = it.emp?.n;
  if (!(n > 0) || n > 3e6) return null;
  if (n >= 1e5 && (it.sitelinks || 0) < 3) { stats.implausible++; return null; }
  if (n >= 1000 && it.emp.year === 2025 && /ukraine/i.test(it.country || '')) { stats.implausible++; return null; }
  return Math.round(n);
}
// Organisations that are not businesses but sometimes carry company-like data.
const NOT_COMPANY_NAME = /\b(red cross|red crescent|university|universit[äa]t|université|business school|school of|college|directorate|ministry|municipality|foundation|association|society)\b/i;

const stats = { raw: raw.items.length, notCompany: 0, noName: 0, noCountry: 0, dupes: 0, implausible: 0 };
const records = [];
for (const it of raw.items) {
  if (!it.name || /^Q\d+$/.test(it.name)) { stats.noName++; continue; }
  if (!isCompany(it) || (NOT_COMPANY_NAME.test(it.name) && !/building society|insurance/i.test(it.name))) { stats.notCompany++; continue; }
  const country = countryAt(it.lon, it.lat) || (it.country ? prettyCountry(it.country) : null);
  if (!country) { stats.noCountry++; continue; }
  const city = clean(it.city) || 'Unknown';
  const industries = it.industries || [];
  const sector = sectorFor(industries, it.description);
  const industry = industries.find((l) => sectorFor([l]) === sector) || industries[0] || null;
  const employees = plausibleEmployees(it);
  records.push({
    id: it.id,
    name: clean(it.name),
    sector,
    industry: industry ? industry.charAt(0).toUpperCase() + industry.slice(1) : null,
    employees,
    employeesYear: employees != null && it.emp.year > 1800 ? it.emp.year : null,
    size: employees != null ? sizeFromEmployees(employees) : 'Unknown',
    city,
    country,
    lat: Math.round(it.lat * 1e4) / 1e4,
    lon: Math.round(it.lon * 1e4) / 1e4,
    founded: it.founded && it.founded <= 2026 ? it.founded : null,
    ownership: ownership(it),
    website: safeUrl(it.website),
    parentIds: it.parents || [],
    description: sentence(it.description, it, industry, city, country),
    wikipedia: it.sitelinks || 0
  });
}

// Remove duplicates (same name and country): keep the better-known item.
const seen = new Map();
for (const r of records.sort((a, b) => b.wikipedia - a.wikipedia)) {
  const key = `${r.name.toLowerCase()}|${r.country}`;
  if (seen.has(key)) { stats.dupes++; continue; }
  seen.set(key, r);
}
let out = [...seen.values()];

/* ---------- Merge the hand-checked companies ---------- */
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(the|group|inc|plc|ag|sa|se|nv|co|ltd|limited|corporation|corp|company|holdings?)\b/g, '').replace(/[^a-z0-9]/g, '');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return null; } };
const byNorm = new Map();
const byHost = new Map();
for (const r of out) {
  const n = norm(r.name);
  if (n && !byNorm.has(n)) byNorm.set(n, r);
  const h = host(r.website);
  if (h && !byHost.has(h)) byHost.set(h, r);
}
const curated = loadCompanies();
const curatedIds = new Map();
let matched = 0;
curated.forEach((c, i) => {
  // The better-known of the website match and the name match: a website can be shared by a
  // small branch (Apple Czech: apple.com/cz) while the main item lists a regional site.
  const hit = [byHost.get(host(c.website)), byNorm.get(norm(c.name))].filter(Boolean).sort((a, b) => b.wikipedia - a.wikipedia)[0];
  const country = countryAt(c.lon, c.lat) || c.country;
  const rec = {
    id: hit ? hit.id : `C${i + 1}`,
    name: c.name, sector: Object.keys(SECTOR_KEYS).find((k) => SECTOR_KEYS[k] === c.sector),
    industry: c.industry, employees: c.employees, employeesYear: c.employeesYear, size: c.size,
    city: c.city, country, lat: c.lat, lon: c.lon, founded: c.founded, ownership: c.ownership,
    website: c.website, parentIds: [], parentName: c.parent, description: c.description,
    wikipedia: hit ? hit.wikipedia : 0, checked: true
  };
  if (hit) { matched++; Object.assign(hit, rec); } else out.push(rec);
  curatedIds.set(c.name, rec.id);
});
// A hand-checked company can match one Wikidata item while another item with the same name
// (e.g. a second "Volkswagen Group" entry) remains: drop those leftovers.
const curatedKeys = new Set(out.filter((r) => r.checked).map((r) => `${norm(r.name)}|${r.country}`));
out = out.filter((r) => r.checked || !curatedKeys.has(`${norm(r.name)}|${r.country}`) || (stats.dupes++, false));
// Parent links: hand-checked names first, then Wikidata parents present in the data.
const ids = new Set(out.map((r) => r.id));
for (const r of out) {
  if (r.parentName) r.parent = curatedIds.get(r.parentName) ?? null;
  else r.parent = r.parentIds.find((p) => ids.has(p) && p !== r.id) ?? null;
  delete r.parentIds;
  delete r.parentName;
}

// Company value (market value, net worth, or a labelled estimate); see scripts/finance.mjs.
const financeFile = path.join(root, 'data/finance-raw.json');
const finance = existsSync(financeFile) ? JSON.parse(readFileSync(financeFile, 'utf8')).items : {};
const valueStats = addValues(out, finance);

out.sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.wikipedia - a.wikipedia || a.name.localeCompare(b.name));
const bySector = {};
for (const r of out) bySector[r.sector] = (bySector[r.sector] || 0) + 1;
writeFileSync(path.join(root, 'data/companies.json'), JSON.stringify({ fetched: raw.fetched, companies: out }));
console.log(JSON.stringify({ values: valueStats }, null, 1));
console.log({ ...stats, kept: out.length, curatedMatched: matched, curatedAdded: curated.length - matched, countries: new Set(out.map((r) => r.country)).size, bySector });
