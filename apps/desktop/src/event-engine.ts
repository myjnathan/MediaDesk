import { execFile, spawn } from 'node:child_process'
import { constants, existsSync } from 'node:fs'
import { copyFile, link, lstat, mkdtemp, readFile, rename, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'

const run = promisify(execFile)
const env = { HOME: homedir(), TMPDIR: tmpdir(), PATH: '/usr/bin:/bin' }
const options = { env, timeout: 7_200_000, maxBuffer: 16 * 1024 * 1024, killSignal: 'SIGKILL' as const }
const ffmpeg = ['-nostdin', '-hide_banner', '-nostats', '-xerror', '-n']
const allowed = ['-protocol_whitelist', 'file', '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,wav,mp3,aac,flac,ogg,aiff,matroska,webm,mpegts,mpeg,avi,caf']

function tool(name: string) {
  const executable = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']
    .map(dir => join(dir, name)).find(path => existsSync(path))
  if (!executable) throw new Error('找不到本机工具 ' + name)
  return executable
}

async function convert(args: string[], timeout = options.timeout) {
  const binary = tool('ffmpeg')
  try {
    return await run(binary, [...ffmpeg, ...args], { ...options, timeout })
  } catch {
    throw new Error('媒体处理失败，请检查原片能否播放、选段范围与可用空间。')
  }
}

const probeResult = z.object({
  streams: z.array(z.object({
    codec_type: z.string(),
    channels: z.number().optional(),
    duration: z.string().optional(),
    disposition: z.object({ attached_pic: z.number().optional() }).optional(),
  })),
  format: z.object({ duration: z.string().optional() }),
})

export async function probe(path: string) {
  if (!isAbsolute(path) || !(await lstat(path)).isFile()) throw new Error('请重新选择本机素材文件。')
  const binary = tool('ffprobe')
  try {
    const { stdout } = await run(binary, ['-v', 'error', ...allowed, '-show_entries',
      'format=duration:stream=codec_type,channels,duration:stream_disposition=attached_pic', '-of', 'json', path], options)
    const metadata = probeResult.parse(JSON.parse(stdout))
    const audioStreams = metadata.streams.filter(stream => stream.codec_type === 'audio')
    const audio = audioStreams[0]
    const video = metadata.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    const duration = Number(audio?.duration ?? metadata.format.duration)
    if ((!audio && !video) || !Number.isFinite(duration) || duration <= 0) throw new Error()
    return { duration, audio: !!audio, video: !!video, channels: audio?.channels ?? 0, audioStreams: audioStreams.length }
  } catch {
    throw new Error('无法读取素材时长或音视频轨道，请更换本机文件。')
  }
}

export async function inspectSource(path: string) {
  const info = await probe(path)
  const silences: { start: number; end: number }[] = []
  if (info.audio) {
    const { stderr } = await convert([...allowed, '-i', path, '-map', '0:a:0', '-af',
      'asetpts=PTS-STARTPTS,silencedetect=noise=-40dB:d=0.5', '-f', 'null', '-'])
    let start: number | undefined
    for (const match of stderr.matchAll(/^\[silencedetect[^\]]*\] silence_(start|end): (\S+)/gm)) {
      const time = Math.max(0, Math.min(info.duration, Number(match[2])))
      if (match[1] === 'start') start = time
      else if (start !== undefined && start < time) {
        silences.push({ start, end: time })
        start = undefined
      }
    }
  }
  return { ...info, silences }
}

async function audioSource(path: string) {
  const info = await probe(path)
  if (!info.audio) throw new Error('素材没有音轨，请选择包含原声的文件。')
  return info
}

const MAX_SCENES = 200
const SCENE_GAP_MS = 200

export async function detectScenes(path: string, timeoutMs = 7_200_000): Promise<number[]> {
  const info = await probe(path)
  if (!info.video) throw new Error('素材没有画面，无法检测镜头切换。')
  const { stderr } = await convert([...allowed, '-i', path, '-map', '0:V:0', '-an',
    '-vf', "fps=5,scale=160:-2,select='gt(scene,0.28)',showinfo",
    '-frames:v', String(MAX_SCENES), '-f', 'null', '-'], timeoutMs)
  const scenes: number[] = []
  for (const match of stderr.matchAll(/pts_time:(\S+)/g)) {
    const time = Number(match[1])
    if (!Number.isFinite(time) || time < 0 || time > info.duration) continue
    const ms = Math.round(time * 1000)
    const last = scenes.at(-1)
    if (last !== undefined && ms - last < SCENE_GAP_MS) continue
    scenes.push(ms)
    if (scenes.length >= MAX_SCENES) break
  }
  return scenes.map(ms => ms / 1000)
}

export type VisualLabel = { id: string; confidence: number }
export type VisualShot = { start: number; end: number; quality: number; labels: VisualLabel[] }

const MAX_VISUAL_SAMPLES = 24
const VISUAL_SCALE = 'scale=480:-2'
const VISUAL_STATS = 'scale=64:36:force_original_aspect_ratio=increase,crop=64:36,format=gray'
const MIN_CONFIDENCE = 0.65
const MIN_LUMA = 12
const MAX_LUMA = 244
const MIN_CONTRAST = 12
const HELPER_TIMEOUT_MS = 45_000
const HELPER_OUTPUT_BYTES = 64 * 1024
const VISUAL_BUDGET_MS = 180_000
const SCENE_TIMEOUT_MS = 60_000
const EXTRACT_TIMEOUT_MS = 20_000
const helperResult = z.object({
  images: z.array(z.object({
    labels: z.array(z.object({ id: z.string().min(1).max(128), confidence: z.number().min(0).max(1) })).max(12),
  })).max(MAX_VISUAL_SAMPLES),
})

function pickScenes<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items
  const picked: T[] = []
  const seen = new Set<number>()
  for (let i = 0; i < limit; i++) {
    const index = Math.round(i * (items.length - 1) / Math.max(1, limit - 1))
    if (seen.has(index)) continue
    seen.add(index)
    const item = items[index]
    if (item !== undefined) picked.push(item)
  }
  return picked
}

function frameQuality(gray: Uint8Array): { quality: number } | undefined {
  if (!gray.length) return undefined
  let sum = 0
  let squares = 0
  for (const value of gray) {
    sum += value
    squares += value * value
  }
  const mean = sum / gray.length
  const contrast = Math.sqrt(Math.max(0, squares / gray.length - mean * mean))
  if (mean < MIN_LUMA || mean > MAX_LUMA || contrast < MIN_CONTRAST) return undefined
  const tone = 1 - Math.abs(mean - 128) / 128
  const quality = Math.round(Math.max(0, Math.min(1, 0.75 * Math.min(1, contrast / 80) + 0.25 * tone)) * 1000) / 1000
  return { quality }
}

async function extractVisualSample(path: string, time: number, jpg: string, raw: string, timeout: number) {
  const binary = tool('ffmpeg')
  try {
    await run(binary, [...ffmpeg, ...allowed, '-ss', time.toFixed(6), '-i', path, '-an', '-sn', '-dn',
      '-filter_complex', '[0:V:0]split=2[a][b];[a]' + VISUAL_SCALE + '[s1];[b]' + VISUAL_STATS + '[s2]',
      '-map', '[s1]', '-frames:v', '1', '-update', '1', '-q:v', '3', jpg,
      '-map', '[s2]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', raw],
    { env, timeout, maxBuffer: 256 * 1024, killSignal: 'SIGKILL' as const })
  } catch {
    throw new Error('画面抽帧失败，请重试或继续原声剪辑。')
  }
}

/**
 * Classify one local video into whole-scene shots using bounded mid-scene frame samples.
 * @param path - Absolute authorized local video path.
 * @param options - Host-provided recognizer path and cancellation check.
 * @returns Recognized shots with Chinese-mappable vision labels and image quality.
 */
export async function classifyVisual(
  path: string,
  options: { helper?: string; active?: () => boolean } = {},
): Promise<VisualShot[]> {
  const active = options.active ?? (() => true)
  if (!active()) throw new Error('项目已切换。')
  const info = await probe(path)
  if (!info.video) throw new Error('素材没有画面，无法分析画面。')
  const cuts = await detectScenes(path, SCENE_TIMEOUT_MS)
  if (!active()) throw new Error('项目已切换。')
  const edges = [0, ...cuts.filter(time => time > 0 && time < info.duration), info.duration]
  const scenes: { start: number; end: number }[] = []
  for (let i = 0; i < edges.length - 1; i++) {
    const start = edges[i] ?? 0
    const end = edges[i + 1] ?? start
    if (end - start > 0.001) scenes.push({ start, end })
  }
  const picked = pickScenes(scenes, MAX_VISUAL_SAMPLES)
  const deadline = Date.now() + VISUAL_BUDGET_MS
  const dir = await mkdtemp(join(tmpdir(), 'alca-visual-'))
  try {
    const kept: { start: number; end: number; quality: number }[] = []
    for (const [index, scene] of picked.entries()) {
      if (!active()) throw new Error('项目已切换。')
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('画面分析超时，请缩短原片或重试。')
      const candidateJpg = join(dir, 'c' + String(index) + '.jpg')
      const candidateRaw = join(dir, 'c' + String(index) + '.raw')
      await extractVisualSample(path, (scene.start + scene.end) / 2, candidateJpg, candidateRaw,
        Math.min(EXTRACT_TIMEOUT_MS, remaining))
      const gray = new Uint8Array(await readFile(candidateRaw))
      const quality = frameQuality(gray)
      if (!quality) continue
      const target = join(dir, 'j' + String(kept.length) + '.jpg')
      await rename(candidateJpg, target)
      kept.push({ ...scene, quality: quality.quality })
    }
    if (!kept.length) return []
    const helper = options.helper
    if (!helper || !isAbsolute(helper) || !existsSync(helper)) {
      throw new Error('本机画面识别组件不可用，可继续原声剪辑。')
    }
    if (!active()) throw new Error('项目已切换。')
    let parsed: z.infer<typeof helperResult>
    try {
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error()
      const { stdout } = await run(helper, ['classify'], {
        cwd: dir, timeout: Math.min(HELPER_TIMEOUT_MS, remaining), maxBuffer: HELPER_OUTPUT_BYTES, killSignal: 'SIGKILL' as const,
        env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', HOME: process.env.HOME ?? homedir() },
      })
      if (Buffer.byteLength(stdout, 'utf8') > HELPER_OUTPUT_BYTES) throw new Error()
      parsed = helperResult.parse(JSON.parse(stdout))
    } catch {
      throw new Error('画面识别失败，请重试或继续原声剪辑。')
    }
    if (!active()) throw new Error('项目已切换。')
    if (parsed.images.length !== kept.length) throw new Error('画面识别失败，请重试或继续原声剪辑。')
    const shots: VisualShot[] = []
    for (const [index, scene] of kept.entries()) {
      const image = parsed.images[index]
      if (!image) continue
      const labels = image.labels
        .filter(label => label.confidence >= MIN_CONFIDENCE)
        .map(label => ({ id: label.id, confidence: label.confidence }))
      if (!labels.length) continue
      shots.push({ start: scene.start, end: scene.end, quality: scene.quality, labels })
    }
    return shots
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

const FRAME_MAX_EDGE = 1280
const FRAME_MAX_BYTES = 8 * 1024 * 1024
const FRAME_TIMEOUT_MS = 12_000
const FRAME_SCALE = "scale='min(" + FRAME_MAX_EDGE + ",iw)':'min(" + FRAME_MAX_EDGE + ",ih)':force_original_aspect_ratio=decrease"

/**
 * Extracts one deterministic JPEG frame near a source time through local ffmpeg and bounded stdout.
 * @param path - Absolute authorized local video path.
 * @param time - Source time in seconds within the probed duration.
 * @param options - Cancellation check, timeout and output byte bound.
 * @returns A single JPEG byte array sized within the 1280 px maximum edge.
 */
export async function extractFrame(
  path: string,
  time: number,
  options: { active?: () => boolean; timeoutMs?: number; maxBytes?: number } = {},
): Promise<Uint8Array> {
  const active = options.active ?? (() => true)
  if (!Number.isFinite(time) || time < 0) throw new Error('取帧时间无效。')
  if (!active()) throw new Error('项目已切换。')
  const info = await probe(path)
  if (!info.video) throw new Error('素材没有画面，无法取帧。')
  if (time >= info.duration) throw new Error('取帧时间超出原片范围。')
  if (!active()) throw new Error('项目已切换。')
  const timeoutMs = Math.max(1, Math.floor(options.timeoutMs ?? FRAME_TIMEOUT_MS))
  const maxBytes = Math.max(1, Math.floor(options.maxBytes ?? FRAME_MAX_BYTES))
  const binary = tool('ffmpeg')
  const args = [...ffmpeg, ...allowed, '-ss', time.toFixed(6), '-i', path, '-map', '0:V:0',
    '-an', '-sn', '-dn', '-vf', FRAME_SCALE, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', 'pipe:1']
  return await new Promise<Uint8Array>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const chunks: Buffer[] = []
    let total = 0
    const child = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (error) {
        child.kill('SIGKILL')
        reject(error)
        return
      }
      const bytes = Buffer.concat(chunks, total)
      if (bytes.length < 4 || bytes.length > maxBytes || bytes[0] !== 0xff || bytes[1] !== 0xd8 ||
        bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
        reject(new Error('取帧失败，请重试。'))
        return
      }
      resolve(new Uint8Array(bytes))
    }
    timer = setTimeout(() => { finish(new Error('取帧超时，请重试。')) }, timeoutMs)
    child.on('error', () => { finish(new Error('取帧失败，请检查原片与本地工具。')) })
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return
      if (!active()) { finish(new Error('项目已切换。')); return }
      total += chunk.length
      if (total > maxBytes) { finish(new Error('取帧输出过大。')); return }
      chunks.push(chunk)
    })
    child.stderr.resume()
    child.on('close', (code) => {
      if (settled) return
      if (!active()) { finish(new Error('项目已切换。')); return }
      if (code !== 0) { finish(new Error('取帧失败，请检查原片能否播放。')); return }
      finish()
    })
  })
}

export async function transcribe(
  path: string,
  controls: { cli?: string; exec?: typeof run } = {},
): Promise<string> {
  const source = await inspectSource(path)
  if(!source.audio)throw Error('素材没有音轨。')
  const model = process.env.ALCA_WHISPERKIT_MODEL ?? ['small','base','tiny']
    .map(size => join(homedir(), 'Documents', 'huggingface', 'models', 'argmaxinc', 'whisperkit-coreml', 'openai_whisper-' + size))
    .find(completeModel)
  if (!model || !isAbsolute(model) || !completeModel(model)) {
    throw new Error('缺少本地 WhisperKit 模型，请导入 SRT，或将 ALCA_WHISPERKIT_MODEL 指向完整模型目录。')
  }
  const dir = await mkdtemp(join(tmpdir(), 'alca-speech-'))
  try {
    const audio = join(dir, 'source.wav')
    await convert([...allowed, '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', '16000', audio])
    const cli = controls.cli ?? tool('whisperkit-cli')
    const execute = controls.exec ?? run
    try {
      await execute('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', cli,
        'transcribe', '--model-path', model, '--audio-path', audio, '--chunking-strategy', 'vad',
        '--skip-special-tokens', '--language', 'zh', '--report', '--report-path', dir], { ...options, cwd: dir })
      const report = join(dir, 'source.srt')
      const stats = await lstat(report)
      if (!stats.isFile()) throw new Error()
      const srt = await readFile(report, 'utf8')
      if (!srt.includes('-->')) throw new Error()
      return cleanAsr(srt, source.duration, source.silences)
    } catch {
      throw new Error('本地转写未得到字幕，请检查模型与分词器缓存，或直接导入 SRT。')
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

type Clip = { path: string; start: number; end: number; picture?: { path: string; start: number; duration: number } }

function linkUnsupported(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) return false
  const code = (error as { code?: unknown }).code
  return code === 'ENOTSUP' || code === 'EOPNOTSUPP' || code === 'ENOSYS'
}

async function publish(staged: string, dest: string, linkFile: typeof link): Promise<void> {
  try {
    await linkFile(staged, dest)
    return
  } catch (error) {
    if (!linkUnsupported(error)) throw error
  }
  await copyFile(staged, dest, constants.COPYFILE_EXCL)
}

export async function renderEvent(
  clips: Clip[],
  format: 'wav' | 'mp3' | 'mp4',
  dest: string,
  controls: { link?: typeof link } = {},
): Promise<void> {
  if (!clips.length || !['wav', 'mp3', 'mp4'].includes(format) || !isAbsolute(dest) || existsSync(dest)) {
    throw new Error('请选择片段并导出到新的本机文件，不覆盖原片。')
  }
  const inputs: string[] = []
  const filters: string[] = []
  const parts: string[] = []
  const sources = new Map<string, Awaited<ReturnType<typeof audioSource>>>()
  const pictures = new Map<string, Awaited<ReturnType<typeof probe>>>()
  const usedPictures = new Map<string, { start: number; end: number }[]>()
  const video = format === 'mp4'
  let inputCount = 0
  for (const [index, { path, start, end, picture }] of clips.entries()) {
    const i = String(index)
    const info = sources.get(path) ?? await audioSource(path)
    sources.set(path, info)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > info.duration) {
      throw new Error('选段超出原声范围，请调整起止时间。')
    }
    const length = (end - start).toFixed(6)
    inputs.push(...allowed, '-ss', start.toFixed(6), '-t', length, '-i', path)
    const audioInput = String(inputCount++)
    filters.push('[' + audioInput + ':a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a' + i + ']')
    if (video) {
      let pictureInput: string | undefined
      let hasPicture = false
      if (picture) {
        if (!Number.isFinite(picture.start) || !Number.isFinite(picture.duration) || picture.start < 0 ||
          picture.duration <= 0 || Math.abs(picture.duration - (end - start)) > 1e-3) {
          throw new Error('配画选段无效，请调整镜头范围。')
        }
        const pictureInfo = pictures.get(picture.path) ?? await probe(picture.path)
        pictures.set(picture.path, pictureInfo)
        if (!pictureInfo.video) throw new Error('配画素材没有画面，请选择可用镜头。')
        if (picture.start + picture.duration > pictureInfo.duration + 1e-6) {
          throw new Error('配画选段超出镜头范围，请调整后再导出。')
        }
        const used = usedPictures.get(picture.path) ?? []
        if (used.some(item => picture.start < item.end - 1e-6 && picture.start + picture.duration > item.start + 1e-6)) {
          throw new Error('配画镜头不能重复使用，请更换镜头后再导出。')
        }
        used.push({ start: picture.start, end: picture.start + picture.duration })
        usedPictures.set(picture.path, used)
        inputs.push(...allowed, '-ss', picture.start.toFixed(6), '-t', picture.duration.toFixed(6), '-i', picture.path)
        pictureInput = String(inputCount++)
        hasPicture = true
      }
      const source = hasPicture && pictureInput
        ? '[' + pictureInput + ':V:0]'
        : info.video ? '[' + audioInput + ':V:0]' : ''
      const base = source
        ? source + 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2'
        : 'color=black:size=1280x720:d=' + length
      filters.push(base + ',setsar=1,format=yuv420p,fps=25,trim=duration=' + length + ',setpts=PTS-STARTPTS[v' + i + ']')
      parts.push('[v' + i + ']')
    }
    parts.push('[a' + i + ']')
  }
  const outputs = video ? '1:a=1[v][raw]' : '0:a=1[raw]'
  filters.push(parts.join('') + 'concat=n=' + String(clips.length) + ':v=' + outputs)
  filters.push('[raw]afftdn=nr=8,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]')
  const codecs = { wav: ['-c:a', 'pcm_s16le'], mp3: ['-c:a', 'libmp3lame', '-b:a', '192k'],
    mp4: ['-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart'] }
  const dir = await mkdtemp(join(dirname(dest), '.alca-event-'))
  try {
    const staged = join(dir, 'cut.' + format)
    await convert([...inputs, '-filter_complex', filters.join(';'), '-map', '[a]', ...codecs[format], staged])
    const result = await audioSource(staged)
    const expected = clips.reduce((sum, clip) => sum + (clip.end - clip.start), 0)
    if (result.video !== video || Math.abs(result.duration - expected) > 0.1) throw new Error('导出时长或轨道异常，请检查选段。')
    // Exclusive publication on the same volume also protects a destination created during encoding.
    await publish(staged, dest, controls.link ?? link)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function cleanAsr(srt: string, duration = Infinity, silences: { start: number; end: number }[] = []): string {
  const cues: string[] = []
  const toMs = (m: RegExpExecArray, o: number) => (Number(m[o]) * 3600 + Number(m[o + 1]) * 60 + Number(m[o + 2])) * 1000 + Number(m[o + 3])
  const re = /^(\d{2}):([0-5]\d):([0-5]\d),(\d{3})\s*-->\s*(\d{2}):([0-5]\d):([0-5]\d),(\d{3})/
  const sorted = silences.slice().sort((a, b) => a.start - b.start)
  for (const block of srt.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n')
    const i = lines.findIndex(l => l.includes('-->'))
    if (i < 0) continue
    const line = lines[i]
    if (!line) continue
    const time = line.trim()
    const m = re.exec(time)
    if (!m) continue
    const start = toMs(m, 1)/1000, end = toMs(m, 5)/1000
    if (end <= start || end > duration) continue
    let covered = start
    for (const s of sorted) { if (s.start > covered) break; if (s.end > covered) covered = s.end; if (covered >= end) break }
    if (covered >= end) continue
    const text = lines.slice(i + 1).join(' ').replace(/<\|[^|]*\|>/g, ' ').replace(/\s+/g, ' ').trim()
    if (text) cues.push(`${cues.length + 1}\n${time}\n${text}`)
  }
  if (!cues.length) throw new Error('未识别到有效语音文本')
  return cues.join('\n\n')
}

export function completeModel(folder: string): boolean {
  return [
    'AudioEncoder.mlmodelc/weights/weight.bin',
    'TextDecoder.mlmodelc/weights/weight.bin',
    'MelSpectrogram.mlmodelc',
  ].every(p => existsSync(join(folder, p)))
}

export type CueRange = { id: string; start: number; end: number }
export type SpeakerSuggestion = { cueId: string; speaker: string }
export type ChannelSuggestion = { cueId: string; side: 'left' | 'right' }

const RTTM_BYTES = 1024 * 1024
const RTTM_LINES = 50_000
const RTTM_LABELS = 256
const RTTM_NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)$/

function coverageInUnion(starts: number[], ends: number[], prefix: number[], start: number, end: number): number {
  let low = 0
  let high = ends.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (ends[mid]! <= start) low = mid + 1
    else high = mid
  }
  const first = low
  if (first >= starts.length || starts[first]! >= end) return 0
  low = first
  high = starts.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (starts[mid]! < end) low = mid + 1
    else high = mid
  }
  const last = low - 1
  if (last < first) return 0
  if (first === last) {
    const from = Math.max(start, starts[first]!)
    const to = Math.min(end, ends[first]!)
    return to > from ? to - from : 0
  }
  const firstPart = ends[first]! - Math.max(start, starts[first]!)
  const middle = prefix[last]! - prefix[first + 1]!
  const lastPart = Math.min(end, ends[last]!) - starts[last]!
  return firstPart + middle + lastPart
}

export function alignRttm(
  text: string,
  source: string,
  cues: CueRange[],
  duration: number,
  options: { audioStreams?: number } = {},
): SpeakerSuggestion[] {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > RTTM_BYTES) throw new Error('RTTM 文件过大，请缩小标注范围。')
  const name = basename(source)
  if (!name || !Number.isFinite(duration) || duration <= 0) throw new Error('原片信息无效。')
  if ((options.audioStreams ?? 0) > 1) throw new Error('原片有多个音轨，无法确定 RTTM 对应音轨。')
  const lines = text.replace(/^﻿/, '').split(/\r\n?|\n/)
  if (lines.length > RTTM_LINES) throw new Error('RTTM 行数过多，无法自动对齐。')
  const intervals: { start: number; end: number; label: string }[] = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    const fields = line.split(/\s+/)
    if (fields.length !== 10 || fields[0] !== 'SPEAKER') throw new Error('RTTM 存在无法识别的行。')
    if (fields[1] !== name) throw new Error('RTTM 来源与原片不一致。')
    if (fields[2] !== '1' && fields[2] !== '<NA>') throw new Error('RTTM 存在多音轨或声道歧义。')
    const startField = fields[3] ?? ''
    const lengthField = fields[4] ?? ''
    if (!RTTM_NUMBER.test(startField) || !RTTM_NUMBER.test(lengthField)) throw new Error('RTTM 时间范围无效。')
    const start = Number(startField)
    const length = Number(lengthField)
    const end = start + length
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || length <= 0 || end > duration + 1e-6) {
      throw new Error('RTTM 时间范围超出原片。')
    }
    const label = fields[7]
    if (!label || label === '<NA>') throw new Error('RTTM 缺少说话人标签。')
    intervals.push({ start, end, label })
  }
  if (!intervals.length) throw new Error('RTTM 没有可用的说话人区间。')
  for (const cue of cues) {
    if (!cue || typeof cue.id !== 'string' || !cue.id || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) ||
      cue.start < 0 || cue.end <= cue.start || cue.end > duration + 0.001) throw new Error('原句时间范围无效。')
  }
  const byLabel = new Map<string, { start: number; end: number }[]>()
  for (const item of intervals) {
    const list = byLabel.get(item.label) ?? []
    list.push({ start: item.start, end: item.end })
    byLabel.set(item.label, list)
  }
  if (byLabel.size > RTTM_LABELS) throw new Error('RTTM 说话人标签过多，无法自动对齐。')
  const merged = new Map<string, { start: number; end: number }[]>()
  for (const [label, list] of byLabel) {
    list.sort((a, b) => a.start - b.start || a.end - b.end)
    const union: { start: number; end: number }[] = []
    for (const item of list) {
      const last = union.at(-1)
      if (last && item.start <= last.end + 1e-9) last.end = Math.max(last.end, item.end)
      else union.push({ ...item })
    }
    merged.set(label, union)
  }
  const order = [...merged.keys()].sort((a, b) => {
    const first = (merged.get(a)?.[0]?.start ?? 0) - (merged.get(b)?.[0]?.start ?? 0)
    return first || (a < b ? -1 : a > b ? 1 : 0)
  })
  const anonymous = new Map(order.map((label, i) => [label, '发言人 ' + String(i + 1)]))
  const entries = [...merged].map(([label, list]) => {
    const starts = list.map(item => item.start)
    const ends = list.map(item => item.end)
    const prefix = [0]
    for (let i = 0; i < list.length; i++) prefix.push(prefix[i]! + (ends[i]! - starts[i]!))
    return { label, starts, ends, prefix }
  })
  const suggestions: SpeakerSuggestion[] = []
  for (const cue of cues) {
    let label: string | undefined
    let total = 0
    let mixed = false
    for (const entry of entries) {
      const covered = coverageInUnion(entry.starts, entry.ends, entry.prefix, cue.start, cue.end)
      if (covered <= 1e-9) continue
      if (label !== undefined) { mixed = true; break }
      label = entry.label
      total = covered
    }
    if (mixed || label === undefined) continue
    if (total + 1e-9 >= 0.8 * (cue.end - cue.start)) {
      const speaker = anonymous.get(label)
      if (speaker) suggestions.push({ cueId: cue.id, speaker })
    }
  }
  return suggestions
}

const WINDOW_SECONDS = 0.02
const WINDOW_RATE = 8000
const WINDOW_SAMPLES = 160
const WINDOW_BYTES = WINDOW_SAMPLES * 4
const MIN_DBFS = -45
const MIN_CHANNEL_DIFF_DB = 12
const MIN_VOICE_MS = 200
const MIN_AMBIGUOUS_MS = 100
const MAX_ACTIVE_CUES = 64
const MIN_COVERAGE = 0.3
const MAX_DECODE_SECONDS = 6 * 3600
const DECODE_TIMEOUT_MS = 300_000
const ACTIVE_EVERY_WINDOWS = 25

export async function channelAdvice(
  path: string,
  cues: CueRange[],
  options: { active?: () => boolean; timeoutMs?: number; maxSeconds?: number } = {},
): Promise<ChannelSuggestion[]> {
  const active = options.active ?? (() => true)
  if (!active()) throw new Error('项目已切换。')
  const info = await probe(path)
  if (!info.audio) throw new Error('素材没有音轨，无法辨别左右麦。')
  if (info.audioStreams > 1) throw new Error('原片有多个音轨，无法辨别左右麦。')
  if (info.channels !== 2) throw new Error('原片不是双声道，无法辨别左右麦。')
  type State = { cue: CueRange; left: number; right: number; ambiguous: number }
  const states: State[] = []
  for (const cue of cues) {
    if (!cue || typeof cue.id !== 'string' || !cue.id || !Number.isFinite(cue.start) || !Number.isFinite(cue.end) ||
      cue.start < 0 || cue.end <= cue.start || cue.end > info.duration + 1e-6) continue
    states.push({ cue, left: 0, right: 0, ambiguous: 0 })
  }
  if (!states.length) return []
  const sorted = states.slice().sort((a, b) => a.cue.start - b.cue.start)
  const ends = sorted.map(item => item.cue.end).sort((a, b) => a - b)
  let activeCount = 0
  let ended = 0
  for (const state of sorted) {
    while (ended < ends.length && ends[ended]! <= state.cue.start) { ended++; activeCount-- }
    activeCount++
    if (activeCount > MAX_ACTIVE_CUES) throw new Error('原句重叠过多，无法辨别左右麦。')
  }
  const maxSeconds = options.maxSeconds ?? MAX_DECODE_SECONDS
  const timeoutMs = options.timeoutMs ?? DECODE_TIMEOUT_MS
  const binary = tool('ffmpeg')
  const args = [...ffmpeg, ...allowed, '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn',
    '-ac', '2', '-ar', String(WINDOW_RATE), '-f', 's16le', '-']
  let next = 0
  let windowIndex = 0
  let pending: Buffer = Buffer.alloc(0)
  const activeStates: State[] = []
  const consume = (buffer: Buffer) => {
    const center = (windowIndex + 0.5) * WINDOW_SECONDS
    while (next < sorted.length && sorted[next]!.cue.start <= center) activeStates.push(sorted[next++]!)
    for (let i = activeStates.length - 1; i >= 0; i--) {
      if (activeStates[i]!.cue.end <= center) activeStates.splice(i, 1)
    }
    windowIndex++
    if (!activeStates.length) return
    let left = 0
    let right = 0
    for (let i = 0; i < WINDOW_SAMPLES; i++) {
      const l = buffer.readInt16LE(i * 4)
      const r = buffer.readInt16LE(i * 4 + 2)
      left += l * l
      right += r * r
    }
    const db = (sum: number) => sum === 0 ? -Infinity : 10 * Math.log10(sum / WINDOW_SAMPLES / (32768 * 32768))
    const leftDb = db(left)
    const rightDb = db(right)
    if (!(Math.max(leftDb, rightDb) > MIN_DBFS)) return
    if (Math.abs(leftDb - rightDb) < MIN_CHANNEL_DIFF_DB) {
      for (const state of activeStates) state.ambiguous++
      return
    }
    const side = leftDb > rightDb ? 'left' : 'right'
    for (const state of activeStates) state[side]++
  }
  return await new Promise<ChannelSuggestion[]>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const child = spawn(binary, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      child.kill('SIGKILL')
      reject(error)
    }
    timer = setTimeout(() => { fail(new Error('声道分析超时，请重试或缩短原片。')) }, timeoutMs)
    child.on('error', () => { fail(new Error('媒体处理失败，请检查原片与本地工具。')) })
    child.stderr.resume()
    child.stdout.on('data', (chunk: Buffer) => {
      if (settled) return
      try {
        pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
        let offset = 0
        while (pending.length - offset >= WINDOW_BYTES) {
          if (windowIndex % ACTIVE_EVERY_WINDOWS === 0 && !active()) throw new Error('项目已切换。')
          if ((windowIndex + 1) * WINDOW_SECONDS > maxSeconds) throw new Error('原片过长，无法辨别左右麦。')
          consume(pending.subarray(offset, offset + WINDOW_BYTES))
          offset += WINDOW_BYTES
        }
        pending = offset ? Buffer.from(pending.subarray(offset)) : pending
      } catch (error) {
        fail(error instanceof Error ? error : new Error('声道分析失败。'))
      }
    })
    child.on('close', (code) => {
      if (settled) return
      if (code !== 0) { fail(new Error('媒体处理失败，请检查原片能否解码。')); return }
      if (!active()) { fail(new Error('项目已切换。')); return }
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      const suggestions: ChannelSuggestion[] = []
      for (const state of states) {
        if (state.left > 0 && state.right > 0) continue
        if (state.ambiguous * WINDOW_SECONDS * 1000 + 1e-6 >= MIN_AMBIGUOUS_MS) continue
        const count = state.left > 0 ? state.left : state.right
        if (!count) continue
        const ms = count * WINDOW_SECONDS * 1000
        if (ms + 1e-6 < MIN_VOICE_MS || ms + 1e-6 < MIN_COVERAGE * (state.cue.end - state.cue.start) * 1000) continue
        suggestions.push({ cueId: state.cue.id, side: state.left > 0 ? 'left' : 'right' })
      }
      resolve(suggestions)
    })
  })
}
