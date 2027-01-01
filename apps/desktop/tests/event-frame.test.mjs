import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { extractFrame } from '../src/event-engine.ts'
import { eventService } from '../src/event-service.ts'

const FFMPEG = '/opt/homebrew/bin/ffmpeg'

function ffmpeg(...args) {
  return execFileSync(FFMPEG, ['-nostdin', '-v', 'error', ...args])
}

function fileOf(path, info) {
  return { path, size: info.size, modified: Math.floor(info.mtimeMs) }
}

function isJpeg(bytes) {
  return bytes instanceof Uint8Array && bytes.length > 4 &&
    bytes[0] === 0xff && bytes[1] === 0xd8 &&
    bytes.at(-2) === 0xff && bytes.at(-1) === 0xd9
}

function jpegSize(bytes) {
  for (let i = 0; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) return undefined
    const marker = bytes[i + 1]
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
    const length = (bytes[i + 2] << 8) | bytes[i + 3]
    if (length < 2 || i + 2 + length > bytes.length) return undefined
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] }
    }
    i += 2 + length
  }
  return undefined
}

function pixel(path, dir) {
  const raw = execFileSync(FFMPEG, ['-nostdin', '-v', 'error', '-i', path,
    '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  return [raw[0], raw[1], raw[2]]
}

test('M42 frame extraction returns distinct JPEGs for three distinct midpoints and leaves the source untouched', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-frame-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const video = join(dir, '三色现场.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=red:size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'color=c=green:size=160x90:rate=10:duration=2',
    '-f', 'lavfi', '-i', 'color=c=blue:size=160x90:rate=10:duration=2',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video)
  const original = await readFile(video)

  const frames = []
  for (const [index, time] of [1, 3, 5].entries()) {
    const bytes = await extractFrame(video, time)
    assert.ok(isJpeg(bytes), 'frame ' + String(index) + ' must be one JPEG')
    const target = join(dir, 'frame-' + String(index) + '.jpg')
    await writeFile(target, bytes)
    const [r, g, b] = pixel(target, dir)
    frames.push({ bytes, color: { r, g, b } })
  }
  assert.notDeepEqual(frames[0].bytes, frames[1].bytes)
  assert.notDeepEqual(frames[1].bytes, frames[2].bytes)
  assert.notDeepEqual(frames[0].bytes, frames[2].bytes)
  assert.ok(frames[0].color.r > frames[0].color.g && frames[0].color.r > frames[0].color.b, JSON.stringify(frames[0].color))
  assert.ok(frames[1].color.g > frames[1].color.r && frames[1].color.g > frames[1].color.b, JSON.stringify(frames[1].color))
  assert.ok(frames[2].color.b > frames[2].color.r && frames[2].color.b > frames[2].color.g, JSON.stringify(frames[2].color))
  assert.deepEqual(await readFile(video), original)
})

test('M42 frame extraction fits a 1280 max edge and keeps small frames unscaled', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-frame-scale-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const large = join(dir, '大画面.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=red:size=1920x1080:rate=5:duration=0.4',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', large)
  const big = await extractFrame(large, 0.2)
  assert.ok(isJpeg(big))
  assert.deepEqual(jpegSize(big), { width: 1280, height: 720 })

  const small = join(dir, '小画面.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:size=320x240:rate=10:duration=1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', small)
  const tiny = await extractFrame(small, 0.5)
  assert.ok(isJpeg(tiny))
  assert.deepEqual(jpegSize(tiny), { width: 320, height: 240 })
})

test('M42 frame service validates time and source before decoding and returns restored path bytes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-frame-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const video = join(dir, '现场.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=c=green:size=160x90:rate=10:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video)
  const audio = join(dir, '纯音频.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio)
  const original = await readFile(video)
  const file = fileOf(video, await stat(video))

  for (const time of [Number.NaN, Number.POSITIVE_INFINITY, -1, 2.5]) {
    await assert.rejects(extractFrame(video, time), /时间|范围/)
  }
  await assert.rejects(extractFrame('relative.mp4', 1), /时间|素材|重新|文件/)
  const audioInfo = fileOf(audio, await stat(audio))
  await assert.rejects(extractFrame(audio, 1), /画面|取帧/)
  await assert.rejects(eventService({ op: 'frame', file: audioInfo, time: 1 }, () => true), /画面|取帧/)
  await assert.rejects(eventService({ op: 'frame', file, time: 1 }, () => false), /项目/)
  await assert.rejects(eventService({ op: 'frame', file: { ...file, size: 0 }, time: 1 }, () => true), /变化/)
  await assert.rejects(eventService({ op: 'frame', file, time: '1' }, () => true), /时间/)
  await assert.rejects(eventService({ op: 'frame', file, time: -0.2 }, () => true), /时间/)
  await assert.rejects(eventService({ op: 'frame', file }, () => true), /时间/)
  await symlink(video, join(dir, 'alias.mp4'))
  await assert.rejects(eventService({ op: 'frame', file: { ...file, path: join(dir, 'alias.mp4') }, time: 1 }, () => true), /变化/)

  const bytes = await eventService({ op: 'frame', file, time: 1 }, () => true)
  assert.ok(isJpeg(bytes))
  assert.deepEqual(await readFile(video), original)
})
