// Dependency-free icon generator.
//  - assets/icon.png  (32x32)  — tray / window icon
//  - assets/icon.ico  (16–256px) — Windows installer / exe icon
//  - assets/icon.icns (16–1024px) — macOS app icon
// Draws the Snippy mark: teal rounded square with a dark ">>" chevron.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// Render an RGBA PNG of the given size — the same mark as the in-app logo:
// a teal rounded square with a dark double chevron (Lucide "chevrons-right"
// geometry, 24-unit grid, stroke 2.5, round caps). 4x4 supersampling gives
// smooth anti-aliased edges at every size.
const BG = [0x2d, 0xd4, 0xbf];   // --accent
const FG = [0x03, 0x28, 0x24];   // --on-accent
const SEGMENTS = [               // [x1, y1, x2, y2] in the 24-unit icon grid
  [6, 7, 11, 12], [11, 12, 6, 17],
  [13, 7, 18, 12], [18, 12, 13, 17]
];

function buildPng(size) {
  const radius = size * 0.26;            // matches .logo-mark border-radius
  const glyph = size * 0.64;             // icon box inside the square
  const unit = glyph / 24;
  const off = (size - glyph) / 2;
  const halfW = (2.6 * unit) / 2;        // stroke half-width (a touch heavier than UI)

  function inRounded(x, y) {
    const minx = radius, maxx = size - radius, miny = radius, maxy = size - radius;
    const cx = Math.min(Math.max(x, minx), maxx), cy = Math.min(Math.max(y, miny), maxy);
    const dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  }
  function segDist(px, py, [x1, y1, x2, y2]) {
    const ax = off + x1 * unit, ay = off + y1 * unit, bx = off + x2 * unit, by = off + y2 * unit;
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
    const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
    return Math.sqrt(dx * dx + dy * dy);
  }
  const isMark = (x, y) => SEGMENTS.some((sg) => segDist(x, y, sg) <= halfW);

  const SS = 4;
  const raw = Buffer.alloc(size * (size * 4 + 1)); // +1 filter byte per row
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      let cover = 0, mark = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const px = x + (sx + 0.5) / SS, py = y + (sy + 0.5) / SS;
        if (!inRounded(px, py)) continue;
        cover++;
        if (isMark(px, py)) mark++;
      }
      if (!cover) { raw[o++] = 0; raw[o++] = 0; raw[o++] = 0; raw[o++] = 0; continue; }
      const m = mark / cover;
      raw[o++] = Math.round(BG[0] + (FG[0] - BG[0]) * m);
      raw[o++] = Math.round(BG[1] + (FG[1] - BG[1]) * m);
      raw[o++] = Math.round(BG[2] + (FG[2] - BG[2]) * m);
      raw[o++] = Math.round(255 * cover / (SS * SS));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// Wrap PNGs of several sizes into an .icns (macOS). Each entry is an OSType +
// big-endian length (incl. the 8-byte header) + PNG data; modern macOS reads
// PNG-encoded entries directly.
function buildIcns(entries) {
  const parts = [];
  let total = 8; // 'icns' magic + 4-byte file length
  for (const { type, buf } of entries) {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(buf.length + 8, 4);
    parts.push(head, buf);
    total += buf.length + 8;
  }
  const header = Buffer.alloc(8);
  header.write('icns', 0, 'ascii');
  header.writeUInt32BE(total, 4);
  return Buffer.concat([header, ...parts]);
}

// Wrap several PNGs into one .ico (Vista+ accepts PNG-compressed entries), so
// Windows picks a crisp image for the taskbar, title bar and Explorer.
function pngsToIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size; // 0 => 256
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4);          // color planes
    e.writeUInt16LE(32, 6);         // bits per pixel
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.png)]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const png32 = buildPng(32);
fs.writeFileSync(path.join(outDir, 'icon.png'), png32);
console.log('wrote', path.join(outDir, 'icon.png'), png32.length, 'bytes');

const ico = pngsToIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: buildPng(size) })));
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);
console.log('wrote', path.join(outDir, 'icon.ico'), ico.length, 'bytes');

// macOS .icns (for `npm run dist:mac`, built on a Mac)
const icns = buildIcns([
  { type: 'icp4', buf: buildPng(16) },
  { type: 'icp5', buf: buildPng(32) },
  { type: 'icp6', buf: buildPng(64) },
  { type: 'ic07', buf: buildPng(128) },
  { type: 'ic08', buf: buildPng(256) },
  { type: 'ic09', buf: buildPng(512) },
  { type: 'ic10', buf: buildPng(1024) }
]);
fs.writeFileSync(path.join(outDir, 'icon.icns'), icns);
console.log('wrote', path.join(outDir, 'icon.icns'), icns.length, 'bytes');
