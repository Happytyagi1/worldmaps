// Shared helpers: expand the compact source rows into company records and validate them.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { feature } from 'topojson-client';
import { geoContains } from 'd3-geo';
import * as SOURCE from '../src/companies.src.js';

const require = createRequire(import.meta.url);

export const SECTORS = [
  'Technology', 'Finance', 'Healthcare', 'Energy and utilities', 'Consumer goods and retail',
  'Industrial and manufacturing', 'Automotive and transport', 'Media and telecom',
  'Food and agriculture', 'Materials and construction'
];
export const SIZE_KEYS = ['Giant', 'Large', 'Medium', 'Small', 'Unknown'];

export function sizeFromEmployees(n) {
  if (n >= 100000) return 'Giant';
  if (n >= 10000) return 'Large';
  if (n >= 1000) return 'Medium';
  return 'Small';
}

export function loadCompanies() {
  const { CITIES, ROWS } = SOURCE;
  return ROWS.map((r) => {
    const [name, sector, industry, employees, employeesYear, sizeHint, city, country, founded, ownership, website, parent, description] = r;
    const coords = CITIES[city];
    if (!coords) throw new Error(`No coordinates for city "${city}" (${name})`);
    return {
      name, sector, industry,
      employees, employeesYear,
      size: employees != null ? sizeFromEmployees(employees) : (sizeHint || 'Unknown'),
      city: city.replace(/, MA$/, ''), country,
      lat: coords[0], lon: coords[1],
      founded, ownership, website, parent, description
    };
  });
}

// Natural Earth names that differ from the names used in the dataset.
const COUNTRY_ALIASES = {
  'United States': 'United States of America',
  'Hong Kong (China)': 'Hong Kong',
  'United Arab Emirates': 'United Arab Emirates',
  'South Korea': 'South Korea'
};

export function validate(companies, { geo = true } = {}) {
  const errors = [];
  const warnings = [];
  const names = new Set();
  for (const c of companies) {
    const where = `${c.name}:`;
    if (names.has(c.name)) errors.push(`${where} duplicate name`);
    names.add(c.name);
    for (const f of ['name', 'sector', 'industry', 'city', 'country', 'ownership', 'website', 'description']) {
      if (typeof c[f] !== 'string' || !c[f].trim()) errors.push(`${where} missing ${f}`);
    }
    if (!SECTORS.includes(c.sector)) errors.push(`${where} unknown sector "${c.sector}"`);
    if (!SIZE_KEYS.includes(c.size)) errors.push(`${where} unknown size "${c.size}"`);
    if (c.employees != null) {
      if (!Number.isInteger(c.employees) || c.employees <= 0) errors.push(`${where} bad employees`);
      if (sizeFromEmployees(c.employees) !== c.size) errors.push(`${where} size ${c.size} does not match ${c.employees} employees`);
      if (!Number.isInteger(c.employeesYear) || c.employeesYear < 2015 || c.employeesYear > 2026) errors.push(`${where} employees need a year`);
    } else if (c.employeesYear != null) errors.push(`${where} year given without employees`);
    if (c.founded != null && (!Number.isInteger(c.founded) || c.founded < 1600 || c.founded > 2026)) errors.push(`${where} bad founded year`);
    if (!['Public', 'Private'].includes(c.ownership)) errors.push(`${where} ownership must be Public or Private`);
    try {
      const u = new URL(c.website);
      if (u.protocol !== 'https:') errors.push(`${where} website must use https`);
    } catch { errors.push(`${where} invalid website URL`); }
    if (!(c.lat >= -90 && c.lat <= 90 && c.lon >= -180 && c.lon <= 180)) errors.push(`${where} coordinates out of range`);
    if (/[.!?]\s+[A-Z]/.test(c.description.replace(/\b(U\.S|Co|Inc|J\.P|e\.g)\./g, ''))) warnings.push(`${where} description may be more than one sentence`);
    if (!/[.]$/.test(c.description)) warnings.push(`${where} description should end with a full stop`);
  }
  const byName = new Map(companies.map((c) => [c.name, c]));
  for (const c of companies) {
    if (c.parent == null) continue;
    if (!byName.has(c.parent)) errors.push(`${c.name}: parent "${c.parent}" is not in the data`);
    if (c.parent === c.name) errors.push(`${c.name}: is its own parent`);
    const seen = new Set([c.name]);
    let p = byName.get(c.parent);
    while (p) {
      if (seen.has(p.name)) { errors.push(`${c.name}: parent cycle`); break; }
      seen.add(p.name);
      p = p.parent ? byName.get(p.parent) : null;
    }
  }

  // Coverage requirements from the brief.
  const perSector = Object.fromEntries(SECTORS.map((s) => [s, companies.filter((c) => c.sector === s).length]));
  for (const [s, n] of Object.entries(perSector)) if (n < 12) errors.push(`Sector ${s} has only ${n} companies (need 12+)`);
  const countries = new Set(companies.map((c) => c.country));
  if (countries.size < 30) errors.push(`Only ${countries.size} countries (need 30+)`);
  if (companies.length < 180 || companies.length > 230) warnings.push(`${companies.length} companies (aim for about 200)`);

  // Each headquarters point must fall inside (or within ~15 km of) its country.
  let geoChecked = 0;
  if (geo) {
    const topo = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
    const shapes = feature(topo, topo.objects.countries).features;
    const offsets = [[0, 0]];
    for (const r of [0.05, 0.1, 0.15]) for (let a = 0; a < 360; a += 45) offsets.push([r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)]);
    for (const c of companies) {
      const want = COUNTRY_ALIASES[c.country] || c.country;
      let found = null;
      for (const [dx, dy] of offsets) {
        const hit = shapes.find((f) => geoContains(f, [c.lon + dx, c.lat + dy]));
        if (hit) { found = hit.properties.name; if (found === want) break; }
      }
      if (found !== want) errors.push(`${c.name}: point ${c.lat},${c.lon} (${c.city}) lies in "${found ?? 'the sea'}", expected "${want}"`);
      else geoChecked++;
    }
  }
  return { errors, warnings, stats: { companies: companies.length, countries: countries.size, perSector, geoChecked } };
}

// Checks for the full embedded dataset (Wikidata + hand-checked rows).
const SECTOR_KEY_LIST = ['tech', 'finance', 'health', 'energy', 'consumer', 'industrial', 'auto', 'media', 'food', 'materials', 'other'];
export function validateDataset(companies) {
  const errors = [];
  const warnings = [];
  const ids = new Set();
  for (const c of companies) {
    const at = `${c.name} (${c.id}):`;
    if (ids.has(c.id)) errors.push(`${at} duplicate id`);
    ids.add(c.id);
    if (typeof c.name !== 'string' || !c.name.trim()) errors.push(`${at} missing name`);
    if (!SECTOR_KEY_LIST.includes(c.sector)) errors.push(`${at} unknown sector ${c.sector}`);
    if (!(c.lat >= -90 && c.lat <= 90 && c.lon >= -180 && c.lon <= 180)) errors.push(`${at} bad coordinates`);
    if (c.employees != null) {
      if (!Number.isInteger(c.employees) || c.employees <= 0) errors.push(`${at} bad employees`);
      else if (sizeFromEmployees(c.employees) !== c.size) errors.push(`${at} size ${c.size} does not match ${c.employees}`);
      if (c.employees > 3000000) warnings.push(`${at} unusually large employee count ${c.employees}`);
    } else if (!SIZE_KEYS.includes(c.size)) errors.push(`${at} bad size`);
    if (!['Public', 'Private', 'Unknown'].includes(c.ownership)) errors.push(`${at} bad ownership`);
    if (c.website != null) {
      try { if (!/^https?:$/.test(new URL(c.website).protocol)) errors.push(`${at} website must be http(s)`); } catch { errors.push(`${at} invalid website`); }
    }
    if (c.founded != null && (!Number.isInteger(c.founded) || c.founded > 2026)) errors.push(`${at} bad founded year`);
    if (!(c.value > 0) || !['market', 'equity', 'est-revenue', 'est-employees', 'est-type'].includes(c.valueKind)) errors.push(`${at} missing value or valueKind`);
    if (c.revenue != null && !(c.revenue > 0)) errors.push(`${at} bad revenue`);
  }
  for (const c of companies) if (c.parent != null && !ids.has(c.parent)) errors.push(`${c.name}: parent ${c.parent} not in data`);
  return { errors, warnings };
}
