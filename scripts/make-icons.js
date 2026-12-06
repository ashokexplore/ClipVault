// Draws the ClipVault icon and writes the PNG/ICO files the app and installer use.
// Run with: node scripts/make-icons.js   (no dependencies)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');

/** Signed distance to a rounded rectangle (negative inside). */
function roundRect(x, y, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const dx = Math.abs(x - cx) - ((x1 - x0) / 2 - r);
  const dy = Math.abs(y - cy) - ((y1 - y0) / 2 - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

/** Colour at a point of the unit square: [r, g, b, a]. */
function sample(x, y) {
  if (roundRect(x, y, 0.03, 0.03, 0.97, 0.97, 0.2) > 0) return [0, 0, 0, 0];
  const t = (x + y) / 2;
  const blue = [Math.round(29 + t * 20), Math.round(92 + t * 60), Math.round(205 + t * 35), 255];
  // clip at the top of the board
  if (roundRect(x, y, 0.38, 0.13, 0.62, 0.29, 0.05) <= 0) return [219, 234, 254, 255];
  // board
  if (roundRect(x, y, 0.23, 0.21, 0.77, 0.86, 0.07) <= 0) {
    for (const [ly, lx1] of [[0.44, 0.67], [0.57, 0.67], [0.7, 0.54]]) {
      if (roundRect(x, y, 0.33, ly - 0.03, lx1, ly + 0.03, 0.03) <= 0) return blue;
    }
    return [255, 255, 255, 255];
  }
  return blue;
}

/** macOS tray "template" glyph: opaque where drawn; macOS tints it for light/dark menu bars. */
function sampleTemplate(x, y) {
  const ink = [0, 0, 0, 255];
  if (roundRect(x, y, 0.35, 0.04, 0.65, 0.2, 0.06) <= 0) return ink; // clip
  if (roundRect(x, y, 0.29, 0.13, 0.71, 0.27, 0.05) <= 0) return [0, 0, 0, 0]; // gap around the clip
  if (roundRect(x, y, 0.14, 0.12, 0.86, 0.96, 0.12) > 0) return [0, 0, 0, 0];
  for (const [ly, lx1] of [[0.43, 0.72], [0.59, 0.72], [0.75, 0.56]]) {
    if (roundRect(x, y, 0.28, ly - 0.045, lx1, ly + 0.045, 0.04) <= 0) return [0, 0, 0, 0];
  }
  return ink;
}

/** macOS app icon: the artwork inset to Apple's icon grid (content ~80% of the canvas). */
function sampleMac(x, y) {
  const inset = 0.1;
  return sample((x - inset) / (1 - 2 * inset), (y - inset) / (1 - 2 * inset));
}

/** Renders size x size RGBA with 4x4 supersampling. */
function render(size, fn = sample) {
  const px = Buffer.alloc(size * size * 4);
  const n = 4;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sj = 0; sj < n; sj++) {
        for (let si = 0; si < n; si++) {
          const c = fn((i + (si + 0.5) / n) / size, (j + (sj + 0.5) / n) / size);
          r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
        }
      }
      const o = (j * size + i) * 4;
      if (a > 0) { px[o] = r / a; px[o + 1] = g / a; px[o + 2] = b / a; }
      px[o + 3] = a / (n * n);
    }
  }
  return px;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
  return out;
}

function png(size, px) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let j = 0; j < size; j++) px.copy(raw, j * (size * 4 + 1) + 1, j * size * 4, (j + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Classic 32-bit BMP icon image (bottom-up BGRA plus an empty AND mask). */
function bmp(size, px) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const xor = Buffer.alloc(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const s = (j * size + i) * 4;
      const d = ((size - 1 - j) * size + i) * 4;
      xor[d] = px[s + 2]; xor[d + 1] = px[s + 1]; xor[d + 2] = px[s]; xor[d + 3] = px[s + 3];
    }
  }
  const and = Buffer.alloc(Math.ceil(size / 32) * 4 * size);
  return Buffer.concat([header, xor, and]);
}

function ico(images) {
  const dir = Buffer.alloc(6 + images.length * 16);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(images.length, 4);
  let offset = dir.length;
  images.forEach(({ size, data }, k) => {
    const e = 6 + k * 16;
    dir[e] = size % 256;
    dir[e + 1] = size % 256;
    dir.writeUInt16LE(1, e + 4);
    dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(data.length, e + 8);
    dir.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([dir, ...images.map((i) => i.data)]);
}

const pixels = Object.fromEntries([16, 20, 24, 32, 40, 48, 64, 256].map((s) => [s, render(s)]));
fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.writeFileSync(path.join(root, 'assets', 'icon.png'), png(256, pixels[256]));
fs.writeFileSync(path.join(root, 'assets', 'tray.png'), png(16, pixels[16]));
fs.writeFileSync(path.join(root, 'assets', 'tray@1.25x.png'), png(20, pixels[20]));
fs.writeFileSync(path.join(root, 'assets', 'tray@1.5x.png'), png(24, pixels[24]));
fs.writeFileSync(path.join(root, 'assets', 'tray@2x.png'), png(32, pixels[32]));
fs.writeFileSync(path.join(root, 'assets', 'tray@2.5x.png'), png(40, pixels[40]));
fs.writeFileSync(
  path.join(root, 'build', 'icon.ico'),
  ico([
    ...[16, 24, 32, 48, 64].map((s) => ({ size: s, data: bmp(s, pixels[s]) })),
    { size: 256, data: png(256, pixels[256]) },
  ]),
);
fs.copyFileSync(path.join(root, 'build', 'icon.ico'), path.join(root, 'public', 'favicon.ico'));
// macOS: 1024px source that electron-builder turns into icon.icns, plus menu bar template glyphs.
fs.writeFileSync(path.join(root, 'build', 'icon.png'), png(1024, render(1024, sampleMac)));
fs.writeFileSync(path.join(root, 'assets', 'trayTemplate.png'), png(16, render(16, sampleTemplate)));
fs.writeFileSync(path.join(root, 'assets', 'trayTemplate@2x.png'), png(32, render(32, sampleTemplate)));
console.log('icons written');
