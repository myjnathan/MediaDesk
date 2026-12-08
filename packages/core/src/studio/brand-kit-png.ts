// Dependency-free PNG decoder for 8-bit, non-interlaced images. Electron's
// nativeImage can turn any supported logo into canonical PNG bytes; decoding
// those bytes here keeps palette extraction deterministic and identical between
// the main process and the E2E sampler.
import zlib from "node:zlib";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) | (bytes[offset + 1]! << 16) | (bytes[offset + 2]! << 8) | bytes[offset + 3]!) >>> 0
  );
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

function unfilterRow(
  raw: Uint8Array,
  offset: number,
  filter: number,
  previous: Uint8Array,
  bytesPerPixel: number,
): Uint8Array {
  const row = new Uint8Array(previous.length);
  for (let index = 0; index < row.length; index += 1) {
    const value = raw[offset + index]!;
    const left = index >= bytesPerPixel ? row[index - bytesPerPixel]! : 0;
    const up = previous[index]!;
    const upLeft = index >= bytesPerPixel ? previous[index - bytesPerPixel]! : 0;
    let predictor = 0;
    if (filter === 1) predictor = left;
    else if (filter === 2) predictor = up;
    else if (filter === 3) predictor = Math.floor((left + up) / 2);
    else if (filter === 4) predictor = paeth(left, up, upLeft);
    else if (filter !== 0) throw new Error(`unsupported PNG filter: ${filter}`);
    row[index] = (value + predictor) & 0xff;
  }
  return row;
}

export function decodePngToRgba(bytes: Uint8Array): RgbaImage {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8) throw new Error("PNG is empty");
  for (let index = 0; index < SIGNATURE.length; index += 1) {
    if (bytes[index] !== SIGNATURE[index]) throw new Error("not a PNG");
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = readUint32(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    );
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw new Error("truncated PNG chunk");
    if (type === "IHDR") {
      if (length < 13) throw new Error("short PNG header");
      width = readUint32(bytes, start);
      height = readUint32(bytes, start + 4);
      bitDepth = bytes[start + 8]!;
      colorType = bytes[start + 9]!;
      interlace = bytes[start + 12]!;
    } else if (type === "PLTE") {
      palette = bytes.subarray(start, end);
    } else if (type === "IDAT") {
      idat.push(bytes.subarray(start, end));
    } else if (type === "IEND") {
      break;
    }
    offset = end + 4;
  }

  const channels = CHANNELS[colorType];
  if (!width || !height || bitDepth !== 8 || interlace !== 0 || channels === undefined) {
    throw new Error("unsupported PNG (need 8-bit non-interlaced truecolor/palette/gray)");
  }
  if (colorType === 3 && (!palette || palette.length < 3)) throw new Error("PNG palette is missing");
  if (idat.length === 0) throw new Error("PNG has no image data");

  const compressed = Buffer.concat(idat);
  const raw = new Uint8Array(zlib.inflateSync(compressed));
  const rowBytes = width * channels;
  if (raw.length < (rowBytes + 1) * height) throw new Error("PNG image data is truncated");

  const data = new Uint8Array(width * height * 4);
  let previous: Uint8Array = new Uint8Array(rowBytes);
  let cursor = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor]!;
    const row = unfilterRow(raw, cursor + 1, filter, previous, channels);
    cursor += rowBytes + 1;
    for (let x = 0; x < width; x += 1) {
      const source = x * channels;
      const target = (y * width + x) * 4;
      if (colorType === 0) {
        data[target] = row[source]!;
        data[target + 1] = row[source]!;
        data[target + 2] = row[source]!;
        data[target + 3] = 255;
      } else if (colorType === 2) {
        data[target] = row[source]!;
        data[target + 1] = row[source + 1]!;
        data[target + 2] = row[source + 2]!;
        data[target + 3] = 255;
      } else if (colorType === 3) {
        const index = row[source]! * 3;
        if (index + 2 >= palette!.length) throw new Error("PNG palette index out of range");
        data[target] = palette![index]!;
        data[target + 1] = palette![index + 1]!;
        data[target + 2] = palette![index + 2]!;
        data[target + 3] = 255;
      } else if (colorType === 4) {
        data[target] = row[source]!;
        data[target + 1] = row[source]!;
        data[target + 2] = row[source]!;
        data[target + 3] = row[source + 1]!;
      } else {
        data[target] = row[source]!;
        data[target + 1] = row[source + 1]!;
        data[target + 2] = row[source + 2]!;
        data[target + 3] = row[source + 3]!;
      }
    }
    previous = row;
  }
  return { width, height, data };
}
