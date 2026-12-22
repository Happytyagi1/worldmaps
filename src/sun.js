// Where the Sun is overhead (the subsolar point) at a given time, for the day and night shading.
// Low-precision formulas from the Astronomical Almanac (also used by NOAA's solar calculator):
// solar declination from the Sun's ecliptic longitude, and the equation of time from the difference
// between the mean longitude and the right ascension. Good to about 0.01° in declination and a few
// seconds in time between 1950 and 2050, far better than the 1° the map needs.
const DEG = Math.PI / 180;
const norm180 = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

// date: a Date (or ms since 1970). Returns degrees: lat/lon of the subsolar point (lon east-positive),
// the declination (= lat) and the equation of time in minutes (apparent minus mean solar time).
export function subsolarPoint(date) {
  const ms = +date;
  const n = ms / 86400000 + 2440587.5 - 2451545.0;          // days since J2000.0 (12:00 UT, 1 Jan 2000)
  const L = (280.460 + 0.9856474 * n) % 360;                // mean longitude of the Sun
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;        // mean anomaly
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG; // ecliptic longitude
  const eps = (23.439 - 0.0000004 * n) * DEG;               // obliquity of the ecliptic
  const decl = Math.asin(Math.sin(eps) * Math.sin(lambda)) / DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / DEG;
  const eot = norm180(L - ra) * 4;                          // equation of time, minutes
  const utHours = (((ms / 3600000) % 24) + 24) % 24;
  // At the subsolar longitude, apparent solar time is 12:00.
  const lon = norm180(-15 * (utHours - 12 + eot / 60));
  return { lat: decl, lon, decl, eot };
}

// Unit vector of the subsolar point, in the same axes the globe uses (x to lon 0 on the equator,
// y to lon 90°E, z to the North Pole).
export function sunVector(p) {
  const la = p.lat * DEG, lo = p.lon * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
}
