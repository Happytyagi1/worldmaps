// Downloads the two-line element set (TLE) of the International Space Station from CelesTrak into
// data/tle.json. The pages are not allowed any network access, so the TLE is embedded at build time
// and the page computes positions from it with SGP4 (satellite.js). A TLE gets less accurate as it
// ages (for the ISS, several km a day), so this runs with the daily update (scripts/update.mjs).
// Usage: node scripts/fetch-tle.mjs
// Source: CelesTrak GP data (https://celestrak.org/NORAD/documentation/gp-data-formats.php).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'data/tle.json');
const SOURCES = [
  { catnr: 25544, url: 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=tle' }
];

// TLE line checksum: sum of the digits, plus 1 for each minus sign, modulo 10.
export function tleChecksumOk(line) {
  let sum = 0;
  for (const ch of line.slice(0, 68)) {
    if (ch >= '0' && ch <= '9') sum += +ch;
    else if (ch === '-') sum += 1;
  }
  return sum % 10 === +line[68];
}

// Parses "name / line 1 / line 2" text; throws unless it is one well-formed TLE for that catalogue number.
export function parseTle(text, catnr) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  const i = lines.findIndex((l) => l.startsWith('1 '));
  if (i < 0 || !lines[i + 1]?.startsWith('2 ')) throw new Error(`no TLE in the response: ${text.slice(0, 120)}`);
  const [tle1, tle2] = [lines[i], lines[i + 1]];
  const name = (i > 0 ? lines[i - 1] : `NORAD ${catnr}`).trim();
  for (const l of [tle1, tle2]) {
    if (l.length !== 69) throw new Error(`TLE line is ${l.length} characters, not 69: ${l}`);
    if (!tleChecksumOk(l)) throw new Error(`bad TLE checksum: ${l}`);
  }
  if (+tle1.slice(2, 7) !== catnr || +tle2.slice(2, 7) !== catnr) throw new Error(`TLE is not for catalogue number ${catnr}`);
  return { name, catnr, tle1, tle2 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const satellites = [];
  for (const s of SOURCES) {
    const res = await fetch(s.url, { headers: { 'User-Agent': 'tle-fetch/1.0', Accept: 'text/plain' } });
    if (!res.ok) throw new Error(`${s.url}: HTTP ${res.status}`);
    const sat = parseTle(await res.text(), s.catnr);
    satellites.push({ ...sat, name: sat.catnr === 25544 ? 'International Space Station' : sat.name, designation: sat.name });
  }
  const out = { fetched: new Date().toISOString(), source: 'CelesTrak (https://celestrak.org), public data', satellites };
  writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`data/tle.json: ${satellites.map((s) => `${s.name} (epoch ${s.tle1.slice(18, 32)})`).join(', ')}`);
}
