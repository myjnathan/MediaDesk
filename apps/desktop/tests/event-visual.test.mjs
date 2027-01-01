import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { classifyVisual } from '../src/event-engine.ts'
import { eventService } from '../src/event-service.ts'

function ffmpeg(...args) {
  return execFileSync('/opt/homebrew/bin/ffmpeg', ['-nostdin', '-v', 'error', ...args])
}

async function helper(dir, body) {
  const path = join(dir, 'MuseRead')
  await writeFile(path, '#!/bin/sh\n' + body)
  await chmod(path, 0o755)
  return path
}

function fileOf(path, info) {
  return { path, size: info.size, modified: Math.floor(info.mtimeMs) }
}

test('M42 visual classification samples scene midpoints, skips black, cuts and keeps silent video', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-visual-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const video = join(dir, '无声现场.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=160x90:rate=15:duration=2',
    '-f', 'lavfi', '-i', 'color=black:size=160x90:rate=15:duration=2',
    '-f', 'lavfi', '-i', 'smptebars=size=160x90:rate=15:duration=2',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video)
  const tool = await helper(dir, 'if [ "$1" != "classify" ]; then exit 2; fi\n' +
    'printf \'%s\' \'{"images":[{"labels":[{"id":"owl","confidence":0.92},{"id":"bird","confidence":0.91}]},{"labels":[{"id":"flower","confidence":0.88}]}]}\'')
  const before = (await readdir(tmpdir())).filter(name => name.startsWith('alca-visual-')).length
  const shots = await classifyVisual(video, { helper: tool })
  assert.equal(shots.length, 2)
  assert.ok(Math.abs(shots[0].start - 0) < 0.2)
  assert.ok(Math.abs(shots[0].end - 2) < 0.2)
  assert.ok(Math.abs(shots[1].start - 4) < 0.2)
  assert.ok(Math.abs(shots[1].end - 6) < 0.2)
  assert.equal(shots[0].labels[0].id, 'owl')
  assert.ok(shots[0].quality > 0 && shots[0].quality <= 1)
  assert.equal(shots[1].labels[0].id, 'flower')
  assert.equal((await readdir(tmpdir())).filter(name => name.startsWith('alca-visual-')).length, before)
  await assert.rejects(classifyVisual(video, { helper: join(dir, 'missing') }), /组件不可用/)
  const audio = join(dir, '纯音频.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio)
  await assert.rejects(classifyVisual(audio, { helper: tool }), /画面|视频/)
})

test('M42 visual classification skips flat frames without running the recognizer and drops low confidence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-visual-flat-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const flat = join(dir, 'flat.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'color=blue:size=160x90:rate=15:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', flat)
  const marker = join(dir, 'called')
  const tool = await helper(dir, `touch '${marker}'\nprintf '%s' '{"images":[]}'`)
  assert.deepEqual(await classifyVisual(flat, { helper: tool }), [])
  await assert.rejects(stat(marker))
  const video = join(dir, 'pattern.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=160x90:rate=15:duration=1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video)
  const low = await helper(dir, 'printf \'%s\' \'{"images":[{"labels":[{"id":"owl","confidence":0.64}]}]}\'')
  assert.deepEqual(await classifyVisual(video, { helper: low }), [])
  const broken = await helper(dir, 'printf \'%s\' \'{"images":[{"labels":[{"id":"owl","confidence":2}]}]}\'')
  await assert.rejects(classifyVisual(video, { helper: broken }), /画面识别/)
  await assert.rejects(classifyVisual(video, { helper: await helper(dir, 'exit 7') }), /画面识别/)
})

test('M42 visual service enforces source identity, scope state and retryable failure cleanup', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-visual-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const video = join(dir, '现场.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=160x90:rate=15:duration=1',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video)
  const original = await readFile(video)
  const tool = await helper(dir, 'printf \'%s\' \'{"images":[{"labels":[{"id":"guitar","confidence":0.9}]}]}\'')
  const file = fileOf(video, await stat(video))
  const request = { op: 'visual', file }
  const active = () => true
  await assert.rejects(eventService(request, () => false, { helper: tool }), /项目/)
  await assert.rejects(eventService({ ...request, file: { ...file, size: 0 } }, active, { helper: tool }), /变化/)
  await symlink(video, join(dir, 'alias.mp4'))
  await assert.rejects(eventService({ ...request, file: { ...file, path: join(dir, 'alias.mp4') } }, active, { helper: tool }), /变化/)
  const unknown = join(dir, 'rename.txt')
  await writeFile(unknown, 'not video')
  const unknownStat = await stat(unknown)
  await assert.rejects(eventService({ op: 'visual', file: fileOf(unknown, unknownStat) }, active, { helper: tool }))
  const shots = await eventService(request, active, { helper: tool })
  assert.equal(shots.length, 1)
  assert.equal(shots[0].labels[0].id, 'guitar')
  assert.deepEqual(await readFile(video), original)
  await assert.rejects(eventService(request, active), /组件不可用/)
})

test('M42 picture render uses real silent b-roll with original interview audio and rejects overruns', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-picture-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const voice = join(dir, '采访.wav')
  const picture = join(dir, '无声配画.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', voice)
  ffmpeg('-f', 'lavfi', '-i', 'smptebars=size=160x90:rate=15:duration=5',
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', picture)
  const voiceFile = fileOf(voice, await stat(voice))
  const pictureFile = fileOf(picture, await stat(picture))
  const originalVoice = await readFile(voice)
  const originalPicture = await readFile(picture)
  const clips = [{
    file: voiceFile, start: 0, end: 2,
    picture: { file: pictureFile, start: 1, duration: 2 },
  }]
  const bytes = await eventService({ op: 'render', format: 'mp4', clips }, () => true)
  const output = join(dir, '配画.mp4')
  await writeFile(output, bytes)
  const duration = execFileSync('/opt/homebrew/bin/ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', output])
  assert.ok(Math.abs(Number(duration) - 2) < 0.1)
  const info = execFileSync('/opt/homebrew/bin/ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', output]).toString()
  assert.match(info, /video/)
  assert.match(info, /audio/)
  const samples = ffmpeg('-i', output, '-ac', '1', '-ar', '8000', '-f', 's16le', '-')
  let rises = 0
  for (let i = 1; i < 12000; i++) {
    if (samples.readInt16LE((i - 1) * 2) <= 0 && samples.readInt16LE(i * 2) > 0) rises++
  }
  assert.ok(Math.abs(rises / 1.5 - 440) < 12, String(rises))
  const gray = ffmpeg('-i', output, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-')
  let sum = 0
  for (const value of gray) sum += value
  assert.ok(sum / gray.length > 20, 'picture track should not be black')

  await assert.rejects(eventService({ op: 'render', format: 'mp4', clips: [{
    file: voiceFile, start: 0, end: 2,
    picture: { file: pictureFile, start: 4, duration: 2 },
  }] }, () => true), /配画|超出|范围/)
  await assert.rejects(eventService({ op: 'render', format: 'mp4', clips: [{
    file: voiceFile, start: 0, end: 2,
    picture: { file: pictureFile, start: 1, duration: 1 },
  }] }, () => true), /配画|选段|无效/)
  await assert.rejects(eventService({ op: 'render', format: 'mp4', clips: [{
    file: voiceFile, start: 0, end: 2,
    picture: { file: { ...pictureFile, size: 1 }, start: 1, duration: 2 },
  }] }, () => true), /变化/)
  await assert.rejects(eventService({ op: 'render', format: 'mp4', clips: [{
    file: voiceFile, start: 0, end: 2,
    picture: { file: voiceFile, start: 0, duration: 2 },
  }] }, () => true), /画面/)
  await assert.rejects(eventService({ op: 'render', format: 'mp4', clips: [{
    file: voiceFile, start: 0, end: 1,
    picture: { file: pictureFile, start: 1, duration: 1 },
  }, {
    file: voiceFile, start: 0, end: 1,
    picture: { file: pictureFile, start: 1, duration: 1 },
  }] }, () => true), /重复/)

  const unmatched = await eventService({ op: 'render', format: 'mp4', clips: [{ file: voiceFile, start: 0, end: 2 }] }, () => true)
  const blackOutput = join(dir, '原画.mp4')
  await writeFile(blackOutput, unmatched)
  const dark = ffmpeg('-i', blackOutput, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-')
  let darkSum = 0
  for (const value of dark) darkSum += value
  assert.ok(darkSum / dark.length < 10)
  assert.deepEqual(await readFile(voice), originalVoice)
  assert.deepEqual(await readFile(picture), originalPicture)
})
