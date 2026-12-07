#!/usr/bin/env node
// Generates the MediaDesk desktop icon set from the same brand mark used by
// the iPhone PWA (apps/pwa/icon.svg). Pure Node: no native image tooling, so
// the committed .icns/.ico can be reproduced byte-for-byte on any OS.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";

const VIEWBOX = 180;
const CORNER_RADIUS = 40;
const CONTENT_SCALE = 0.86;
const SUPERSAMPLE = 4;
const BRAND = [0x00, 0x7a, 0xff];
const WHITE = [0xff, 0xff, 0xff];

// White "M" mark: M46 118V62h18l16 24 16-24h18v56h-16V88l-18 26-18-26v30z
const MARK = [
  [46, 118],
  [46, 62],
  [64, 62],
  [80, 86],
  [96, 62],
  [114, 62],
  [114, 118],
  [98, 118],
  [98, 88],
  [80, 114],
  [62, 88],
  [62, 118],
];

function insideRoundedSquare(x, y) {
  if (x < 0 || y < 0 || x > VIEWBOX || y > VIEWBOX) return false;
  const r = CORNER_RADIUS;
  const cx = Math.min(Math.max(x, r), VIEWBOX - r);
  const cy = Math.min(Math.max(y, r), VIEWBOX - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function insidePolygon(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const intersects = yi > y !== yj > y &&
      x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function sampleColor(px, py, size) {
  const margin = (1 - CONTENT_SCALE) / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;
  const total = SUPERSAMPLE * SUPERSAMPLE;
  for (let sy = 0; sy < SUPERSAMPLE; sy += 1) {
    for (let sx = 0; sx < SUPERSAMPLE; sx += 1) {
      const u = (px + (sx + 0.5) / SUPERSAMPLE) / size;
      const v = (py + (sy + 0.5) / SUPERSAMPLE) / size;
      const x = ((u - margin) / CONTENT_SCALE) * VIEWBOX;
      const y = ((v - margin) / CONTENT_SCALE) * VIEWBOX;
      if (!insideRoundedSquare(x, y)) continue;
      const color = insidePolygon(x, y, MARK) ? WHITE : BRAND;
      r += color[0];
      g += color[1];
      b += color[2];
      a += 1;
    }
  }
  if (a === 0) return [0, 0, 0, 0];
  return [
    Math.round(r / a),
    Math.round(g / a),
    Math.round(b / a),
    Math.round((a / total) * 255),
  ];
}

function renderRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = sampleColor(x, y, size);
      const offset = (y * size + x) * 4;
      rgba[offset] = r;
      rgba[offset + 1] = g;
      rgba[offset + 2] = b;
      rgba[offset + 3] = a;
    }
  }
  return rgba;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const body = Buffer.concat([typeBuffer, data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rowLength = size * 4 + 1;
  const raw = Buffer.alloc(rowLength * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * rowLength] = 0; // filter: none
    rgba.copy(raw, y * rowLength + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ICNS element types map to explicit pixel sizes; several aliases share a PNG.
const ICNS_TYPES = [
  ["icp4", 16],
  ["icp5", 32],
  ["icp6", 64],
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
  ["ic11", 32],
  ["ic12", 64],
  ["ic13", 256],
  ["ic14", 512],
];

function buildIcns(pngBySize) {
  const entries = ICNS_TYPES.map(([type, size]) => {
    const data = pngBySize[size];
    if (!data) throw new Error(`missing PNG for ${size}px`);
    const header = Buffer.alloc(8);
    header.write(type, 0, "ascii");
    header.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([header, data]);
  });
  const body = Buffer.concat(entries);
  const header = Buffer.alloc(8);
  header.write("icns", 0, "ascii");
  header.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([header, body]);
}

const ICO_SIZES = [16, 32, 48, 64, 128, 256];

function buildIco(pngBySize) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(ICO_SIZES.length, 4);
  const directory = Buffer.alloc(16 * ICO_SIZES.length);
  const payloads = [];
  let offset = header.length + directory.length;
  ICO_SIZES.forEach((size, index) => {
    const data = pngBySize[size];
    if (!data) throw new Error(`missing PNG for ${size}px`);
    const entry = index * 16;
    directory[entry] = size === 256 ? 0 : size;
    directory[entry + 1] = size === 256 ? 0 : size;
    directory[entry + 2] = 0; // palette
    directory[entry + 3] = 0; // reserved
    directory.writeUInt16LE(1, entry + 4); // planes
    directory.writeUInt16LE(32, entry + 6); // bits per pixel
    directory.writeUInt32LE(data.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += data.length;
    payloads.push(data);
  });
  return Buffer.concat([header, directory, ...payloads]);
}

const PNG_SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

function generateIconSet(outputDir) {
  const pngBySize = {};
  for (const size of PNG_SIZES) {
    pngBySize[size] = encodePng(size, renderRgba(size));
  }
  const files = {
    png: pngBySize[1024],
    icns: buildIcns(pngBySize),
    ico: buildIco(pngBySize),
  };
  if (outputDir) {
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(path.join(outputDir, "icon.png"), files.png);
    fs.writeFileSync(path.join(outputDir, "icon.icns"), files.icns);
    fs.writeFileSync(path.join(outputDir, "icon.ico"), files.ico);
  }
  return files;
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (invokedPath === import.meta.url) {
  const outputDir = path.resolve("build");
  const files = generateIconSet(outputDir);
  console.log(
    `Wrote ${path.join(outputDir, "icon.png")} (${files.png.length}B), ` +
      `icon.icns (${files.icns.length}B), icon.ico (${files.ico.length}B)`,
  );
}
