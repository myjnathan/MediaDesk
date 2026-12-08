// Compact QR Code Model 2 encoder (byte mode, ECC level L, versions 1-10).
// The pairing flow only needs an on-screen, scannable QR payload, so mask 0 is
// applied unconditionally: every mask is legal as long as the format bits match.

export interface QrMatrix {
  size: number;
  cells: number[];
}

export class QrCapacityError extends Error {
  constructor(message: string) {
    super(`QrCapacityError: ${message}`);
    this.name = "QrCapacityError";
  }
}

const MAX_VERSION = 10;
const TOTAL_CODEWORDS = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const ECC_CODEWORDS_PER_BLOCK_L = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18];
const NUM_ECC_BLOCKS_L = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4];
const ALIGNMENT_POSITIONS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

function dataCodewords(version: number): number {
  return (
    TOTAL_CODEWORDS[version]! -
    ECC_CODEWORDS_PER_BLOCK_L[version]! * NUM_ECC_BLOCKS_L[version]!
  );
}

function countBits(version: number): number {
  return version <= 9 ? 8 : 16;
}

function gfMultiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}

function reedSolomonDivisor(degree: number): number[] {
  const result = Array.from({ length: degree }, () => 0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j]!, root);
      if (j + 1 < result.length) result[j]! ^= result[j + 1]!;
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
}

function reedSolomonRemainder(data: number[], divisor: number[]): number[] {
  const result = divisor.map(() => 0);
  for (const value of data) {
    const factor = value ^ result.shift()!;
    result.push(0);
    for (let i = 0; i < result.length; i++) {
      result[i]! ^= gfMultiply(divisor[i]!, factor);
    }
  }
  return result;
}

function pickVersion(byteLength: number): number {
  for (let version = 1; version <= MAX_VERSION; version++) {
    const capacity = dataCodewords(version) * 8;
    const needed = 4 + countBits(version) + byteLength * 8;
    if (needed <= capacity) return version;
  }
  throw new QrCapacityError(`payload of ${byteLength} bytes exceeds QR version ${MAX_VERSION}-L`);
}

function buildCodewords(bytes: number[], version: number): number[] {
  const capacity = dataCodewords(version);
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  for (const byte of bytes) push(byte, 8);

  const capacityBits = capacity * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i + j]!;
    data.push(value);
  }

  let pad = 0xec;
  while (data.length < capacity) {
    data.push(pad);
    pad = pad === 0xec ? 0x11 : 0xec;
  }
  return data;
}

function addEccAndInterleave(data: number[], version: number): number[] {
  const numBlocks = NUM_ECC_BLOCKS_L[version]!;
  const eccLength = ECC_CODEWORDS_PER_BLOCK_L[version]!;
  const rawCodewords = TOTAL_CODEWORDS[version]!;
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLength = Math.floor(rawCodewords / numBlocks);
  const divisor = reedSolomonDivisor(eccLength);
  const blocks: number[][] = [];

  let offset = 0;
  for (let index = 0; index < numBlocks; index++) {
    const short = index < numShortBlocks;
    const dataLength = shortBlockLength - eccLength + (short ? 0 : 1);
    const blockData = data.slice(offset, offset + dataLength);
    offset += dataLength;
    const ecc = reedSolomonRemainder(blockData, divisor);
    const block = short ? [...blockData, 0] : blockData;
    blocks.push([...block, ...ecc]);
  }

  const result: number[] = [];
  const padIndex = shortBlockLength - eccLength;
  const blockLength = blocks[0]!.length;
  for (let i = 0; i < blockLength; i++) {
    for (let j = 0; j < blocks.length; j++) {
      if (i === padIndex && j < numShortBlocks) continue;
      result.push(blocks[j]![i]!);
    }
  }
  return result;
}

function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask; // ECC level L = 01
  let remainder = data;
  for (let i = 0; i < 10; i++) {
    remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function versionBits(version: number): number {
  let remainder = version;
  for (let i = 0; i < 12; i++) {
    remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
  }
  return (version << 12) | remainder;
}

function buildMatrix(codewords: number[], version: number): QrMatrix {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  const isFunction = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => false),
  );
  const setFunction = (x: number, y: number, dark: boolean): void => {
    modules[y]![x] = dark;
    isFunction[y]![x] = true;
  };

  const drawFinder = (cx: number, cy: number): void => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const distance = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(x, y, distance !== 2 && distance !== 4);
      }
    }
  };
  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  for (let i = 0; i < size; i++) {
    if (!isFunction[6]![i]) setFunction(i, 6, i % 2 === 0);
    if (!isFunction[i]![6]) setFunction(6, i, i % 2 === 0);
  }

  const positions = ALIGNMENT_POSITIONS[version]!;
  for (let i = 0; i < positions.length; i++) {
    for (let j = 0; j < positions.length; j++) {
      const last = positions.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) {
        continue;
      }
      const cx = positions[i]!;
      const cy = positions[j]!;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunction(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  if (version >= 7) {
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) !== 0;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(a, b, bit);
      setFunction(b, a, bit);
    }
  }

  const drawFormat = (mask: number): void => {
    const bits = formatBits(mask);
    const bit = (index: number): boolean => ((bits >>> index) & 1) !== 0;
    for (let i = 0; i <= 5; i++) setFunction(8, i, bit(i));
    setFunction(8, 7, bit(6));
    setFunction(8, 8, bit(7));
    setFunction(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setFunction(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setFunction(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setFunction(8, size - 15 + i, bit(i));
    setFunction(8, size - 8, true);
  };
  drawFormat(0);

  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      for (let column = 0; column < 2; column++) {
        const x = right - column;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (isFunction[y]![x]) continue;
        if (bitIndex < codewords.length * 8) {
          modules[y]![x] =
            ((codewords[bitIndex >>> 3]! >>> (7 - (bitIndex & 7))) & 1) !== 0;
          bitIndex++;
        }
      }
    }
  }

  const mask = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isFunction[y]![x] && (x + y) % 2 === 0) {
        modules[y]![x] = !modules[y]![x];
      }
    }
  }
  drawFormat(mask);

  const cells: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) cells.push(modules[y]![x] ? 1 : 0);
  }
  return { size, cells };
}

export function encodeQr(text: string): QrMatrix {
  const bytes = Array.from(new TextEncoder().encode(text));
  const version = pickVersion(bytes.length);
  const data = buildCodewords(bytes, version);
  const codewords = addEccAndInterleave(data, version);
  return buildMatrix(codewords, version);
}
