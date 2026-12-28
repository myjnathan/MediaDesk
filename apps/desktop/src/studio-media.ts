/** Local, non-destructive media operations for the isolated macOS preview. */
import { MediaError, requireMedia, subtitles, timeline, timelineArgs } from './studio-timeline.ts'
import { readOpening } from './studio-captions.ts'
import { previewFile, type PreviewGrant } from './studio-preview.ts'
import { unpackArchive, type PackEntry } from './studio-archive.ts'
import { pdf } from './studio-pdf.ts'
import { office, type OfficeRow } from './studio-office.ts'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, copyFile, lstat, mkdir, mkdtemp, open, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const maxFile = 128 * 1024 * 1024
const maxText = 2 * 1024 * 1024
const identifier = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(?:txt|md|srt|docx|pptx|xlsx|pdf|png|mp4)$/
type Payload = Record<string, unknown>
type Result = { ok: false; error: string } | {
  ok: true
  entries?: PackEntry[]
  timing?: string
  origin?: string
  noTrack?: boolean
  count?: number
  rows?: OfficeRow[]
  file?: string
  bytes?: Uint8Array
  text?: string
  files?: { file: string; modified: number; size: number }[]
}

function data(value: unknown, limit = maxFile) {
  requireMedia(value instanceof Uint8Array && value.byteLength && value.byteLength <= limit, '文件为空或超出大小限制。')
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength)
}

function command(exe: string, args: string[], input?: Buffer, cwd?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(exe, args, {
      cwd, encoding: 'buffer', timeout: input ? 15000 : 180000, maxBuffer: 8 * 1024 * 1024,
      killSignal: 'SIGKILL', env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
    }, (error, output) => {
      if (error) reject(new MediaError(input ? '文档转换失败。请检查格式、文件大小或加密状态。' : '视频处理失败。请检查视频编码、时长和可用空间。'))
      else resolve(output)
    })
    child.stdin?.on('error', () => { /* The callback reports a failed conversion. */ })
    child.stdin?.end(input)
  })
}

function word(bytes: Buffer, extract: boolean) {
  return command('/usr/bin/textutil', ['-convert', extract ? 'txt' : 'docx', '-format', extract ? 'docx' : 'txt',
    '-stdin', '-stdout', '-noload', '-encoding', 'UTF-8', '-inputencoding', 'UTF-8', '-strip'], bytes)
}

async function binary(tool: 'ffmpeg' | 'ffprobe') {
  for (const folder of ['/opt/homebrew/bin', '/usr/local/bin']) {
    const exe = join(folder, tool)
    if (await access(exe, constants.X_OK).then(() => true, () => false)) return exe
  }
  throw new MediaError('未找到本机 FFmpeg 与 FFprobe，仍可预览和调整区间。')
}

async function clip(req: Payload, root: string, file: string) {
  const plan = timeline(req)
  const bytes = data(req.bytes)
  const temp = await mkdtemp(join(root, '.clip-'))
  try {
    const source = join(temp, 'input.mov')
    const output = join(temp, 'output.mp4')
    await writeFile(source, bytes, { flag: 'wx', mode: 0o600 })
    const flags = ['-v', 'error', '-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0', '-use_absolute_path', '0']
    const probe = await binary('ffprobe')
    const inspect = async (path: string) => {
      const meta = JSON.parse((await command(probe, [...flags, '-show_entries',
        'format=duration:stream=codec_type,width,height,duration', '-of', 'json', path])).toString()) as {
        format: { duration: string }
        streams: { codec_type: string
          width: number
          height: number
          duration?: string }[]
      }
      const video = meta.streams.find(stream => stream.codec_type === 'video')
      requireMedia(video && video.width >= 2 && video.height >= 2 && video.width * video.height <= 9_000_000, '请选用分辨率不超过 900 万像素的视频。')
      return { seconds: Number(video.duration ?? meta.format.duration), audio: meta.streams.some(s => s.codec_type === 'audio') }
    }
    const original = await inspect(source)
    requireMedia(original.seconds <= 600 && plan.cuts.every(cut => cut.end <= original.seconds + 0.04),
      '选段超出实际视频范围或原片超过 10 分钟。')
    for (const [index, cut] of plan.cuts.entries()) {
      if (cut.caption) {
        await writeFile(join(temp, `cut-${index}.txt`), cut.caption.text, { flag: 'wx', mode: 0o600 })
      }
    }
    const operations = timelineArgs(plan, original.audio, source, flags)
    await command(await binary('ffmpeg'), ['-nostdin', '-n', ...operations, '-map_metadata', '-1', '-map_chapters', '-1',
      '-c:v', 'libx264', '-threads', '4', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-movflags', '+faststart',
      '-fs', String(maxFile), output], undefined, temp)
    const result = await inspect(output)
    requireMedia(Math.abs(result.seconds - plan.length) <= 0.15 && (await lstat(output)).size <= maxFile,
      '导出时长或大小超出范围。请缩短片段再试。')
    requireMedia(result.audio === (original.audio && !plan.mute), '成片声音不符合选择，请检查原片音轨。')
    await copyFile(output, join(root, file), constants.COPYFILE_EXCL)
  } finally { await rm(temp, { recursive: true, force: true }) }
}

/** @returns Whether a loading project may read this local album image before activation. */
export function isAlbumRead(payload: unknown): boolean {
  return !!payload && typeof payload === 'object' && 'op' in payload && payload.op === 'read'
    && 'file' in payload && typeof payload.file === 'string' && payload.file.endsWith('.png') && identifier.test(payload.file)
}

/** @param root - Profile export directory. @param file - Opaque generated name. @returns Verified regular media location. */
export async function mediaPath(root: string, file: unknown): Promise<string> {
  requireMedia(typeof file === 'string' && identifier.test(file), '素材标识无效。')
  const path = join(root, file)
  const stat = await lstat(path).catch(() => undefined)
  requireMedia(stat?.isFile() && stat.size > 0 && stat.size <= maxFile, '找不到此副本。请在资料页重新导出。')
  return path
}

/**
 * @param payload - Untrusted renderer input. No filesystem destinations or shell fragments.
 * @param root - Application-owned export folder for this profile.
 * @param python - Absolute bundled Python path from the desktop host.
 * @param helper - Optional packaged on-device text recognizer.
 * @param authorize - Optional Host permission check. Mandatory when opening a conversation file.
 * @returns A generated reference, preview bytes, extracted plain text, or a recoverable error.
 */
export async function processMedia(
  payload: unknown, root: string, python?: string, helper?: string, authorize?: PreviewGrant,
): Promise<Result> {
  try {
    requireMedia(payload && typeof payload === 'object', '请选择一种操作。')
    const req = payload as Payload
    if (req.op === 'unpack') return { ok: true, entries: await unpackArchive(data(req.bytes, 64 * 1024 * 1024)) }
    if (req.op === 'preview') return { ok: true, ...await previewFile(root, req.cwd, req.path, req.sessionId, authorize) }
    if (req.op !== 'read') await mkdir(root, { recursive: true, mode: 0o700 })
    requireMedia((await lstat(root)).isDirectory(), '导出文件夹不可用。')
    if (req.op === 'firstCue') {
      const text = req.source === 'subtitle'
      let bytes: Buffer
      if (req.file !== undefined) {
        requireMedia(!text && req.bytes === undefined && typeof req.file === 'string' && req.file.endsWith('.mp4'), '请选择一个视频副本。')
        const handle = await open(await mediaPath(root, req.file), constants.O_RDONLY | constants.O_NOFOLLOW)
        try { bytes = data(await handle.readFile()) } finally { await handle.close() }
      } else bytes = data(req.bytes, text ? maxText : maxFile)
      const tools = text ? {} : { ffmpeg: await binary('ffmpeg'), ffprobe: await binary('ffprobe'), helper }
      return { ok: true, ...await readOpening(bytes, req.source, root, tools) }
    }
    if (req.op === 'list') {
      const files = []
      for (const file of await readdir(root)) {
        if (!identifier.test(file)) continue
        const item = await lstat(join(root, file)).catch(() => undefined)
        if (item?.isFile()) files.push({ file, size: item.size, modified: item.mtimeMs })
      }
      return { ok: true, files: files.sort((a, b) => b.modified - a.modified) }
    }
    if (req.op === 'read') {
      const handle = await open(await mediaPath(root, req.file), constants.O_RDONLY | constants.O_NOFOLLOW)
      try { return { ok: true, bytes: await handle.readFile() } }
      finally { await handle.close() }
    }
    if (req.op === 'extract') {
      const bytes = data(req.bytes, 12 * 1024 * 1024)
      requireMedia(bytes[0] === 80 && bytes[1] === 75, '请选择 Word DOCX 文档。')
      const text = (await word(bytes, true)).toString('utf8')
      requireMedia(Buffer.byteLength(text) <= maxText, '文字部分超过 2 MiB。')
      return { ok: true, text }
    }
    const base = 'MediaDesk-' + randomUUID() + '.'
    if (req.op === 'clip') {
      await clip(req, root, base + 'mp4')
      return { ok: true, file: base + 'mp4' }
    }
    let file: string
    let bytes: Buffer
    if (req.op === 'subtitles') {
      file = base + 'srt'
      bytes = Buffer.from(subtitles(timeline(req)), 'utf8')
    } else if (req.op === 'pdfInfo' || req.op === 'pdf') {
      const result = await pdf(python, data(req.bytes, 12 * 1024 * 1024), req.op === 'pdfInfo', req.pages)
      if (typeof result === 'number') return { ok: true, count: result }
      bytes = result
      file = base + 'pdf'
    } else if (req.op === 'outline' || req.op === 'office') {
      const { format } = req
      requireMedia(format === 'docx' || format === 'pptx' || format === 'xlsx', '不支持的文档格式。')
      requireMedia(req.op === 'outline' || Array.isArray(req.edits), '缺少修改内容。')
      const result = await office(python, data(req.bytes, 12 * 1024 * 1024), format, req.op === 'outline' ? null : req.edits)
      if (Array.isArray(result)) return { ok: true, rows: result }
      bytes = result
      file = base + format
    } else if (req.op === 'image') {
      bytes = data(req.bytes)
      requireMedia(bytes.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452'
        && bytes.subarray(-12).toString('hex') === '0000000049454e44ae426082', '请选择有效的 PNG 图片。')
      file = base + 'png'
    } else {
      const { text, format } = req
      requireMedia(req.op === 'write' && (format === 'md' || format === 'txt' || format === 'docx'), '不支持该操作。')
      requireMedia(typeof text === 'string' && text.trim() && Buffer.byteLength(text) <= maxText, '文档不可为空，最多 2 MiB。')
      file = base + format
      bytes = format === 'docx' ? await word(Buffer.from(text), false) : Buffer.from(text)
    }
    requireMedia(bytes.length > 0, '无法生成副本。')
    const destination = join(root, file)
    const handle = await open(destination, 'wx', 0o600)
    try { await handle.writeFile(bytes) }
    catch (reason) { await rm(destination, { force: true }); throw reason }
    finally { await handle.close() }
    return { ok: true, file }
  } catch (error) {
    return { ok: false, error: error instanceof MediaError ? error.message : '无法读写本机资料。请检查权限和剩余空间。' }
  }
}
