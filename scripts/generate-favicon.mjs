#!/usr/bin/env node
// Pixel-art arrow cursor favicon, drawn on one 16x16 grid and scaled by whole
// numbers only, so every size keeps hard pixel edges.
//   node scripts/generate-favicon.mjs
// Writes app/icon.svg, app/favicon.ico (16/32/48) and app/apple-icon.png (180).
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const OUTLINE = [0x1a, 0x15, 0x23]; // near-black, matches the logo's cursor
const FILL = [0x93, 0x48, 0xff]; // ClickToon logo purple
const PAPER = [0xff, 0xff, 0xff]; // apple-icon background (iOS has no transparency)

// B = outline, W = fill. A classic arrow pointer with its tip at the top left.
const ART = [
  "B.........",
  "BB........",
  "BWB.......",
  "BWWB......",
  "BWWWB.....",
  "BWWWWB....",
  "BWWWWWB...",
  "BWWWWWWB..",
  "BWWWWWWWB.",
  "BWWWWWBBBB",
  "BWWBWWB...",
  "BWB.BWWB..",
  "BB..BWWB..",
  "B....BWWB.",
  ".....BWWB.",
  "......BB..",
];
const SIZE = 16;
const OFFSET_X = 3; // centres the 10-pixel-wide arrow on the 16-pixel grid
const grid = Array.from({ length: SIZE }, (_, y) =>
  Array.from({ length: SIZE }, (_, x) => ART[y]?.[x - OFFSET_X] ?? "."));

function rgba(scale, margin = 0, background = null) {
  const side = SIZE * scale + margin * 2;
  const pixels = Buffer.alloc(side * side * 4);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const cell = grid[Math.floor((y - margin) / scale)]?.[Math.floor((x - margin) / scale)];
    const color = cell === "B" ? OUTLINE : cell === "W" ? FILL : background;
    if (!color || x < margin || y < margin || x >= side - margin || y >= side - margin) {
      if (background) pixels.set([...background, 255], (y * side + x) * 4);
      continue;
    }
    pixels.set([...color, 255], (y * side + x) * 4);
  }
  return { side, pixels };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png({ side, pixels }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0); header.writeUInt32BE(side, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const rows = Buffer.alloc(side * (side * 4 + 1));
  for (let y = 0; y < side; y++) pixels.copy(rows, y * (side * 4 + 1) + 1, y * side * 4, (y + 1) * side * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ side, data }, i) => {
    const e = 6 + 16 * i;
    head[e] = side; head[e + 1] = side; head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.data)]);
}
function svg() {
  const hex = (c) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  const rects = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < SIZE) {
      const cell = row[x];
      let end = x;
      while (end < SIZE && row[end] === cell) end++;
      if (cell !== ".") rects.push(`<rect x="${x}" y="${y}" width="${end - x}" height="1" fill="${hex(cell === "B" ? OUTLINE : FILL)}"/>`);
      x = end;
    }
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${rects.join("")}</svg>\n`;
}

writeFileSync("app/icon.svg", svg());
writeFileSync("app/favicon.ico", ico([1, 2, 3].map((scale) => ({ side: SIZE * scale, data: png(rgba(scale)) }))));
writeFileSync("app/apple-icon.png", png(rgba(9, 18, PAPER))); // 16*9 + 2*18 = 180
console.log("Wrote app/icon.svg, app/favicon.ico (16/32/48), app/apple-icon.png (180)");
