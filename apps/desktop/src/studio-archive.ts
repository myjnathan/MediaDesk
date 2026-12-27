/** Read a bounded ZIP in memory. No path extracted from an archive reaches the filesystem. */
import { crc32, inflateRaw } from 'node:zlib'
import { promisify } from 'node:util'
import { MediaError, requireMedia } from './studio-timeline.ts'

export type PackEntry = { name: string; bytes: Uint8Array }
const inflate = promisify(inflateRaw)
const mb = 1024 * 1024
const bad = '旧图包不完整或已损坏，请直接选择原图。'
const unsafe = '发布包中有不安全的路径或重复文件，请检查后重试。'
const limit = '发布包最多 100 项，压缩前 96 MiB，压缩后 64 MiB，单图 24 MiB，单篇文案 2 MiB。'
const encoding = new TextDecoder('utf-8', { fatal: true })
function check(value: unknown): asserts value {
  requireMedia(value, bad)
}

// Reject truncated members even when the surrounding ZIP CRC is correct.
function verifyPicture(name: string, bytes: Buffer) {
  if (name.endsWith('.png')) {
    check(bytes.subarray(0,16).toString('hex') === '89504e470d0a1a0a0000000d49484452' && bytes.length >= 57)
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
    requireMedia(width && height && width * height <= 32000000, '请使用 3200 万像素以内的图片。')
    let offset = 8, hasData = false
    while (offset + 12 <= bytes.length) {
      const size = bytes.readUInt32BE(offset)
      const end = offset + 8 + size
      check(end + 4 <= bytes.length && crc32(bytes.subarray(offset + 4, end)) === bytes.readUInt32BE(end))
      const kind = bytes.toString('ascii',offset + 4,offset + 8)
      offset = end + 4
      if (kind === 'IDAT' && size) hasData = true
      if (kind === 'IEND') { check(hasData && !size && offset === bytes.length); return }
    }
    throw new MediaError(bad)
  }
  if (name.endsWith('.webp')) check(bytes.length >= 20 && bytes.toString('ascii',0,4) === 'RIFF'
    && bytes.toString('ascii',8,12) === 'WEBP' && bytes.readUInt32LE(4) === bytes.length - 8)
  else check(bytes.length > 8 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff &&
    bytes[bytes.length-2] === 0xff && bytes[bytes.length-1] === 0xd9)
}

/** @param data - A user-selected or Session-authorized package. @returns Verified members, never a partial list. */
export async function unpackArchive(data: Buffer): Promise<PackEntry[]> {
  try {
    requireMedia(data.length <= 64 * mb, limit)
    let end = data.length - 22
    while (end >= Math.max(0, data.length - 65557) && (data.readUInt32LE(end) !== 0x06054b50 ||
      end + 22 + data.readUInt16LE(end + 20) !== data.length)) end--
    check(end >= Math.max(0, data.length - 65557) && data.readUInt32LE(end + 4) === 0)
    const count = data.readUInt16LE(end + 10)
    requireMedia(count && count <= 100, limit)
    check(data.readUInt16LE(end + 8) === count)
    const index = data.readUInt32LE(end + 16)
    check(index + data.readUInt32LE(end + 12) === end)
    const names = new Set<string>()
    const spans: [number, number][] = []
    const files: PackEntry[] = []
    let offset = index, total = 0
    for (let i = 0; i < count; i++) {
      check(offset + 46 <= end && data.readUInt32LE(offset) === 0x02014b50)
      const flags = data.readUInt16LE(offset + 8), method = data.readUInt16LE(offset + 10)
      const checksum = data.readUInt32LE(offset + 16), packed = data.readUInt32LE(offset + 20)
      const size = data.readUInt32LE(offset + 24), length = data.readUInt16LE(offset + 28)
      const mode = data.readUInt16LE(offset + 40) & 0xf000, local = data.readUInt32LE(offset + 42)
      requireMedia((flags & ~0x80e) === 0 && (method === 0 || method === 8), '仅支持未加密的普通 ZIP 发布包。')
      check(data.readUInt16LE(offset + 34) === 0 && length > 0 && length <= 1024)
      const raw = data.subarray(offset + 46, offset + 46 + length)
      const name = encoding.decode(raw).normalize('NFC')
      const directory = name.endsWith('/')
      const key = (directory ? name.slice(0, -1) : name).toLowerCase()
      requireMedia(!names.has(key) && !/[\\:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name)
        && key.split('/').every(s => !!s && s !== '.' && s !== '..' && s === s.trim())
        && (mode === 0 || mode === (directory ? 0x4000 : 0x8000)), unsafe)
      names.add(key)
      offset += 46 + length + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32)
      check(offset <= end && local + 30 <= index && data.readUInt32LE(local) === 0x04034b50)
      check(data.readUInt16LE(local + 6) === flags && data.readUInt16LE(local + 8) === method &&
        data.readUInt16LE(local + 26) === length && raw.equals(data.subarray(local + 30, local + 30 + length)))
      const start = local + 30 + length + data.readUInt16LE(local + 28)
      const last = start + packed
      check(last <= index && !spans.some(([a,b]) => local < b && last > a))
      spans.push([local,last])
      if ((flags & 8) === 0) check(data.readUInt32LE(local + 14) === checksum &&
        data.readUInt32LE(local + 18) === packed && data.readUInt32LE(local + 22) === size)
      total += size
      const text = /\.(md|txt)$/i.test(name)
      requireMedia(total <= 96 * mb && size <= (text ? 2 : 24) * mb, limit)
      if (directory) { check(!size); continue }
      if (name.startsWith('__MACOSX/') || /(^|\/)\.DS_Store$/.test(name)) continue
      requireMedia(!key.split('/').some(s => s.startsWith('.')), unsafe)
      requireMedia(text || /\.(png|jpe?g|webp)$/i.test(name), '发布包仅支持 PNG、JPEG、WebP、Markdown 和 TXT。')
      check(size > 0 && packed > 0)
      const chunk = data.subarray(start, last)
      const bytes = method === 0 ? Buffer.from(chunk) : await inflate(chunk, { maxOutputLength: size })
      check(bytes.length === size && crc32(bytes) === checksum)
      if (text) check(!encoding.decode(bytes).includes('\0'))
      else verifyPicture(key,bytes)
      files.push({ name, bytes })
    }
    check(offset === end && files.length)
    return files
  } catch (error) {
    if (error instanceof MediaError) throw error
    throw new MediaError(bad)
  }
}
