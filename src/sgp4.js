// SGP4 orbit propagation from satellite.js (MIT licence, https://github.com/shashwatak/satellite-js),
// for maps whose kind lists satellites (KIND.satellites). Only the plain JavaScript modules are
// bundled: the package's index also pulls in its WebAssembly builds, which the pages do not need.
// scripts/build.mjs aliases 'map-sgp4' to this file, or to sgp4-off.js on maps without satellites.
export { twoline2satrec } from '../node_modules/satellite.js/dist/io.js';
export { propagate, gstime } from '../node_modules/satellite.js/dist/propagation.js';
export { eciToGeodetic } from '../node_modules/satellite.js/dist/transforms.js';
export const available = true;
