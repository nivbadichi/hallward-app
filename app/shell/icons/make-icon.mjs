// Writes icons/icon.ico: a plain square in the city's sand colour. A stand-in,
// not a drawing: Windows needs a file here before it will build a program.
// Run from app/shell:  node icons/make-icon.mjs
import fs from 'node:fs';
const N = 32, [r, g, b] = [0xca, 0xa5, 0x6a];
const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
const bih = Buffer.alloc(40);
bih.writeUInt32LE(40, 0); bih.writeInt32LE(N, 4); bih.writeInt32LE(N * 2, 8);
bih.writeUInt16LE(1, 12); bih.writeUInt16LE(32, 14); bih.writeUInt32LE(N * N * 4, 20);
const px = Buffer.alloc(N * N * 4);
for (let i = 0; i < N * N; i++) px.set([b, g, r, 255], i * 4);
const mask = Buffer.alloc(N * 4); // one bit a pixel, rows padded to four bytes; all shown
const img = Buffer.concat([bih, px, mask]);
const entry = Buffer.alloc(16);
entry[0] = N; entry[1] = N; entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(img.length, 8); entry.writeUInt32LE(22, 12);
fs.writeFileSync(new URL('./icon.ico', import.meta.url), Buffer.concat([head, entry, img]));
