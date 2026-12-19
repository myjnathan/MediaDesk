import assert from "node:assert/strict";
import { crc32 } from "node:zlib";

const LOCAL_SIGNATURE = 0x04034b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIGNATURE = 0x06054b50;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function u16(zip, at) {
  assert.ok(at >= 0 && at + 2 <= zip.length, `truncated ZIP at byte ${at}`);
  return zip.readUInt16LE(at);
}
function u32(zip, at) {
  assert.ok(at >= 0 && at + 4 <= zip.length, `truncated ZIP at byte ${at}`);
  return zip.readUInt32LE(at);
}
export function checkCardZip(bytes, expectedPages, width, height) {
  const zip = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  assert.ok(Number.isInteger(expectedPages) && expectedPages > 0 && expectedPages <= 99, "expectedPages must be 1-99");
  assert.ok(Number.isInteger(width) && width > 0, "width must be a positive integer");
  assert.ok(Number.isInteger(height) && height > 0, "height must be a positive integer");
  const eocd = zip.length - 22;
  assert.ok(eocd >= 0, "ZIP is truncated");
  assert.equal(u32(zip, eocd), EOCD_SIGNATURE, "missing end of central directory");
  assert.equal(u16(zip, eocd + 4), 0, "multi-disk ZIP is not supported");
  assert.equal(u16(zip, eocd + 6), 0, "multi-disk ZIP is not supported");
  assert.equal(u16(zip, eocd + 8), expectedPages, "wrong entry count on disk");
  assert.equal(u16(zip, eocd + 10), expectedPages, "wrong central directory entry count");
  assert.equal(u16(zip, eocd + 20), 0, "unexpected ZIP comment");
  const cdSize = u32(zip, eocd + 12);
  const cdOffset = u32(zip, eocd + 16);
  assert.equal(cdOffset + cdSize, eocd, "central directory bounds mismatch");
  let cursor = cdOffset;
  let dataEnd = 0;
  let slug;
  for (let page = 1; page <= expectedPages; page += 1) {
    assert.ok(cursor + 46 <= eocd, `central directory is truncated at page ${page}`);
    assert.equal(u32(zip, cursor), CENTRAL_SIGNATURE, `missing central header for page ${page}`);
    assert.equal(u16(zip, cursor + 10), 0, `page ${page} is not stored`);
    const crc = u32(zip, cursor + 16);
    const compressed = u32(zip, cursor + 20);
    const size = u32(zip, cursor + 24);
    const nameLen = u16(zip, cursor + 28);
    const extraLen = u16(zip, cursor + 30);
    const commentLen = u16(zip, cursor + 32);
    const localOffset = u32(zip, cursor + 42);
    const nameEnd = cursor + 46 + nameLen;
    assert.ok(nameEnd + extraLen + commentLen <= eocd, `central header for page ${page} is truncated`);
    const name = zip.toString("utf8", cursor + 46, nameEnd);
    assert.match(name, /^\d{2}-[^/]+\.png$/, `page ${page} has an invalid name: ${name}`);
    assert.equal(name.slice(0, 2), String(page).padStart(2, "0"), `page ${page} is out of order: ${name}`);
    if (slug === undefined) slug = name.slice(3);
    assert.equal(name.slice(3), slug, `page ${page} has a different slug: ${name}`);
    assert.ok(size >= 45, `page ${page} is empty or truncated`);
    assert.equal(compressed, size, `page ${page} is compressed`);
    assert.ok(localOffset + 30 <= cdOffset, `bad local offset for page ${page}`);
    assert.equal(u32(zip, localOffset), LOCAL_SIGNATURE, `missing local header for page ${page}`);
    assert.equal(u16(zip, localOffset + 8), 0, `page ${page} local header is not stored`);
    assert.equal(u32(zip, localOffset + 14), crc, `page ${page} CRC differs between headers`);
    assert.equal(u32(zip, localOffset + 18), size, `page ${page} local size mismatch`);
    assert.equal(u32(zip, localOffset + 22), size, `page ${page} local size mismatch`);
    const localNameLen = u16(zip, localOffset + 26);
    const localExtraLen = u16(zip, localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const end = dataStart + size;
    assert.ok(dataStart <= cdOffset && end <= cdOffset, `page ${page} data is truncated`);
    assert.equal(zip.toString("utf8", localOffset + 30, localOffset + 30 + localNameLen), name, `page ${page} local name mismatch`);
    assert.equal(localOffset, page === 1 ? 0 : dataEnd, `page ${page} is not contiguous`);
    dataEnd = end;
    const data = zip.subarray(dataStart, end);
    assert.equal(crc32(data), crc, `page ${page} CRC32 mismatch`);
    assert.ok(data.subarray(0, 8).equals(PNG_SIGNATURE), `page ${page} is not a PNG`);
    assert.equal(data.readUInt32BE(8), 13, `page ${page} IHDR is malformed`);
    assert.equal(data.toString("latin1", 12, 16), "IHDR", `page ${page} is missing IHDR`);
    assert.equal(data.readUInt32BE(16), width, `page ${page} width mismatch`);
    assert.equal(data.readUInt32BE(20), height, `page ${page} height mismatch`);
    assert.equal(data.readUInt32BE(data.length - 12), 0, `page ${page} is missing IEND`);
    assert.equal(data.toString("latin1", data.length - 8, data.length - 4), "IEND", `page ${page} IEND is malformed`);
    cursor = nameEnd + extraLen + commentLen;
  }
  assert.equal(cursor, eocd, "central directory has trailing bytes");
  assert.equal(dataEnd, cdOffset, "local records do not end at the central directory");
}
