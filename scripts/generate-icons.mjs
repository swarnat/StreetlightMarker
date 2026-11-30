/**
 * Generates the PNG app icons without external dependencies (zlib only).
 * Run: npm run icons
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function png(size, draw) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = draw(x / size, y / size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const BG = [15, 23, 42, 255];
const POLE = [203, 213, 225, 255];
const LAMP = [234, 179, 8, 255];

/** Street lamp: pole, arm, lamp head and light cone. `pad` shrinks for maskable safe zone. */
const lamp = (pad) => (u, v) => {
  const x = (u - 0.5) / (1 - 2 * pad) + 0.5;
  const y = (v - 0.5) / (1 - 2 * pad) + 0.5;
  if (x >= 0.40 && x <= 0.47 && y >= 0.22 && y <= 0.88) return POLE; // pole
  if (y >= 0.86 && y <= 0.90 && x >= 0.30 && x <= 0.57) return POLE; // base
  if (y >= 0.20 && y <= 0.26 && x >= 0.40 && x <= 0.70) return POLE; // arm
  if (y >= 0.24 && y <= 0.32 && x >= 0.60 && x <= 0.80) return LAMP; // head
  const cone = y > 0.32 && y < 0.62 && Math.abs(x - 0.7) < (y - 0.32) * 0.55;
  if (cone) return [254, 240, 138, 150];
  return BG;
};

writeFileSync('public/icons/icon-192.png', png(192, lamp(0.05)));
writeFileSync('public/icons/icon-512.png', png(512, lamp(0.05)));
writeFileSync('public/icons/icon-maskable-512.png', png(512, lamp(0.16)));
writeFileSync('public/icons/apple-touch-icon.png', png(180, lamp(0.08)));
console.log('icons written');
