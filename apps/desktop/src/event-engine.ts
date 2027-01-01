import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { link, lstat, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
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

async function convert(args: string[]) {
  const binary = tool('ffmpeg')
  try {
    return await run(binary, [...ffmpeg, ...args], options)
  } catch {
    throw new Error('媒体处理失败，请检查原片能否播放、选段范围与可用空间。')
  }
}

const probeResult = z.object({
  streams: z.array(z.object({
    codec_type: z.string(),
    duration: z.string().optional(),
    disposition: z.object({ attached_pic: z.number().optional() }).optional(),
  })),
  format: z.object({ duration: z.string().optional() }),
})

async function probe(path: string) {
  if (!isAbsolute(path) || !(await lstat(path)).isFile()) throw new Error('请重新选择本机素材文件。')
  const binary = tool('ffprobe')
  try {
    const { stdout } = await run(binary, ['-v', 'error', ...allowed, '-show_entries',
      'format=duration:stream=codec_type,duration:stream_disposition=attached_pic', '-of', 'json', path], options)
    const metadata = probeResult.parse(JSON.parse(stdout))
    const audio = metadata.streams.find(stream => stream.codec_type === 'audio')
    const video = metadata.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
    const duration = Number(audio?.duration ?? metadata.format.duration)
    if ((!audio && !video) || !Number.isFinite(duration) || duration <= 0) throw new Error()
    return { duration, audio: !!audio, video: !!video }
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

export async function detectScenes(path: string): Promise<number[]> {
  const info = await probe(path)
  if (!info.video) throw new Error('素材没有画面，无法检测镜头切换。')
  const { stderr } = await convert([...allowed, '-i', path, '-map', '0:V:0', '-an',
    '-vf', "fps=5,scale=160:-2,select='gt(scene,0.28)',showinfo",
    '-frames:v', String(MAX_SCENES), '-f', 'null', '-'])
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

export async function transcribe(path: string): Promise<string> {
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
    const cli = tool('whisperkit-cli')
    try {
      await run('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', cli,
        'transcribe', '--model-path', model, '--audio-path', audio, '--chunking-strategy', 'vad',
        '--word-timestamps', '--skip-special-tokens', '--language', 'zh', '--report', '--report-path', dir], { ...options, cwd: dir })
      const name = (await readdir(dir)).find(file => file.endsWith('.srt'))
      if (!name) throw new Error()
      const srt = await readFile(join(dir, name), 'utf8')
      if (!srt.includes('-->')) throw new Error()
      return cleanAsr(srt,source.duration,source.silences)
    } catch {
      throw new Error('本地转写未得到字幕，请检查模型与分词器缓存，或直接导入 SRT。')
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

type Clip = { path: string; start: number; end: number }

export async function renderEvent(clips: Clip[], format: 'wav' | 'mp3' | 'mp4', dest: string): Promise<void> {
  if (!clips.length || !['wav', 'mp3', 'mp4'].includes(format) || !isAbsolute(dest) || existsSync(dest)) {
    throw new Error('请选择片段并导出到新的本机文件，不覆盖原片。')
  }
  const inputs: string[] = []
  const filters: string[] = []
  const parts: string[] = []
  const sources = new Map<string, Awaited<ReturnType<typeof audioSource>>>()
  const video = format === 'mp4'
  for (const [index, { path, start, end }] of clips.entries()) {
    const i = String(index)
    const info = sources.get(path) ?? await audioSource(path)
    sources.set(path, info)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= end || end > info.duration) {
      throw new Error('选段超出原声范围，请调整起止时间。')
    }
    const length = (end - start).toFixed(6)
    inputs.push(...allowed, '-ss', start.toFixed(6), '-t', length, '-i', path)
    filters.push('[' + i + ':a:0]aresample=48000,aformat=channel_layouts=stereo,asetpts=PTS-STARTPTS[a' + i + ']')
    if (video) {
      const picture = info.video
        ? '[' + i + ':V:0]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2'
        : 'color=black:size=1280x720:d=' + length
      filters.push(picture + ',setsar=1,format=yuv420p,fps=25,trim=duration=' + length + ',setpts=PTS-STARTPTS[v' + i + ']')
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
    await link(staged, dest)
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
