// Dependency-free icon generator.
//  - assets/icon.png  (32x32)  — tray / window icon
//  - assets/icon.ico  (256x256) — Windows installer / exe icon
// Draws an indigo rounded square with a white ">>" chevron mark.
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

// Render an RGBA PNG of the given size. Geometry scales from the original 32px.
function buildPng(size) {
  const s = size / 32;
  const radius = 7 * s;
  const half = 16 * s;     // vertical/horizontal center
  const markW = 6 * s;     // chevron stroke length
  const tol = 1.6 * s;     // stroke half-thickness

  function inRounded(x, y) {
    const minx = radius, maxx = size - 1 - radius, miny = radius, maxy = size - 1 - radius;
    let cx = x, cy = y;
    if (x < minx) cx = minx; else if (x > maxx) cx = maxx;
    if (y < miny) cy = miny; else if (y > maxy) cy = maxy;
    const dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy <= radius * radius;
  }
  // two ">" chevrons
  function isMark(x, y) {
    for (const oxBase of [9, 16]) {
      const ox = oxBase * s;
      if (x >= ox && x <= ox + markW) {
        const d1 = Math.abs((y - half) - (x - ox)); // down-right stroke
        const d2 = Math.abs((half - y) - (x - ox)); // up-right stroke
        if (y <= half && d2 <= tol) return true;
        if (y >= half && d1 <= tol) return true;
      }
    }
    return false;
  }

  const raw = Buffer.alloc(size * (size * 4 + 1)); // +1 filter byte per row
  let o = 0;
  for (let y = 0; y < size; y++) {
    raw[o++] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      if (inRounded(x, y)) {
        if (isMark(x, y)) { r = 255; g = 255; b = 255; a = 255; }
        else { r = 0x4f; g = 0x46; b = 0xe5; a = 255; }
      }
      raw[o++] = r; raw[o++] = g; raw[o++] = b; raw[o++] = a;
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

// Wrap a 256x256 PNG as a single-image .ico (Vista+ accepts PNG-compressed entries).
function pngToIco(png) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // image count
  const entry = Buffer.alloc(16);
  entry[0] = 0;  // width 0 => 256
  entry[1] = 0;  // height 0 => 256
  entry[2] = 0;  // palette
  entry[3] = 0;  // reserved
  entry.writeUInt16LE(1, 4);           // color planes
  entry.writeUInt16LE(32, 6);          // bits per pixel
  entry.writeUInt32LE(png.length, 8);  // size of image data
  entry.writeUInt32LE(6 + 16, 12);     // offset to image data
  return Buffer.concat([header, entry, png]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const png32 = buildPng(32);
fs.writeFileSync(path.join(outDir, 'icon.png'), png32);
console.log('wrote', path.join(outDir, 'icon.png'), png32.length, 'bytes');

const png256 = buildPng(256);
const ico = pngToIco(png256);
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
