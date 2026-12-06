export interface ZipEntry {
  name: string;
  data: Uint8Array;
  date?: Date;
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_HEADER_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const VERSION_NEEDED = 20;
const UTF8_FLAG = 0x0800;
const STORE_METHOD = 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    crc = CRC_TABLE[(crc ^ data[index]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    time:
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function validateName(name: string, seen: Set<string>): void {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error("zip entry name must not be empty");
  }
  if (name.startsWith("/") || /^[A-Za-z]:[\\/]/.test(name)) {
    throw new Error(`zip entry name must be relative: ${name}`);
  }
  if (name.split(/[\\/]/).includes("..")) {
    throw new Error(`zip entry name must not traverse directories: ${name}`);
  }
  if (seen.has(name)) {
    throw new Error(`duplicate zip entry name: ${name}`);
  }
  seen.add(name);
}

class Writer {
  #chunks: Uint8Array[] = [];
  #length = 0;

  get length(): number {
    return this.#length;
  }

  bytes(data: Uint8Array): void {
    this.#chunks.push(data);
    this.#length += data.length;
  }

  u16(value: number): void {
    this.bytes(new Uint8Array([value & 0xff, (value >>> 8) & 0xff]));
  }

  u32(value: number): void {
    this.bytes(
      new Uint8Array([
        value & 0xff,
        (value >>> 8) & 0xff,
        (value >>> 16) & 0xff,
        (value >>> 24) & 0xff,
      ]),
    );
  }

  toArray(): Uint8Array {
    const out = new Uint8Array(this.#length);
    let offset = 0;
    for (const chunk of this.#chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

export function createZipArchive(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const prepared = entries.map((entry) => {
    validateName(entry.name, seen);
    const nameBytes = encoder.encode(entry.name);
    if (nameBytes.length > 0xffff) {
      throw new Error(`zip entry name is too long: ${entry.name}`);
    }
    const data = entry.data;
    if (data.length > 0xffffffff) {
      throw new Error(`zip entry is too large: ${entry.name}`);
    }
    const { time, date } = dosDateTime(entry.date ?? new Date());
    return { nameBytes, data, crc: crc32(data), time, date };
  });

  const local = new Writer();
  const offsets: number[] = [];
  for (const entry of prepared) {
    offsets.push(local.length);
    local.u32(LOCAL_HEADER_SIGNATURE);
    local.u16(VERSION_NEEDED);
    local.u16(UTF8_FLAG);
    local.u16(STORE_METHOD);
    local.u16(entry.time);
    local.u16(entry.date);
    local.u32(entry.crc);
    local.u32(entry.data.length);
    local.u32(entry.data.length);
    local.u16(entry.nameBytes.length);
    local.u16(0);
    local.bytes(entry.nameBytes);
    local.bytes(entry.data);
  }

  const centralOffset = local.length;
  for (let index = 0; index < prepared.length; index += 1) {
    const entry = prepared[index]!;
    local.u32(CENTRAL_HEADER_SIGNATURE);
    local.u16(VERSION_NEEDED);
    local.u16(VERSION_NEEDED);
    local.u16(UTF8_FLAG);
    local.u16(STORE_METHOD);
    local.u16(entry.time);
    local.u16(entry.date);
    local.u32(entry.crc);
    local.u32(entry.data.length);
    local.u32(entry.data.length);
    local.u16(entry.nameBytes.length);
    local.u16(0);
    local.u16(0);
    local.u16(0);
    local.u16(0);
    local.u32(0);
    local.u32(offsets[index]!);
    local.bytes(entry.nameBytes);
  }
  const centralSize = local.length - centralOffset;

  local.u32(END_OF_CENTRAL_DIRECTORY_SIGNATURE);
  local.u16(0);
  local.u16(0);
  local.u16(prepared.length);
  local.u16(prepared.length);
  local.u32(centralSize);
  local.u32(centralOffset);
  local.u16(0);

  return local.toArray();
}
