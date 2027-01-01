import { lstat, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  allowed, ffmpeg, interrupted, probe, runProcess, tempDir, tool, toolEnv, toolError, type Control,
} from './event-engine.ts'

/** Reference-only technical standard disclaimer shown with every radio QC result. */
export const RADIO_DISCLAIMER = '仅对应参考指标，不声称达到任何广播电台播出认证；机器质检不替代人工耳机试听。'

const REFERENCE_SAMPLE_RATE = 48000
const TARGET_LUFS = -14
const LOUDNESS_TOLERANCE = 1
const TRUE_PEAK_LIMIT = -1
const MIN_BIT_RATE = 180_000
const MIN_WAV_BITS = 24
const MAX_SPECTRUM_BYTES = 4 * 1024 * 1024
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024
const MAX_PREVIEW_DURATION = 20
const MIN_PREVIEW_DURATION = 3
const MAX_CUT_POINTS = 24
const DEFAULT_TIMEOUT_MS = 7_200_000

/** Cancellation and timeout controls for radio engine operations. */
export type RadioControl = {
  active?: (() => boolean) | undefined
  signal?: AbortSignal | undefined
  timeoutMs?: number | undefined
}

/** One authorized source segment in source time. */
export type RadioSegment = { path: string; start: number; end: number }

/** Track-level volume, fade and mute settings applied to one source segment. */
export type RadioTrackInput = RadioSegment & {
  gainDb?: number | undefined
  fadeInSec?: number | undefined
  fadeOutSec?: number | undefined
  muted?: boolean | undefined
  locked?: boolean | undefined
}

/** Original programmatic bed direction identifiers. */
export type RadioStyleDirection = 'A' | 'B' | 'C'

/** Music can be an authorized file segment or an original programmatic bed. */
export type RadioMusicInput = RadioTrackInput | {
  direction: RadioStyleDirection
  gainDb?: number | undefined
  fadeInSec?: number | undefined
  fadeOutSec?: number | undefined
  muted?: boolean | undefined
  locked?: boolean | undefined
}

/** Input for one local radio program mix. */
export type RadioMixSpec = {
  clips: RadioSegment[]
  host?: RadioTrackInput | undefined
  ambience?: RadioTrackInput | undefined
  music?: RadioMusicInput | undefined
  interviewTrack?: {
    gainDb?: number | undefined
    fadeInSec?: number | undefined
    fadeOutSec?: number | undefined
    muted?: boolean | undefined
    locked?: boolean | undefined
  } | undefined
  processing: 'raw' | 'broadcast_ref'
  format: 'wav' | 'mp3'
  styleProfile?: {
    lowRatio: number
    midRatio: number
    highRatio: number
    silenceRatio: number
    lra: number | null
  } | null | undefined
}

/** Input for one original blind-listening preview. */
export type RadioPreviewSpec = {
  direction: RadioStyleDirection
  durationSec: number
  cutPointsSec?: number[] | undefined
  withVoice?: boolean | undefined
  voiceClip?: RadioSegment | undefined
}

/** Measured technical metrics for an audio file. */
export type RadioQcMetrics = {
  codec: string
  format: string
  sampleRate: number
  channels: number
  bitsPerSample: number
  bitRate: number
  duration: number
  integratedLufs: number | null
  truePeakDbtp: number | null
  lra: number | null
  vocalClarityDb: number | null
  silent: boolean
  pumpingDetected: boolean
  pumpingEvents: number
}

/** One pass/fail reference check with localized explanation. */
export type RadioQcCheck = {
  id: string
  label: string
  ok: boolean
  actual: string
  expected: string
  message: string
}

/** Measured QC report produced from an actual output file. */
export type RadioQcResult = {
  metrics: RadioQcMetrics
  checks: RadioQcCheck[]
  spectrumPng: Uint8Array
  passed: boolean
  warnings: string[]
  disclaimer: string
}

/** Options for `measureAudioQc`. */
export type RadioQcOptions = RadioControl & {
  expectFormat?: 'any' | 'wav' | 'mp3' | undefined
}

/** De-identified reference style features extracted from authorized audio. */
export type RadioStyleProfile = {
  lowRatio: number
  midRatio: number
  highRatio: number
  silenceRatio: number
  lra: number | null
  dynamicRange: number | null
  truePeakDbtp: number | null
  duration: number
  suggestedLabel: string
  suggestions: string[]
  bands: {
    low: { db: number; ratio: number }
    mid: { db: number; ratio: number }
    high: { db: number; ratio: number }
  }
  disclaimer: string
}

/** Mixed program bytes with measured QC and honest host recording status. */
export type RadioMixResult = {
  audio: Uint8Array
  qc: RadioQcResult
  hostStatus: 'present' | 'missing_host_recording'
  disclaimer: string
  format: 'wav' | 'mp3'
}

const STYLE_DISCLAIMER = '仅提取频段、空间与动态特征，不保存或复制参考音频波形与旋律。'
const STYLE_DIRECTIONS = new Set(['A', 'B', 'C'])

function controlOf(options: RadioControl) {
  const active = options.active ?? (() => true)
  const signal = options.signal
  const check = () => {
    if (signal?.aborted) throw new Error('已取消当前操作。')
    if (!active()) throw new Error('项目已切换。')
  }
  check()
  const control: Control = { active, ...(signal ? { signal } : {}) }
  return { active, signal, check, control, timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS }
}

function isDirection(value: unknown): value is RadioStyleDirection {
  return typeof value === 'string' && STYLE_DIRECTIONS.has(value)
}

async function runFfmpeg(
  args: string[],
  control: Control,
  timeoutMs: number,
  maxBuffer?: number,
): Promise<{ stdout: Buffer; stderr: Buffer }> {
  const binary = tool('ffmpeg')
  try {
    return await runProcess(binary, [...ffmpeg, ...allowed, ...args], {
      env: toolEnv(), timeoutMs, active: control.active, signal: control.signal,
      ...(maxBuffer === undefined ? {} : { maxBuffer }),
    })
  } catch (error) {
    return toolError(error, () => new Error('媒体处理失败，请检查素材与本地工具。'))
  }
}

async function runSynthesis(
  args: string[],
  control: Control,
  timeoutMs: number,
  maxBuffer?: number,
): Promise<{ stdout: Buffer; stderr: Buffer }> {
  const binary = tool('ffmpeg')
  try {
    return await runProcess(binary, [
      '-nostdin', '-hide_banner', '-nostats', '-xerror', '-n', '-protocol_whitelist', 'file', ...args,
    ], {
      env: toolEnv(), timeoutMs, active: control.active, signal: control.signal,
      ...(maxBuffer === undefined ? {} : { maxBuffer }),
    })
  } catch (error) {
    return toolError(error, () => new Error('配乐合成失败，请检查本机工具与可用空间。'))
  }
}

const qcProbe = z.object({
  streams: z.array(z.object({
    codec_name: z.string().optional(),
    sample_rate: z.union([z.string(), z.number()]).optional(),
    channels: z.number().optional(),
    bits_per_sample: z.number().optional(),
    bit_rate: z.union([z.string(), z.number()]).optional(),
    duration: z.string().optional(),
  })).min(1),
  format: z.object({
    duration: z.string().optional(),
    bit_rate: z.string().optional(),
    format_name: z.string().optional(),
  }).optional(),
})

async function probeAudio(path: string, control: Control, timeoutMs: number) {
  if (!path || !path.startsWith('/')) throw new Error('请选择本机音频文件。')
  let info
  try {
    info = await lstat(path)
  } catch (error) {
    if (interrupted(error)) throw error
    throw new Error('请选择本机音频文件。')
  }
  if (!info.isFile()) throw new Error('请选择本机音频文件。')
  const binary = tool('ffprobe')
  const args = ['-v', 'error', ...allowed, '-select_streams', 'a:0', '-show_entries',
    'stream=codec_name,sample_rate,channels,bits_per_sample,bit_rate,duration:format=duration,bit_rate,format_name',
    '-of', 'json', path]
  let parsed: z.infer<typeof qcProbe>
  try {
    const result = await runProcess(binary, args, {
      env: toolEnv(), timeoutMs, active: control.active, signal: control.signal, maxBuffer: 1024 * 1024,
    })
    parsed = qcProbe.parse(JSON.parse(result.stdout.toString('utf8')))
  } catch (error) {
    return toolError(error, () => new Error('无法读取音频参数，请检查文件是否可播放。'))
  }
  const stream = parsed.streams[0]
  if (!stream) throw new Error('音频文件没有可用音轨。')
  const duration = Number(stream.duration ?? parsed.format?.duration ?? NaN)
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('音频时长无效。')
  return {
    codec: stream.codec_name ?? '',
    format: parsed.format?.format_name ?? '',
    sampleRate: Number(stream.sample_rate ?? 0),
    channels: stream.channels ?? 0,
    bitsPerSample: stream.bits_per_sample ?? 0,
    bitRate: Number(stream.bit_rate ?? parsed.format?.bit_rate ?? 0),
    duration,
  }
}

function parseDb(value: string | undefined): number | null {
  if (value === undefined) return null
  if (/^-?inf(inity)?$/i.test(value.trim())) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

async function measureEbur128(path: string, control: Control, timeoutMs: number) {
  const { stderr } = await runFfmpeg([
    '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', 'ebur128=peak=true', '-f', 'null', '-',
  ], control, timeoutMs)
  const text = stderr.toString('utf8')
  const summary = text.slice(Math.max(text.lastIndexOf('Summary:'), 0))
  const lufs = /Integrated loudness:[\s\S]*?I:\s*(\S+)\s*LUFS/.exec(summary)
  const lra = /Loudness range:[\s\S]*?LRA:\s*(\S+)\s*LU/.exec(summary)
  const peak = /True peak:[\s\S]*?Peak:\s*(\S+)\s*dBFS/.exec(summary)
  if (!lufs && !lra && !peak) throw new Error('响度测量失败，请检查音频文件。')
  return {
    integratedLufs: parseDb(lufs?.[1]),
    lra: parseDb(lra?.[1]),
    truePeakDbtp: parseDb(peak?.[1]),
  }
}

async function measureVolume(path: string, filterPrefix: string, control: Control, timeoutMs: number) {
  const filter = filterPrefix ? filterPrefix + ',volumedetect' : 'volumedetect'
  const { stderr } = await runFfmpeg([
    '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', filter, '-f', 'null', '-',
  ], control, timeoutMs)
  const text = stderr.toString('utf8')
  const mean = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(text)
  const max = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(text)
  return {
    meanDb: mean ? Number(mean[1]) : null,
    maxDb: max ? Number(max[1]) : null,
  }
}

function pumpingFromSamples(samples: Buffer): { pumpingDetected: boolean; pumpingEvents: number } {
  const windowSamples = 1600
  const windows = Math.floor(samples.length / 2 / windowSamples)
  if (windows < 12) return { pumpingDetected: false, pumpingEvents: 0 }
  const levels: number[] = []
  for (let w = 0; w < windows; w++) {
    let sum = 0
    const offset = w * windowSamples * 2
    for (let i = 0; i < windowSamples; i++) {
      const sample = samples.readInt16LE(offset + i * 2) / 32768
      sum += sample * sample
    }
    const rms = Math.sqrt(sum / windowSamples)
    levels.push(rms > 0 ? 20 * Math.log10(rms) : -120)
  }
  const events: number[] = []
  let index = 8
  while (index < levels.length - 3) {
    let peak = -120
    for (let j = index - 8; j < index; j++) {
      const level = levels[j] ?? -120
      if (level > peak) peak = level
    }
    const current = levels[index] ?? -120
    const nextA = levels[index + 1] ?? -120
    const nextB = levels[index + 2] ?? -120
    if (peak > -40 && peak - current >= 12 && peak - nextA >= 10 && peak - nextB >= 8) {
      events.push(index)
      index += 4
      continue
    }
    index += 1
  }
  return { pumpingDetected: events.length >= 2, pumpingEvents: events.length }
}

async function detectPumping(path: string, control: Control, timeoutMs: number) {
  const maxBuffer = 8 * 1024 * 1024
  let samples: Buffer
  try {
    const result = await runFfmpeg([
      '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-ac', '1', '-ar', '16000', '-t', '120', '-f', 's16le', '-',
    ], control, timeoutMs, maxBuffer)
    samples = result.stdout
  } catch (error) {
    const stopped = interrupted(error)
    if (stopped) throw stopped
    return { pumpingDetected: false, pumpingEvents: 0 }
  }
  return pumpingFromSamples(samples)
}

async function captureSpectrum(path: string, control: Control, timeoutMs: number): Promise<Uint8Array> {
  let stdout: Buffer
  try {
    const result = await runFfmpeg([
      '-i', path, '-lavfi', 'showspectrumpic=s=960x360:legend=1',
      '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
    ], control, timeoutMs, MAX_SPECTRUM_BYTES)
    stdout = result.stdout
  } catch (error) {
    const stopped = interrupted(error)
    if (stopped) throw stopped
    if (error instanceof Error && error.message === '工具输出过大。') throw new Error('频谱图超过 4 MiB 上限。')
    throw new Error('频谱图生成失败，请检查音频文件。')
  }
  const magic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (stdout.length < magic.length || magic.some((byte, index) => stdout[index] !== byte)) {
    throw new Error('频谱图生成失败，请检查音频文件。')
  }
  return new Uint8Array(stdout)
}

function formatDb(value: number | null, digits = 1): string {
  return value === null ? '未测得' : value.toFixed(digits)
}

/**
 * Measures the actual audio file with ffprobe, EBU R128 loudness, true peak, band clarity, pumping heuristic and a real spectrum PNG.
 * @param path - Absolute authorized local audio path.
 * @param options - Expected export format and cancellation controls.
 * @returns Measured metrics, checks, warnings, spectrum PNG and reference disclaimer.
 */
export async function measureAudioQc(path: string, options: RadioQcOptions = {}): Promise<RadioQcResult> {
  const { control, check, timeoutMs } = controlOf(options)
  const expectFormat = options.expectFormat ?? 'any'
  const allowedFormats: readonly string[] = ['any', 'wav', 'mp3']
  if (!allowedFormats.includes(expectFormat)) throw new Error('质检目标格式不支持。')
  check()
  const basic = await probe(path, control)
  if (!basic.audio) throw new Error('素材没有音轨，无法质检。')
  const probed = await probeAudio(path, control, timeoutMs)
  check()
  const ebur = await measureEbur128(path, control, timeoutMs)
  check()
  const fullVolume = await measureVolume(path, '', control, timeoutMs)
  check()
  const bandVolume = await measureVolume(path, 'highpass=f=1000,lowpass=f=4000', control, timeoutMs)
  check()
  const pumping = await detectPumping(path, control, timeoutMs)
  check()
  const spectrumPng = await captureSpectrum(path, control, timeoutMs)
  check()

  const silent = probed.duration <= 0.05 ||
    (ebur.integratedLufs === null || ebur.integratedLufs <= -69) &&
    (fullVolume.meanDb === null || fullVolume.meanDb <= -90 || (fullVolume.maxDb ?? 0) <= -80)
  const vocalClarityDb = silent || fullVolume.meanDb === null || bandVolume.meanDb === null
    ? null
    : Math.round((bandVolume.meanDb - fullVolume.meanDb) * 100) / 100
  const metrics: RadioQcMetrics = {
    codec: probed.codec,
    format: probed.format,
    sampleRate: probed.sampleRate,
    channels: probed.channels,
    bitsPerSample: probed.bitsPerSample,
    bitRate: probed.bitRate,
    duration: probed.duration,
    integratedLufs: ebur.integratedLufs,
    truePeakDbtp: ebur.truePeakDbtp,
    lra: ebur.lra,
    vocalClarityDb,
    silent,
    pumpingDetected: pumping.pumpingDetected,
    pumpingEvents: pumping.pumpingEvents,
  }

  const formatName = probed.format.toLowerCase()
  const isWav = probed.codec.startsWith('pcm_') || formatName.split(',').includes('wav')
  const isMp3 = probed.codec === 'mp3' || formatName.split(',').includes('mp3')
  const requireWav = expectFormat === 'wav' || (expectFormat === 'any' && isWav)
  const requireMp3 = expectFormat === 'mp3' || (expectFormat === 'any' && isMp3)
  const checks: RadioQcCheck[] = []
  const warnings: string[] = []

  const audioOk = probed.duration > 0.05 && !silent
  checks.push({
    id: 'audio_present', label: '有效音频', ok: audioOk,
    actual: `${probed.duration.toFixed(2)} s${silent ? '（静音）' : ''}`,
    expected: '时长 > 0.05 s 且非静音',
    message: audioOk ? '音频时长有效且非静音' : '文件为空或静音，无法通过质检',
  })
  if (!audioOk) warnings.push('音频为空或基本静音，无法测得有效响度与清晰度。')

  const rateOk = probed.sampleRate === REFERENCE_SAMPLE_RATE
  checks.push({
    id: 'sample_rate', label: '采样率', ok: rateOk,
    actual: `${String(probed.sampleRate)} Hz`, expected: `${String(REFERENCE_SAMPLE_RATE)} Hz`,
    message: rateOk ? '采样率符合 48000 Hz' : `采样率 ${String(probed.sampleRate)} Hz 不符合 48000 Hz`,
  })
  if (!rateOk) warnings.push(`采样率 ${String(probed.sampleRate)} Hz 不符合 48000 Hz。`)

  if (requireWav) {
    const depthOk = probed.codec === 'pcm_s24le' && probed.bitsPerSample === MIN_WAV_BITS
    checks.push({
      id: 'bit_depth', label: '位深与编码', ok: depthOk,
      actual: `${probed.codec || '未知'} ${String(probed.bitsPerSample)} bit`,
      expected: 'pcm_s24le 24 bit',
      message: depthOk ? 'WAV 为 24-bit pcm_s24le' : `WAV 位深/编码为 ${probed.codec || '未知'} ${String(probed.bitsPerSample)} bit，不符合 24-bit pcm_s24le`,
    })
    if (!depthOk) warnings.push(`WAV 位深 ${String(probed.bitsPerSample)} bit（${probed.codec || '未知'}）不符合 24-bit pcm_s24le。`)
  } else if (requireMp3) {
    const rateOkMp3 = probed.bitRate >= MIN_BIT_RATE && probed.sampleRate === REFERENCE_SAMPLE_RATE
    checks.push({
      id: 'bit_rate', label: '比特率', ok: rateOkMp3,
      actual: `${String(Math.round(probed.bitRate / 1000))} kbps`,
      expected: '≥ 180 kbps 且 48000 Hz',
      message: rateOkMp3 ? 'MP3 比特率符合 192k 参考档' : `MP3 比特率 ${String(Math.round(probed.bitRate / 1000))} kbps 低于 180 kbps 或采样率不符`,
    })
    if (probed.bitRate < MIN_BIT_RATE) warnings.push(`MP3 比特率 ${String(Math.round(probed.bitRate / 1000))} kbps 低于 180 kbps。`)
  }

  const loudnessOk = !silent && ebur.integratedLufs !== null &&
    ebur.integratedLufs >= TARGET_LUFS - LOUDNESS_TOLERANCE && ebur.integratedLufs <= TARGET_LUFS + LOUDNESS_TOLERANCE
  checks.push({
    id: 'loudness', label: '集成响度', ok: loudnessOk,
    actual: `${formatDb(ebur.integratedLufs)} LUFS`,
    expected: `${String(TARGET_LUFS)} ± ${LOUDNESS_TOLERANCE.toFixed(1)} LUFS`,
    message: loudnessOk ? '集成响度符合 -14 LUFS ± 1.0 LU' : `集成响度 ${formatDb(ebur.integratedLufs)} LUFS 超出 -14 ± 1.0 LUFS 参考范围`,
  })
  if (!loudnessOk && !silent) warnings.push(`集成响度 ${formatDb(ebur.integratedLufs)} LUFS 超出 -14 ± 1.0 LUFS 参考范围。`)

  const peakOk = ebur.truePeakDbtp !== null && ebur.truePeakDbtp <= TRUE_PEAK_LIMIT
  let peakMessage: string
  if (peakOk) peakMessage = '真实峰值符合 ≤ -1.0 dBTP'
  else if (ebur.truePeakDbtp === null) peakMessage = '无法测得真实峰值，文件可能为静音'
  else if (ebur.truePeakDbtp > 0) peakMessage = `检出削波：真实峰值 ${formatDb(ebur.truePeakDbtp)} dBTP 超过 0 dBTP 且超过 -1.0 dBTP 上限`
  else peakMessage = `真实峰值 ${formatDb(ebur.truePeakDbtp)} dBTP 超过 -1.0 dBTP 上限`
  checks.push({
    id: 'true_peak', label: '真实峰值', ok: peakOk,
    actual: `${formatDb(ebur.truePeakDbtp)} dBTP`, expected: '≤ -1.0 dBTP', message: peakMessage,
  })
  if (!peakOk) {
    if (ebur.truePeakDbtp !== null && ebur.truePeakDbtp > 0) warnings.push(peakMessage + '。')
    else if (ebur.truePeakDbtp === null) warnings.push('无法测得真实峰值，文件可能为静音或损坏。')
    else warnings.push(`真实峰值 ${formatDb(ebur.truePeakDbtp)} dBTP 超过 -1.0 dBTP 上限。`)
  }

  if (vocalClarityDb === null && !silent) warnings.push('1–4 kHz 清晰度未测得（能量过低）。')
  if (pumping.pumpingDetected) warnings.push(`检测到可能的抽吸（${String(pumping.pumpingEvents)} 处），请人工耳机试听确认。`)

  const passed = checks.every(item => item.ok)
  return { metrics, checks, spectrumPng, passed, warnings, disclaimer: RADIO_DISCLAIMER }
}

/**
 * Extracts de-identified band energy ratios, silence ratio and dynamic range from one authorized reference audio file.
 * @param path - Absolute authorized local reference audio path.
 * @param options - Cancellation controls.
 * @returns Numeric style features and suggestions; never returns original audio samples.
 */
export async function analyzeReferenceStyle(path: string, options: RadioControl = {}): Promise<RadioStyleProfile> {
  const { control, check, timeoutMs } = controlOf(options)
  check()
  const basic = await probe(path, control)
  if (!basic.audio) throw new Error('参考音频没有音轨。')
  const low = await measureVolume(path, 'highpass=f=60,lowpass=f=250', control, timeoutMs)
  check()
  const mid = await measureVolume(path, 'highpass=f=250,lowpass=f=2500', control, timeoutMs)
  check()
  const high = await measureVolume(path, 'highpass=f=2500,lowpass=f=8000', control, timeoutMs)
  check()
  const { stderr } = await runFfmpeg([
    '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', 'silencedetect=noise=-40dB:d=0.4', '-f', 'null', '-',
  ], control, timeoutMs)
  check()
  const ebur = await measureEbur128(path, control, timeoutMs)
  const lra = ebur.lra
  const truePeak = ebur.truePeakDbtp

  const silenceText = stderr.toString('utf8')
  const starts = [...silenceText.matchAll(/silence_start:\s*(\S+)/g)].map(match => Number(match[1]))
  const ends = [...silenceText.matchAll(/silence_end:\s*(\S+)/g)].map(match => Number(match[1]))
  let silenced = 0
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]
    if (start === undefined || !Number.isFinite(start)) continue
    const endRaw = ends[i]
    const end = endRaw !== undefined && Number.isFinite(endRaw) ? endRaw : basic.duration
    silenced += Math.max(0, Math.min(basic.duration, end) - Math.max(0, start))
  }
  const silenceRatio = basic.duration > 0 ? Math.min(1, Math.max(0, silenced / basic.duration)) : 0

  const power = (db: number | null) => db !== null && db > -90 ? 10 ** (db / 10) : 0
  const lowPower = power(low.meanDb)
  const midPower = power(mid.meanDb)
  const highPower = power(high.meanDb)
  const total = lowPower + midPower + highPower
  const round = (value: number) => Math.round(value * 1000) / 1000
  const lowRatio = total > 0 ? round(lowPower / total) : 0
  const midRatio = total > 0 ? round(midPower / total) : 0
  const highRatio = total > 0 ? round(Math.max(0, 1 - lowRatio - midRatio)) : 0
  const silent = total <= 0 || (lra === null && truePeak === null)

  let suggestedLabel: string
  if (silent) suggestedLabel = '静音参考'
  else if (lowRatio >= 0.42 && (lra === null || lra < 12)) suggestedLabel = '温暖铺底'
  else if (midRatio >= 0.46) suggestedLabel = '清晰播讲'
  else if (highRatio >= 0.3 && lowRatio < 0.3) suggestedLabel = '通透轻快'
  else if (lowRatio >= midRatio && lowRatio >= highRatio) suggestedLabel = '温暖铺底'
  else if (highRatio >= midRatio) suggestedLabel = '通透轻快'
  else suggestedLabel = '清晰播讲'
  const suggestions = [
    lowRatio >= 0.4 ? '低频偏多，可参考温暖铺底方向。' : undefined,
    midRatio >= 0.45 ? '中频集中，可参考清晰播讲方向。' : undefined,
    highRatio >= 0.3 ? '高频偏亮，可参考通透轻快方向。' : undefined,
    silenceRatio >= 0.25 ? '静音/空间占比较高，注意保留人声清晰度。' : undefined,
    lra !== null && lra >= 12 ? '动态范围较大，注意响度一致性。' : undefined,
  ].filter((item): item is string => item !== undefined)
  if (!suggestions.length) suggestions.push('三频段与动态较均衡，可按节目气质选择原创铺底方向。')

  return {
    lowRatio, midRatio, highRatio, silenceRatio, lra, dynamicRange: lra, truePeakDbtp: truePeak,
    duration: basic.duration, suggestedLabel, suggestions,
    bands: {
      low: { db: low.meanDb ?? -90, ratio: lowRatio },
      mid: { db: mid.meanDb ?? -90, ratio: midRatio },
      high: { db: high.meanDb ?? -90, ratio: highRatio },
    },
    disclaimer: STYLE_DISCLAIMER,
  }
}

function escapeExpression(expression: string): string {
  return expression.replaceAll(',', '\\,')
}

function bedExpression(direction: RadioStyleDirection, cutPoints: number[]): string {
  const chords: Record<RadioStyleDirection, { root: string; tone: string; lfo: string; chime: number }> = {
    A: {
      root: '0.16*sin(2*PI*110*t)+0.10*sin(2*PI*165*t)+0.07*sin(2*PI*220*t)',
      tone: '0.16*sin(2*PI*110.4*t)+0.10*sin(2*PI*164.6*t)+0.07*sin(2*PI*220.5*t)',
      lfo: '(0.85+0.15*sin(2*PI*0.25*t))',
      chime: 660,
    },
    B: {
      root: '0.10*sin(2*PI*196*t)+0.08*sin(2*PI*246.94*t)+0.06*sin(2*PI*293.66*t)',
      tone: '0.10*sin(2*PI*196.4*t)+0.08*sin(2*PI*247.3*t)+0.06*sin(2*PI*293.2*t)',
      lfo: '(0.78+0.22*sin(2*PI*1.25*t))',
      chime: 880,
    },
    C: {
      root: '0.085*sin(2*PI*329.63*t)+0.07*sin(2*PI*440*t)+0.05*sin(2*PI*659.25*t)',
      tone: '0.085*sin(2*PI*330.1*t)+0.07*sin(2*PI*439.4*t)+0.05*sin(2*PI*658.6*t)',
      lfo: '(0.72+0.28*sin(2*PI*3*t))*(0.85+0.15*sin(2*PI*6*t))',
      chime: 1320,
    },
  }
  const chord = chords[direction]
  const chime = (frequency: number, gain: number) => cutPoints.map(cp =>
    `max(0,1-3*abs(t-${cp.toFixed(3)}))*${gain.toFixed(2)}*sin(2*PI*${String(frequency)}*(t-${cp.toFixed(3)}))`).join('+')
  const leftChime = cutPoints.length ? '+' + chime(chord.chime, 0.18) : ''
  const rightChime = cutPoints.length ? '+' + chime(Math.round(chord.chime * 1.01), 0.15) : ''
  const left = `(${chord.root})*${chord.lfo}${leftChime}`
  const right = `(${chord.tone})*(${chord.lfo.replaceAll('t)', 't+0.4)')})${rightChime}`
  return escapeExpression(left) + '|' + escapeExpression(right)
}

async function renderBedFile(
  direction: RadioStyleDirection,
  durationSec: number,
  cutPoints: number[],
  outputPath: string,
  control: Control,
  timeoutMs: number,
): Promise<void> {
  const expression = bedExpression(direction, cutPoints)
  const fadeOutStart = Math.max(0, durationSec - 0.45).toFixed(3)
  const filter = [
    'afade=t=in:st=0:d=0.35',
    `afade=t=out:st=${fadeOutStart}:d=0.45`,
    'aresample=48000',
    'aformat=channel_layouts=stereo',
    `atrim=duration=${durationSec.toFixed(3)}`,
    'asetpts=PTS-STARTPTS',
  ].join(',')
  await runSynthesis([
    '-f', 'lavfi', '-i', `aevalsrc=${expression}:s=48000:d=${durationSec.toFixed(3)}`,
    '-af', filter, '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', outputPath,
  ], control, timeoutMs)
}

function cleanCutPoints(durationSec: number, cutPoints: number[] | undefined): number[] {
  if (!cutPoints || !cutPoints.length) return []
  const seen = new Set<number>()
  const cleaned: number[] = []
  for (const point of cutPoints) {
    if (!Number.isFinite(point) || point <= 0.2 || point >= durationSec - 0.2) continue
    const rounded = Math.round(point * 1000) / 1000
    if (seen.has(rounded)) continue
    seen.add(rounded)
    cleaned.push(rounded)
    if (cleaned.length >= MAX_CUT_POINTS) break
  }
  return cleaned.sort((a, b) => a - b)
}

/**
 * Synthesizes one original programmatic bed preview for blind direction comparison, optionally ducking under an authorized interview clip.
 * @param spec - Direction, 3 to 20 second duration, cut cue points and optional voice comparison.
 * @param options - Cancellation controls.
 * @returns 48 kHz stereo WAV bytes of the original synthetic preview.
 */
export async function synthesizeStylePreview(spec: RadioPreviewSpec, options: RadioControl = {}): Promise<Uint8Array> {
  const { control, check, timeoutMs } = controlOf(options)
  if (!isDirection(spec.direction)) throw new Error('盲听方案方向无效。')
  if (typeof spec.durationSec !== 'number' || !Number.isFinite(spec.durationSec) ||
    spec.durationSec < MIN_PREVIEW_DURATION || spec.durationSec > MAX_PREVIEW_DURATION) {
    throw new Error('试听时长需在 3 至 20 秒之间。')
  }
  const durationSec = Math.round(spec.durationSec * 1000) / 1000
  const cutPoints = cleanCutPoints(durationSec, spec.cutPointsSec)
  check()
  const voice = spec.withVoice && spec.voiceClip ? spec.voiceClip : undefined
  let voiceInfo: Awaited<ReturnType<typeof probe>> | undefined
  if (voice) {
    if (!voice.path || !Number.isFinite(voice.start) || !Number.isFinite(voice.end) || voice.start < 0 || voice.end <= voice.start) {
      throw new Error('试听人声选段无效。')
    }
    voiceInfo = await probe(voice.path, control)
    if (!voiceInfo.audio) throw new Error('采访片段没有音轨。')
    if (voice.end > voiceInfo.duration + 1e-6) throw new Error('试听人声选段超出原声范围。')
    check()
  }
  const dir = await tempDir('alca-radio-')
  try {
    const bedPath = join(dir, 'bed.wav')
    await renderBedFile(spec.direction, durationSec, cutPoints, bedPath, control, timeoutMs)
    check()
    if (!voice || !voiceInfo) {
      const bytes = await readFile(bedPath)
      return new Uint8Array(bytes)
    }
    const voiceLength = Math.min(voice.end - voice.start, durationSec)
    const previewPath = join(dir, 'preview.wav')
    const filters = [
      `[0:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${durationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=0.45,apad=whole_dur=${durationSec.toFixed(3)}[bed]`,
      `[1:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${voiceLength.toFixed(6)},asetpts=PTS-STARTPTS,apad=whole_dur=${durationSec.toFixed(3)}[voice]`,
      '[voice]asplit=2[vsc][vmix]',
      '[bed][vsc]sidechaincompress=threshold=0.04:ratio=3:attack=25:release=320[ducked]',
      `[ducked][vmix]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,atrim=duration=${durationSec.toFixed(3)},asetpts=PTS-STARTPTS[a]`,
    ].join(';')
    await runFfmpeg([
      '-i', bedPath, ...allowed, '-ss', voice.start.toFixed(6), '-i', voice.path,
      '-filter_complex', filters, '-map', '[a]', '-vn', '-sn', '-dn',
      '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', previewPath,
    ], control, timeoutMs)
    check()
    const bytes = await readFile(previewPath)
    return new Uint8Array(bytes)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

type ValidatedTrack = { path: string; start: number; end: number; gainDb: number; fadeInSec: number; fadeOutSec: number }

function trackNumber(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback
  if (!Number.isFinite(value) || value < min || value > max) throw new Error('轨道增益或淡入淡出参数无效。')
  return value
}

function fadeChain(gainDb: number, fadeInSec: number, fadeOutSec: number, length: number): string {
  const filters: string[] = []
  if (gainDb !== 0) filters.push(`volume=${gainDb.toFixed(2)}dB`)
  const fadeIn = Math.min(fadeInSec, length)
  const fadeOut = Math.min(fadeOutSec, length)
  if (fadeIn > 0) filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`)
  if (fadeOut > 0) filters.push(`afade=t=out:st=${Math.max(0, length - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`)
  return filters.length ? filters.join(',') : 'anull'
}

async function validateTrack(
  input: RadioTrackInput,
  label: string,
  totalDuration: number,
  audioInfo: (path: string) => Promise<Awaited<ReturnType<typeof probe>>>,
): Promise<ValidatedTrack> {
  if (!input.path || !Number.isFinite(input.start) || !Number.isFinite(input.end) ||
    input.start < 0 || input.end <= input.start) {
    throw new Error(label + ' 轨时间范围无效。')
  }
  const info = await audioInfo(input.path)
  if (input.end > info.duration + 1e-6) throw new Error(label + ' 轨选段超出原文件范围。')
  const gainDb = trackNumber(input.gainDb, -60, 24, 0)
  const fadeInSec = trackNumber(input.fadeInSec, 0, 30, 0)
  const fadeOutSec = trackNumber(input.fadeOutSec, 0, 30, 0)
  const length = Math.min(input.end - input.start, totalDuration)
  return {
    path: input.path, start: input.start, end: input.end, gainDb,
    fadeInSec: Math.min(fadeInSec, length), fadeOutSec: Math.min(fadeOutSec, length),
  }
}

const loudnormResultSchema = z.object({
  input_i: z.string(),
  input_tp: z.string(),
  input_lra: z.string(),
  input_thresh: z.string(),
  target_offset: z.string(),
})

type LoudnormMeasure = {
  inputI: string
  inputTp: string
  inputLra: string
  inputThresh: string
  targetOffset: string
}

function parseLoudnormResult(stderr: string): LoudnormMeasure | undefined {
  const start = stderr.lastIndexOf('{')
  const end = stderr.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(stderr.slice(start, end + 1))
  } catch (error) {
    if (error instanceof Error) return undefined
    throw error
  }
  const result = loudnormResultSchema.safeParse(parsed)
  if (!result.success) return undefined
  const { input_i, input_tp, input_lra, input_thresh, target_offset } = result.data
  if (![input_i, input_tp, input_lra, input_thresh, target_offset].every(value => Number.isFinite(Number(value)))) return undefined
  return { inputI: input_i, inputTp: input_tp, inputLra: input_lra, inputThresh: input_thresh, targetOffset: target_offset }
}

async function encodeOutput(
  sourcePath: string,
  outputPath: string,
  format: 'wav' | 'mp3',
  filter: string | undefined,
  control: Control,
  timeoutMs: number,
): Promise<void> {
  const codec = format === 'wav'
    ? ['-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2']
    : ['-c:a', 'libmp3lame', '-b:a', '192k', '-ar', '48000', '-ac', '2']
  await runFfmpeg([
    ...allowed, '-i', sourcePath, '-map', '0:a:0', '-vn', '-sn', '-dn',
    ...(filter ? ['-af', filter] : []), ...codec, outputPath,
  ], control, timeoutMs)
}

/**
 * Mixes interview clips with optional host, ambience and music tracks, processes raw or broadcast-reference audio
 * and measures the real output bytes.
 * @param spec - Track segments, gains, fades, processing mode and export format.
 * @param options - Cancellation controls.
 * @returns Actual output bytes, measured QC report, host status and reference disclaimer.
 */
export async function mixRadioProgram(spec: RadioMixSpec, options: RadioControl = {}): Promise<RadioMixResult> {
  const { control, check, timeoutMs } = controlOf(options)
  if (!Array.isArray(spec.clips) || spec.clips.length === 0 || spec.clips.length > 500) {
    throw new Error('请选取 1 至 500 段采访。')
  }
  const processingModes: readonly string[] = ['raw', 'broadcast_ref']
  if (!processingModes.includes(spec.processing)) throw new Error('处理模式不支持。')
  const outputFormats: readonly string[] = ['wav', 'mp3']
  if (!outputFormats.includes(spec.format)) throw new Error('输出格式不支持。')
  check()
  const probeCache = new Map<string, Awaited<ReturnType<typeof probe>>>()
  const audioInfo = async (path: string) => {
    const cached = probeCache.get(path)
    if (cached) return cached
    const info = await probe(path, control)
    if (!info.audio) throw new Error('素材没有音轨，请选择包含原声的文件。')
    probeCache.set(path, info)
    return info
  }
  const clips: { path: string; start: number; end: number }[] = []
  let total = 0
  for (const clip of spec.clips) {
    if (!clip.path || !Number.isFinite(clip.start) || !Number.isFinite(clip.end) ||
      clip.start < 0 || clip.end <= clip.start) throw new Error('采访选段无效。')
    const info = await audioInfo(clip.path)
    if (clip.end > info.duration + 1e-6) throw new Error('采访选段超出原声范围，请调整起止时间。')
    clips.push({ path: clip.path, start: clip.start, end: clip.end })
    total += clip.end - clip.start
    check()
  }
  if (!(total > 0)) throw new Error('采访选段总时长为零。')
  const hostInput = spec.host && !spec.host.muted ? spec.host : undefined
  const host = hostInput ? await validateTrack(hostInput, '主持', total, audioInfo) : undefined
  const ambienceInput = spec.ambience && !spec.ambience.muted ? spec.ambience : undefined
  const ambience = ambienceInput ? await validateTrack(ambienceInput, '现场环境', total, audioInfo) : undefined
  const musicFileInput = spec.music && !spec.music.muted && !('direction' in spec.music) ? spec.music : undefined
  let musicDirection: { direction: RadioStyleDirection; gainDb: number; fadeInSec: number; fadeOutSec: number } | undefined
  if (spec.music && !spec.music.muted && 'direction' in spec.music) {
    if (!isDirection(spec.music.direction)) throw new Error('程序化铺底方向无效。')
    musicDirection = {
      direction: spec.music.direction,
      gainDb: trackNumber(spec.music.gainDb, -60, 24, 0),
      fadeInSec: trackNumber(spec.music.fadeInSec, 0, 30, 0),
      fadeOutSec: trackNumber(spec.music.fadeOutSec, 0, 30, 0),
    }
  }
  let music = musicFileInput ? await validateTrack(musicFileInput, '音乐', total, audioInfo) : undefined
  const ivGain = trackNumber(spec.interviewTrack?.gainDb, -60, 24, 0)
  const ivFadeIn = trackNumber(spec.interviewTrack?.fadeInSec, 0, 30, 0)
  const ivFadeOut = trackNumber(spec.interviewTrack?.fadeOutSec, 0, 30, 30)
  const ivMuted = spec.interviewTrack?.muted === true
  if (ivMuted && !host && !ambience && !music && !musicDirection) throw new Error('至少保留一条可听轨道。')
  check()

  const dir = await tempDir('alca-radio-')
  try {
    if (musicDirection) {
      const bedPath = join(dir, 'music-bed.wav')
      await renderBedFile(musicDirection.direction, total, [], bedPath, control, timeoutMs)
      check()
      music = {
        path: bedPath, start: 0, end: total,
        gainDb: musicDirection.gainDb,
        fadeInSec: Math.min(musicDirection.fadeInSec, total),
        fadeOutSec: Math.min(musicDirection.fadeOutSec, total),
      }
    }
    const inputs: string[] = []
    const filters: string[] = []
    let inputIndex = 0
    const addTrack = (
      track: { path: string; start: number; end: number; gainDb: number; fadeInSec: number; fadeOutSec: number },
      label: string,
    ) => {
      const length = Math.min(track.end - track.start, total)
      const index = inputIndex++
      inputs.push(...allowed, '-ss', track.start.toFixed(6), '-i', track.path)
      filters.push(`[${String(index)}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${length.toFixed(6)},asetpts=PTS-STARTPTS,${fadeChain(track.gainDb, track.fadeInSec, track.fadeOutSec, length)}[${label}]`)
      return label
    }
    const clipLabels: string[] = []
    if (!ivMuted) {
      for (const [index, clip] of clips.entries()) {
        inputs.push(...allowed, '-ss', clip.start.toFixed(6), '-i', clip.path)
        const inputId = String(inputIndex++)
        const length = clip.end - clip.start
        filters.push(`[${inputId}:a:0]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${length.toFixed(6)},asetpts=PTS-STARTPTS[c${String(index)}]`)
        clipLabels.push(`c${String(index)}`)
      }
    }
    let voiceLabel: string | undefined
    if (clipLabels.length) {
      let rawLabel: string
      if (clipLabels.length === 1) {
        filters.push(`[${clipLabels[0]}]anull[ivRaw]`)
        rawLabel = 'ivRaw'
      } else {
        filters.push(`${clipLabels.map(label => `[${label}]`).join('')}concat=n=${String(clipLabels.length)}:v=0:a=1[ivRaw]`)
        rawLabel = 'ivRaw'
      }
      const ivFilters = fadeChain(ivGain, Math.min(ivFadeIn, total), Math.min(ivFadeOut, total), total)
      if (ivFilters === 'anull') {
        voiceLabel = rawLabel
      } else {
        filters.push(`[${rawLabel}]${ivFilters}[iv]`)
        voiceLabel = 'iv'
      }
    }
    let hostLabel: string | undefined
    if (host) hostLabel = addTrack(host, 'host0')
    if (voiceLabel && hostLabel) {
      filters.push(`[${voiceLabel}][${hostLabel}]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[voiceMix]`)
      voiceLabel = 'voiceMix'
    } else if (hostLabel) {
      voiceLabel = hostLabel
    }
    if (spec.processing === 'broadcast_ref' && voiceLabel) {
      filters.push(`[${voiceLabel}]highpass=f=80,afftdn=nr=8,equalizer=f=2600:t=q:w=1.2:g=2,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180[voice]`)
      voiceLabel = 'voice'
    }
    const bedLabels: string[] = []
    if (ambience) bedLabels.push(addTrack(ambience, 'amb0'))
    if (music) bedLabels.push(addTrack(music, 'mus0'))
    let bedLabel: string | undefined
    if (bedLabels.length === 1) {
      filters.push(`[${bedLabels[0]}]anull[bed]`)
      bedLabel = 'bed'
    } else if (bedLabels.length > 1) {
      filters.push(`${bedLabels.map(label => `[${label}]`).join('')}amix=inputs=${String(bedLabels.length)}:duration=longest:dropout_transition=0:normalize=0[bed]`)
      bedLabel = 'bed'
    }
    if (spec.processing === 'broadcast_ref' && voiceLabel && bedLabel) {
      filters.push(`[${voiceLabel}]apad=whole_dur=${total.toFixed(6)},atrim=duration=${total.toFixed(6)}[voicePad]`)
      filters.push('[voicePad]asplit=2[vsc][vmix]')
      filters.push(`[${bedLabel}]apad=whole_dur=${total.toFixed(6)},atrim=duration=${total.toFixed(6)}[bedPad]`)
      filters.push('[bedPad][vsc]sidechaincompress=threshold=0.04:ratio=3:attack=25:release=320[ducked]')
      filters.push('[ducked][vmix]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[premix]')
    } else {
      const audible = [voiceLabel, bedLabel].filter((label): label is string => label !== undefined)
      if (!audible.length) throw new Error('至少保留一条可听轨道。')
      if (audible.length === 1) {
        filters.push(`[${audible[0]}]anull[premix]`)
      } else {
        filters.push(`${audible.map(label => `[${label}]`).join('')}amix=inputs=${String(audible.length)}:duration=longest:dropout_transition=0:normalize=0[premix]`)
      }
    }
    filters.push(`[premix]apad=whole_dur=${total.toFixed(6)},atrim=duration=${total.toFixed(6)},asetpts=PTS-STARTPTS[out]`)
    const premixPath = join(dir, 'premix.wav')
    await runFfmpeg([
      ...inputs, '-filter_complex', filters.join(';'), '-map', '[out]', '-vn', '-sn', '-dn',
      '-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '2', premixPath,
    ], control, timeoutMs)
    check()

    let chosenPath: string
    let qc: RadioQcResult
    if (spec.processing === 'raw') {
      chosenPath = join(dir, 'out-raw.' + spec.format)
      await encodeOutput(premixPath, chosenPath, spec.format, undefined, control, timeoutMs)
      check()
      qc = await measureAudioQc(chosenPath, { active: control.active, signal: control.signal, expectFormat: spec.format, timeoutMs })
    } else {
      const firstPass = await runFfmpeg([
        ...allowed, '-i', premixPath, '-map', '0:a:0', '-af',
        `loudnorm=I=${String(TARGET_LUFS)}:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-',
      ], control, timeoutMs)
      check()
      const measured = parseLoudnormResult(firstPass.stderr.toString('utf8'))
      const limiter = 'alimiter=limit=-1.2dB:level=disabled,aresample=48000'
      const qcOptions: RadioQcOptions = { active: control.active, signal: control.signal, expectFormat: spec.format, timeoutMs }
      let candidatePath: string | undefined
      let candidateQc: RadioQcResult | undefined
      if (measured) {
        const linearPath = join(dir, 'out-linear.' + spec.format)
        const linearFilter = `loudnorm=I=${String(TARGET_LUFS)}:TP=-1.5:LRA=11:linear=true:` +
          `measured_I=${measured.inputI}:measured_TP=${measured.inputTp}:measured_LRA=${measured.inputLra}:` +
          `measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset},${limiter}`
        await encodeOutput(premixPath, linearPath, spec.format, linearFilter, control, timeoutMs)
        check()
        candidatePath = linearPath
        candidateQc = await measureAudioQc(candidatePath, qcOptions)
        check()
      }
      if (candidatePath !== undefined && candidateQc !== undefined && candidateQc.passed) {
        chosenPath = candidatePath
        qc = candidateQc
      } else {
        const fallbackPath = join(dir, 'out-fallback.' + spec.format)
        await encodeOutput(premixPath, fallbackPath, spec.format,
          `loudnorm=I=${String(TARGET_LUFS)}:TP=-1.5:LRA=11,${limiter}`, control, timeoutMs)
        check()
        const fallbackQc = await measureAudioQc(fallbackPath, qcOptions)
        check()
        if (fallbackQc.passed || candidatePath === undefined || candidateQc === undefined) {
          chosenPath = fallbackPath
          qc = fallbackQc
        } else {
          chosenPath = candidatePath
          qc = candidateQc
        }
      }
    }
    const info = await lstat(chosenPath)
    if (!info.isFile() || info.size === 0 || info.size > MAX_OUTPUT_BYTES) {
      throw new Error('广播节目导出为空或超过 256 MiB，请缩短选段或改用 MP3。')
    }
    const audio = new Uint8Array(await readFile(chosenPath))
    check()
    return {
      audio, qc,
      hostStatus: host ? 'present' : 'missing_host_recording',
      disclaimer: RADIO_DISCLAIMER,
      format: spec.format,
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
