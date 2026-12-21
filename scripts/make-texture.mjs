// Makes assets/earth.webp from NASA Blue Marble (public domain).
// Source: https://commons.wikimedia.org/wiki/File:Whole_world_-_land_and_oceans_12000.jpg
// Usage: node scripts/make-texture.mjs   (downloads the 3840 px version into .cache/ if missing)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const SRC = '.cache/bluemarble.jpg';
const URL = 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Whole_world_-_land_and_oceans_12000.jpg/3840px-Whole_world_-_land_and_oceans_12000.jpg';
if (!existsSync(SRC)) {
  mkdirSync('.cache', { recursive: true });
  const res = await fetch(URL, { headers: { 'User-Agent': 'companies-map-build/1.0' } });
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
  writeFileSync(SRC, Buffer.from(await res.arrayBuffer()));
}
const out = await sharp(SRC)
  .resize(4096, 2048, { kernel: 'lanczos3' })
  .modulate({ saturation: 1.08 })
  .webp({ quality: 62, effort: 6 })
  .toFile('assets/earth.webp');
console.log(`assets/earth.webp: ${out.width}x${out.height}, ${(out.size / 1024).toFixed(0)} KB`);
