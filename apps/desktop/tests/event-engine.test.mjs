import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { detectScenes, inspectSource, renderEvent, transcribe } from '../src/event-engine.ts'

function ffmpeg(...args) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args])
}

test('absolute files only, long silence and reordered audio/video survive decoding', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const first = join(dir, '原声 1.wav')
  const second = join(dir, '采访.mp4')
  const empty = join(dir, '无音轨.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', first)
  ffmpeg('-f', 'lavfi', '-i', 'color=red:size=160x90:duration=34', '-f', 'lavfi', '-i',
    'sine=frequency=880:duration=3,adelay=31000', '-c:v', 'libx264', second)
  ffmpeg('-i', second, '-an', '-t', '1', '-c:v', 'copy', empty)
  const info = await inspectSource(second)
  assert.equal(info.video, true)
  assert.equal(info.audio, true)
  assert.ok(Math.abs(info.duration - 34) < 0.1)
  assert.ok(info.silences.some(s => s.start === 0 && Math.abs(s.end - 31) < 0.1))
  assert.equal((await inspectSource(empty)).audio, false)
  await assert.rejects(inspectSource('https://example.invalid/movie.mp4'))
  const bad = join(dir, 'bad.wav')
  await writeFile(bad, 'ffconcat version 1.0\nfile 原声.wav\n')
  await assert.rejects(inspectSource(bad))
  const clips = [{ path: second, start: 31.4, end: 32.4 }, { path: first, start: 0, end: 1 }]
  const original = await readFile(first)
  await assert.rejects(renderEvent(clips, 'wav', first))
  assert.deepEqual(await readFile(first), original)
  for (const clip of [{ path: empty, start: 0, end: 1 }, ...[Infinity, NaN, -1, 0, 34.2].map(end => ({ path: second, start: 0, end }))]) {
    await assert.rejects(renderEvent([clip], 'wav', join(dir, 'invalid.wav')))
  }
  const model = process.env.ALCA_WHISPERKIT_MODEL
  try {
    process.env.ALCA_WHISPERKIT_MODEL = join(dir, 'missing')
    await assert.rejects(transcribe(second), /模型/)
  } finally {
    if (model === undefined) delete process.env.ALCA_WHISPERKIT_MODEL
    else process.env.ALCA_WHISPERKIT_MODEL = model
  }
  assert.equal((await readdir(dir)).length, 4)
  for (const format of ['wav', 'mp3', 'mp4']) {
    const output = join(dir, 'out.' + format)
    await renderEvent(clips, format, output)
    const result = await inspectSource(output)
    assert.equal(result.video, format === 'mp4')
    assert.ok(Math.abs(result.duration - 2) < 0.1)
    const samples = ffmpeg('-i', output, '-ac', '1', '-ar', '8000', '-f', 's16le', '-')
    for (const [offset, hz] of [[1600, 880], [9600, 440]]) {
      let rises = 0
      for (let i = offset; i < offset + 4000; i++) {
        if (samples.readInt16LE(i * 2) <= 0 && samples.readInt16LE(i * 2 + 2) > 0) rises++
      }
      assert.ok(Math.abs(rises * 2 - hz) < 10, format + ' ' + rises)
    }
    if (result.video) ffmpeg('-xerror', '-i', output, '-f', 'null', '-')
  }
})

test('M42 detects real cut points, still frames, audio-only and bad input', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-scenes-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cuts = join(dir, '转场.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=black:size=160x90:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'color=white:size=160x90:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'color=black:size=160x90:rate=25:duration=2',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', cuts)
  const times = await detectScenes(cuts)
  assert.equal(times.length, 2, JSON.stringify(times))
  assert.ok(Math.abs(times[0] - 2) < 0.25, JSON.stringify(times))
  assert.ok(Math.abs(times[1] - 4) < 0.25, JSON.stringify(times))
  const still = join(dir, '静止.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=blue:size=160x90:rate=25:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', still)
  assert.deepEqual(await detectScenes(still), [])
  const audio = join(dir, '纯音频.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio)
  await assert.rejects(detectScenes(audio), /画面|视频/)
  await assert.rejects(detectScenes('https://example.invalid/movie.mp4'))
  await assert.rejects(detectScenes('relative.mp4'))
  const bad = join(dir, '坏输入.mp4')
  await writeFile(bad, 'not a video')
  await assert.rejects(detectScenes(bad))
})
