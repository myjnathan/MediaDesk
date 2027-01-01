import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  RADIO_DISCLAIMER, analyzeReferenceStyle, measureAudioQc, mixRadioProgram, synthesizeStylePreview,
} from '../src/radio-engine.ts'
import { eventService } from '../src/event-service.ts'

const FFMPEG = '/opt/homebrew/bin/ffmpeg'
const FFPROBE = '/opt/homebrew/bin/ffprobe'
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function ff(...args) {
  execFileSync(FFMPEG, ['-nostdin', '-hide_banner', '-v', 'error', ...args])
}

function probeOf(path) {
  const raw = execFileSync(FFPROBE, ['-v', 'error', '-select_streams', 'a:0', '-show_entries',
    'stream=codec_name,sample_rate,channels,bits_per_sample:format=duration', '-of', 'json', path], { encoding: 'utf8' })
  const parsed = JSON.parse(raw)
  return { stream: parsed.streams[0], format: parsed.format }
}

function makeSignal(path, dur = 6) {
  ff('-f', 'lavfi', '-i',
    `aevalsrc=0.22*sin(2*PI*180*t)+0.18*sin(2*PI*1250*t)+0.12*sin(2*PI*3100*t)*(0.55+0.45*sin(2*PI*0.6*t))|0.2*sin(2*PI*185*t)+0.16*sin(2*PI*1300*t)+0.1*sin(2*PI*2900*t)*(0.55+0.45*sin(2*PI*0.6*t)):s=48000:d=${dur}`,
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', path)
}

function loudnormFile(input, output, { target = -14, tp = -1.5, lra = 11, ar = 48000, codec = ['-c:a', 'pcm_s24le'] } = {}) {
  const first = spawnSync(FFMPEG, ['-nostdin', '-hide_banner', '-nostats', '-i', input,
    '-af', `loudnorm=I=${target}:TP=${tp}:LRA=${lra}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' })
  assert.equal(first.status, 0, first.stderr)
  const start = first.stderr.lastIndexOf('{')
  const end = first.stderr.lastIndexOf('}')
  const measured = JSON.parse(first.stderr.slice(start, end + 1))
  ff('-i', input, '-af',
    `loudnorm=I=${target}:TP=${tp}:LRA=${lra}:linear=true:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}`,
    '-ar', String(ar), '-ac', '2', ...codec, output)
}

function fileOf(info, path) {
  return { path, size: info.size, modified: Math.floor(info.mtimeMs) }
}

function tempEnv(t) {
  const previous = process.env.ALCA_EVENT_TMPDIR
  t.after(() => {
    if (previous === undefined) delete process.env.ALCA_EVENT_TMPDIR
    else process.env.ALCA_EVENT_TMPDIR = previous
  })
  return (value) => {
    if (value === undefined) delete process.env.ALCA_EVENT_TMPDIR
    else process.env.ALCA_EVENT_TMPDIR = value
  }
}

function running(marker) {
  try {
    return execFileSync('/usr/bin/pgrep', ['-f', marker], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

test('M43 measures real 48kHz 24-bit WAV and 192k MP3 with EBU R128, clarity and spectrum PNG', { timeout: 90_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-qc-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const raw = join(dir, 'raw.wav')
  makeSignal(raw, 6)
  const good = join(dir, 'good.wav')
  loudnormFile(raw, good, { tp: -1.5 })
  const qc = await measureAudioQc(good, { expectFormat: 'wav' })
  assert.equal(qc.passed, true, JSON.stringify({ checks: qc.checks, warnings: qc.warnings }))
  assert.equal(qc.disclaimer, RADIO_DISCLAIMER)
  assert.equal(qc.metrics.codec, 'pcm_s24le')
  assert.equal(qc.metrics.sampleRate, 48000)
  assert.equal(qc.metrics.bitsPerSample, 24)
  assert.equal(qc.metrics.channels, 2)
  assert.ok(qc.metrics.duration > 5.5 && qc.metrics.duration < 6.5, String(qc.metrics.duration))
  assert.ok(qc.metrics.integratedLufs >= -15 && qc.metrics.integratedLufs <= -13, String(qc.metrics.integratedLufs))
  assert.ok(qc.metrics.truePeakDbtp <= -1, String(qc.metrics.truePeakDbtp))
  assert.equal(typeof qc.metrics.vocalClarityDb, 'number')
  assert.equal(qc.metrics.silent, false)
  assert.equal(typeof qc.metrics.pumpingDetected, 'boolean')
  assert.equal(typeof qc.metrics.pumpingEvents, 'number')
  assert.ok(qc.spectrumPng instanceof Uint8Array)
  assert.deepEqual([...qc.spectrumPng.slice(0, 8)], PNG_MAGIC)
  assert.ok(qc.spectrumPng.length > 500 && qc.spectrumPng.length <= 4 * 1024 * 1024)
  assert.ok(qc.checks.every(check => typeof check.ok === 'boolean' && typeof check.message === 'string'))

  const mp3 = join(dir, 'good.mp3')
  loudnormFile(raw, mp3, { tp: -2, codec: ['-c:a', 'libmp3lame', '-b:a', '192k'] })
  const mp3Qc = await measureAudioQc(mp3, { expectFormat: 'mp3' })
  assert.equal(mp3Qc.passed, true, JSON.stringify({ checks: mp3Qc.checks, warnings: mp3Qc.warnings }))
  assert.equal(mp3Qc.metrics.codec, 'mp3')
  assert.equal(mp3Qc.metrics.sampleRate, 48000)
  assert.ok(mp3Qc.metrics.bitRate >= 180_000, String(mp3Qc.metrics.bitRate))
  assert.ok(mp3Qc.metrics.integratedLufs >= -15 && mp3Qc.metrics.integratedLufs <= -13, String(mp3Qc.metrics.integratedLufs))
  assert.ok(mp3Qc.metrics.truePeakDbtp <= -1, String(mp3Qc.metrics.truePeakDbtp))
  assert.deepEqual([...mp3Qc.spectrumPng.slice(0, 8)], PNG_MAGIC)
})

test('M43 rejects clipped, wrong sample rate, wrong bit depth and silent audio', { timeout: 90_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-qc-bad-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const clipped = join(dir, 'clipped.wav')
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.9*sin(2*PI*440*t)|0.9*sin(2*PI*440*t):s=48000:d=3',
    '-af', 'volume=8dB', '-c:a', 'pcm_f32le', clipped)
  const clipQc = await measureAudioQc(clipped, { expectFormat: 'any' })
  assert.equal(clipQc.passed, false)
  assert.ok(clipQc.metrics.truePeakDbtp > 0, String(clipQc.metrics.truePeakDbtp))
  assert.ok(clipQc.warnings.some(warning => /削波|峰值/.test(warning)), JSON.stringify(clipQc.warnings))
  assert.ok(clipQc.checks.some(check => /peak/i.test(check.id) && check.ok === false))

  const badRate = join(dir, 'rate-22050.wav')
  ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=22050:duration=4',
    '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '22050', '-c:a', 'pcm_s24le', badRate)
  const rateQc = await measureAudioQc(badRate, { expectFormat: 'wav' })
  assert.equal(rateQc.passed, false)
  assert.equal(rateQc.metrics.sampleRate, 22050)
  assert.ok(rateQc.warnings.some(warning => /采样率/.test(warning) && warning.includes('22050')), JSON.stringify(rateQc.warnings))
  assert.ok(rateQc.checks.some(check => check.id === 'sample_rate' && check.ok === false))

  const sixteen = join(dir, '16bit.wav')
  ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
    '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000', '-c:a', 'pcm_s16le', sixteen)
  const bitQc = await measureAudioQc(sixteen, { expectFormat: 'wav' })
  assert.equal(bitQc.passed, false)
  assert.equal(bitQc.metrics.bitsPerSample, 16)
  assert.ok(bitQc.checks.some(check => check.id === 'bit_depth' && check.ok === false))
  assert.ok(bitQc.warnings.some(warning => /24|位深/.test(warning)))

  const silent = join(dir, 'silent.wav')
  ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=2', '-c:a', 'pcm_s24le', silent)
  const silentQc = await measureAudioQc(silent, { expectFormat: 'wav' })
  assert.equal(silentQc.passed, false)
  assert.equal(silentQc.metrics.silent, true)
  assert.ok(silentQc.warnings.some(warning => /静音/.test(warning)))
})

test('M43 reference style extraction returns band ratios and space without copying audio', { timeout: 90_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-style-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const low = join(dir, 'low.wav')
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.32*sin(2*PI*120*t)+0.05*sin(2*PI*1100*t):s=48000:d=4',
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', low)
  const style = await analyzeReferenceStyle(low)
  assert.ok(style.lowRatio > style.midRatio && style.lowRatio > style.highRatio,
    JSON.stringify({ low: style.lowRatio, mid: style.midRatio, high: style.highRatio }))
  assert.ok(Math.abs(style.lowRatio + style.midRatio + style.highRatio - 1) < 0.05)
  assert.ok(style.silenceRatio >= 0 && style.silenceRatio <= 1)
  assert.equal(typeof style.lra, 'number')
  assert.ok(Math.abs(style.duration - 4) < 0.2)
  assert.equal(typeof style.suggestedLabel, 'string')
  assert.ok(/暖|暖|铺底|播讲|清晰|通透|轻快/.test(style.suggestedLabel), style.suggestedLabel)
  assert.ok(style.disclaimer.includes('不保存') || style.disclaimer.includes('不复制'))
  const serialized = JSON.stringify(style)
  for (const forbidden of ['audio', 'bytes', 'spectrumPng', 'samples', 'waveform']) {
    assert.equal(forbidden in style, false, forbidden)
  }
  assert.ok(serialized.length < 4000, String(serialized.length))
})

test('M43 synthesizes three original blind previews that differ and mix optional voice', { timeout: 90_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const voice = join(dir, 'voice.wav')
  makeSignal(voice, 5)
  const hashes = new Set()
  const bytesByDirection = new Map()
  for (const direction of ['A', 'B', 'C']) {
    const audio = await synthesizeStylePreview({ direction, durationSec: 4, cutPointsSec: [1.2, 2.8] })
    assert.ok(audio instanceof Uint8Array && audio.length > 10_000)
    const hash = createHash('sha256').update(audio).digest('hex')
    assert.equal(hashes.has(hash), false, direction)
    hashes.add(hash)
    bytesByDirection.set(direction, audio)
    const file = join(dir, 'preview-' + direction + '.wav')
    await writeFile(file, audio)
    const info = probeOf(file)
    assert.equal(info.stream.sample_rate, '48000')
    assert.equal(info.stream.channels, 2)
    assert.ok(Number(info.format.duration) > 3.8 && Number(info.format.duration) < 4.2, info.format.duration)
  }
  const withVoice = await synthesizeStylePreview({
    direction: 'A', durationSec: 4, cutPointsSec: [1.2, 2.8], withVoice: true,
    voiceClip: { path: voice, start: 0.2, end: 4 },
  })
  const plain = bytesByDirection.get('A')
  assert.notEqual(createHash('sha256').update(withVoice).digest('hex'),
    createHash('sha256').update(plain).digest('hex'))
  const voiceFile = join(dir, 'with-voice.wav')
  await writeFile(voiceFile, withVoice)
  const info = probeOf(voiceFile)
  assert.equal(info.stream.sample_rate, '48000')
  assert.ok(Number(info.format.duration) > 3.8 && Number(info.format.duration) < 4.2)
  await assert.rejects(synthesizeStylePreview({ direction: 'D', durationSec: 4 }))
  await assert.rejects(synthesizeStylePreview({ direction: 'A', durationSec: 2 }))
  await assert.rejects(synthesizeStylePreview({ direction: 'A', durationSec: 25 }))
})

test('M43 mixes four tracks honestly, returns measured QC and labels missing host', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-mix-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const voice = join(dir, 'voice.wav')
  const voice2 = join(dir, 'voice2.wav')
  const host = join(dir, 'host.wav')
  const ambience = join(dir, 'ambience.wav')
  const music = join(dir, 'music.wav')
  makeSignal(voice, 4)
  makeSignal(voice2, 3)
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.2*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*1.2*t)):s=48000:d=3',
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', host)
  ff('-f', 'lavfi', '-i', 'anoisesrc=color=brown:amplitude=0.15:sample_rate=48000:duration=5',
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', ambience)
  ff('-f', 'lavfi', '-i', 'aevalsrc=0.12*sin(2*PI*330*t)+0.1*sin(2*PI*495*t):s=48000:d=5',
    '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', music)

  const missing = await mixRadioProgram({
    clips: [{ path: voice, start: 0, end: 2 }, { path: voice2, start: 0.5, end: 2 }],
    music: { direction: 'B' },
    processing: 'broadcast_ref',
    format: 'wav',
  })
  assert.equal(missing.hostStatus, 'missing_host_recording')
  assert.equal(missing.disclaimer, RADIO_DISCLAIMER)
  assert.ok(missing.audio instanceof Uint8Array && missing.audio.length > 10_000)
  assert.equal(missing.qc.passed, true, JSON.stringify({ checks: missing.qc.checks, warnings: missing.qc.warnings }))
  assert.equal(missing.qc.metrics.codec, 'pcm_s24le')
  assert.equal(missing.qc.metrics.sampleRate, 48000)
  assert.equal(missing.qc.metrics.bitsPerSample, 24)
  assert.ok(missing.qc.metrics.integratedLufs >= -15 && missing.qc.metrics.integratedLufs <= -13, String(missing.qc.metrics.integratedLufs))
  assert.ok(missing.qc.metrics.truePeakDbtp <= -1, String(missing.qc.metrics.truePeakDbtp))
  assert.ok(Math.abs(missing.qc.metrics.duration - 3.5) < 0.1, String(missing.qc.metrics.duration))
  assert.deepEqual([...missing.qc.spectrumPng.slice(0, 8)], PNG_MAGIC)
  const missingFile = join(dir, 'missing.wav')
  await writeFile(missingFile, missing.audio)
  assert.equal(probeOf(missingFile).stream.codec_name, 'pcm_s24le')
  assert.ok(Math.abs(Number(probeOf(missingFile).format.duration) - 3.5) < 0.1)

  const fullSpec = {
    clips: [{ path: voice, start: 0.2, end: 2.2 }],
    host: { path: host, start: 0, end: 2, gainDb: 0, fadeInSec: 0.1, fadeOutSec: 0.2 },
    ambience: { path: ambience, start: 0, end: 2, gainDb: -18, fadeInSec: 0.3, fadeOutSec: 0.4 },
    music: { path: music, start: 0, end: 2, gainDb: -12, fadeInSec: 0.4, fadeOutSec: 0.5 },
    interviewTrack: { gainDb: 0, fadeInSec: 0.1, fadeOutSec: 0.2 },
    processing: 'broadcast_ref',
    format: 'wav',
  }
  const full = await mixRadioProgram(fullSpec)
  assert.equal(full.hostStatus, 'present')
  assert.equal(full.qc.passed, true, JSON.stringify({ checks: full.qc.checks, warnings: full.qc.warnings }))
  assert.ok(Math.abs(full.qc.metrics.duration - 2) < 0.1, String(full.qc.metrics.duration))
  assert.ok(full.qc.metrics.integratedLufs >= -15 && full.qc.metrics.integratedLufs <= -13, String(full.qc.metrics.integratedLufs))
  assert.ok(full.qc.metrics.truePeakDbtp <= -1, String(full.qc.metrics.truePeakDbtp))

  const mp3 = await mixRadioProgram({ ...fullSpec, format: 'mp3' })
  assert.equal(mp3.hostStatus, 'present')
  assert.equal(mp3.qc.passed, true, JSON.stringify({ checks: mp3.qc.checks, warnings: mp3.qc.warnings }))
  assert.equal(mp3.qc.metrics.codec, 'mp3')
  assert.equal(mp3.qc.metrics.sampleRate, 48000)
  assert.ok(mp3.qc.metrics.bitRate >= 180_000, String(mp3.qc.metrics.bitRate))
  assert.ok(mp3.qc.metrics.integratedLufs >= -15 && mp3.qc.metrics.integratedLufs <= -13, String(mp3.qc.metrics.integratedLufs))
  assert.ok(mp3.qc.metrics.truePeakDbtp <= -1, String(mp3.qc.metrics.truePeakDbtp))
  assert.ok(Math.abs(mp3.qc.metrics.duration - 2) < 0.15, String(mp3.qc.metrics.duration))
  const mp3File = join(dir, 'full.mp3')
  await writeFile(mp3File, mp3.audio)
  assert.equal(probeOf(mp3File).stream.codec_name, 'mp3')

  const raw = await mixRadioProgram({ ...fullSpec, clips: [{ path: voice, start: 0, end: 2 }], processing: 'raw', format: 'wav' })
  assert.equal(raw.hostStatus, 'present')
  assert.notDeepEqual(raw.audio, full.audio)
  assert.equal(raw.qc.metrics.codec, 'pcm_s24le')

  const mutedHost = await mixRadioProgram({ ...fullSpec, host: { ...fullSpec.host, muted: true } })
  assert.equal(mutedHost.hostStatus, 'missing_host_recording')

  await assert.rejects(mixRadioProgram({ clips: [], processing: 'raw', format: 'wav' }))
  await assert.rejects(mixRadioProgram({ clips: [{ path: voice, start: 0, end: 2 }], processing: 'x', format: 'wav' }))
  await assert.rejects(mixRadioProgram({ clips: [{ path: voice, start: 0, end: 99 }], processing: 'raw', format: 'wav' }))
})

test('M43 mix and preview cancel ffmpeg and clean ALCA_EVENT_TMPDIR', { timeout: 90_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'radio-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const work = await mkdtemp(join(tmpdir(), 'radio-work-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  tempEnv(t)(root)
  const long = join(work, 'slow-long.wav')
  ff('-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000:duration=120', '-ac', '1', '-c:a', 'pcm_s16le', long)
  const voice = join(work, 'slow-voice.wav')
  makeSignal(voice, 4)

  let live = true
  const pending = mixRadioProgram({
    clips: [{ path: long, start: 0, end: 120 }],
    music: { direction: 'A' },
    processing: 'broadcast_ref',
    format: 'wav',
  }, { active: () => live })
  setTimeout(() => { live = false }, 40)
  const started = Date.now()
  await assert.rejects(pending, /项目/)
  assert.ok(Date.now() - started < 5000)
  assert.equal(running(long), '')
  assert.deepEqual(await readdir(root), [])

  let previewLive = true
  const previewing = synthesizeStylePreview({ direction: 'C', durationSec: 12, withVoice: true, voiceClip: { path: voice, start: 0, end: 4 } },
    { active: () => previewLive })
  setTimeout(() => { previewLive = false }, 10)
  await assert.rejects(previewing, /项目/)
  await delay(50)
  assert.equal(running(voice), '')
  assert.deepEqual(await readdir(root), [])

  const stop = new AbortController()
  const aborted = mixRadioProgram({
    clips: [{ path: long, start: 0, end: 120 }],
    processing: 'raw', format: 'mp3',
  }, { signal: stop.signal })
  setTimeout(() => { stop.abort() }, 30)
  await assert.rejects(aborted, /已取消当前操作/)
  assert.equal(running(long), '')
  assert.deepEqual(await readdir(root), [])
})

test('M43 eventService validates radio ops, file metadata and returns measured results', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'radio-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const raw = join(dir, 'raw.wav')
  makeSignal(raw, 4)
  const good = join(dir, 'good.wav')
  loudnormFile(raw, good, { tp: -1.5 })
  const info = await stat(good)
  const file = fileOf(info, good)
  const qc = await eventService({ op: 'radio-qc', file, expectFormat: 'wav' }, () => true)
  assert.equal(qc.passed, true)
  await assert.rejects(eventService({ op: 'radio-qc', file: { ...file, size: 0 } }, () => true), /变化/)
  await assert.rejects(eventService({ op: 'radio-qc', file, expectFormat: 'ogg' }, () => true))
  await assert.rejects(eventService({ op: 'radio-qc', file }, () => false), /项目/)
  const style = await eventService({ op: 'radio-style', file }, () => true)
  assert.equal(typeof style.lowRatio, 'number')
  const preview = await eventService({
    op: 'radio-preview', direction: 'B', durationSec: 4, cutPointsSec: [2], withVoice: true,
    voiceClip: { file, start: 0, end: 2 },
  }, () => true)
  assert.ok(preview instanceof Uint8Array && preview.length > 10_000)
  await assert.rejects(eventService({ op: 'radio-preview', direction: 'B', durationSec: 4, voiceClip: { file: { ...file, size: 9 }, start: 0, end: 2 } }, () => true), /变化/)
  await assert.rejects(eventService({ op: 'radio-preview', direction: 'Z', durationSec: 4 }, () => true))
  const mixed = await eventService({
    op: 'radio-mix',
    clips: [{ file, start: 0, end: 2 }],
    music: { direction: 'A', gainDb: -16 },
    interviewTrack: { gainDb: 0, fadeInSec: 0.1, fadeOutSec: 0.2 },
    processing: 'broadcast_ref', format: 'wav',
  }, () => true)
  assert.equal(mixed.hostStatus, 'missing_host_recording')
  assert.equal(mixed.qc.passed, true, JSON.stringify({ warnings: mixed.qc.warnings, checks: mixed.qc.checks }))
  assert.ok(mixed.audio instanceof Uint8Array && mixed.audio.length > 10_000)
  await assert.rejects(eventService({ op: 'radio-mix', clips: [{ file, start: 0, end: 2 }], processing: 'raw', format: 'flac' }, () => true))
  await assert.rejects(eventService({ op: 'radio-mix', clips: [{ file: { ...file, size: 1 }, start: 0, end: 2 }], processing: 'raw', format: 'wav' }, () => true), /变化/)
})
