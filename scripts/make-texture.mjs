// Makes the globe textures in assets/ (equirectangular, 4096 x 2048, longitude -180..180 left to
// right, so the centre of the image is longitude 0), each at most about 600 KB:
//   earth  assets/earth.webp  NASA Blue Marble (public domain)
//          https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg
//   moon   assets/moon.webp   NASA SVS "CGI Moon Kit" colour map (2019, lroc_color_poles), made from the
//          LRO LROC WAC global mosaic (NASA/GSFC/Arizona State University); NASA imagery, public domain
//          https://svs.gsfc.nasa.gov/4720 (now https://science.nasa.gov/svs/cgi-moon-kit)
//   mars   assets/mars.webp   Viking MDIM 2.1 colourised global mosaic, 1 km/px version
//          (NASA / JPL / USGS Astrogeology; public domain)
//          https://commons.wikimedia.org/wiki/File:Mars_Viking_MDIM21_ClrMosaic_1km.jpg
//          (full product: https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m)
// Moon and Mars use planetocentric latitude and east-positive longitude, like these mosaics.
// Usage: node scripts/make-texture.mjs [earth|moon|mars ...]   (downloads the sources into .cache/ if missing)
import { existsSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import sharp from 'sharp';

sharp.cache(false);
const TEXTURES = {
  earth: {
    src: '.cache/bluemarble.jpg', quality: 62, saturation: 1.08,
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Whole_world_-_land_and_oceans_12000.jpg/3840px-Whole_world_-_land_and_oceans_12000.jpg'
  },
  moon: {
    src: '.cache/textures/moon/lroc_color_poles_4k.tif', quality: 70, saturation: 1,
    url: 'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_poles_4k.tif'
  },
  mars: {
    src: '.cache/textures/mars/mars_viking_mdim21_clrmosaic_3840.jpg', quality: 55, saturation: 1,
    // The 3840 px source is busy with fine noise that WebP cannot squeeze: soften it a little.
    blur: 0.8,
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1f/Mars_Viking_MDIM21_ClrMosaic_1km.jpg/3840px-Mars_Viking_MDIM21_ClrMosaic_1km.jpg'
  }
};
const MAX_BYTES = 640 * 1024;

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['earth'];
for (const body of wanted) {
  const t = TEXTURES[body];
  if (!t) throw new Error(`Unknown texture "${body}": use ${Object.keys(TEXTURES).join(', ')}`);
  if (!existsSync(t.src)) {
    mkdirSync(t.src.slice(0, t.src.lastIndexOf('/')), { recursive: true });
    const res = await fetch(t.url, { headers: { 'User-Agent': 'texture-fetch/1.0' } });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} ${t.url}`);
    writeFileSync(t.src, Buffer.from(await res.arrayBuffer()));
  }
  // Lower the quality until the file fits the size budget.
  let q = t.quality, out;
  const file = `assets/${body}.webp`;
  for (;;) {
    let img = sharp(t.src, { limitInputPixels: false }).resize(4096, 2048, { kernel: 'lanczos3', fit: 'fill' });
    if (t.blur) img = img.blur(t.blur);
    out = await img
      .toColourspace('srgb')
      .removeAlpha()
      .modulate({ saturation: t.saturation })
      .webp({ quality: q, effort: 6 })
      .toFile(file);
    if (statSync(file).size <= MAX_BYTES || q <= 30) break;
    q -= 4;
  }
  console.log(`${file}: ${out.width}x${out.height}, ${(out.size / 1024).toFixed(0)} KB (quality ${q})`);
}
