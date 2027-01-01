import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import {
  classifyVisual, detectScenes, eventTempRoot, inspectSource, renderEvent, transcribe,
} from '../src/event-engine.ts'
import { cancelEventRequest, eventService, openEventRequest } from '../src/event-service.ts'

const FFMPEG = '/opt/homebrew/bin/ffmpeg'
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

let fixtureDir
let slowVideo
let slowAudio

before(async () => {
  fixtureDir = await mkdtemp(join(tmpdir(), 'event-cancel-fixture-'))
  slowVideo = join(fixtureDir, '长片.mp4')
  execFileSync(FFMPEG, ['-nostdin', '-v', 'error',
    '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25:duration=90',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', slowVideo])
  slowAudio = join(fixtureDir, '长音频.wav')
  execFileSync(FFMPEG, ['-nostdin', '-v', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=8000:duration=600',
    '-ac', '1', '-c:a', 'pcm_s16le', slowAudio])
})

after(async () => {
  await rm(fixtureDir, { recursive: true, force: true })
})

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

function fileOf(info, path) {
  return { path, size: info.size, modified: Math.floor(info.mtimeMs) }
}

function running(marker) {
  try {
    return execFileSync('/usr/bin/pgrep', ['-f', marker], { encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

test('M42 eventTempRoot validates ALCA_EVENT_TMPDIR and rejects invalid roots', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-event-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const configure = tempEnv(t)
  configure(undefined)
  assert.equal(await eventTempRoot(), tmpdir())
  configure('')
  assert.equal(await eventTempRoot(), tmpdir())
  configure(root)
  assert.equal(await eventTempRoot(), root)
  configure('relative/media')
  await assert.rejects(eventTempRoot(), /绝对路径/)
  configure(join(root, 'missing'))
  await assert.rejects(eventTempRoot(), /不存在|无法访问/)
  const file = join(root, 'file.txt')
  await writeFile(file, 'x')
  configure(file)
  await assert.rejects(eventTempRoot(), /目录/)
  const locked = join(root, 'locked')
  await mkdir(locked)
  await chmod(locked, 0o500)
  try {
    configure(locked)
    await assert.rejects(eventTempRoot(), /不可写/)
  } finally {
    await chmod(locked, 0o700)
  }
})

test('M42 transcribe and classifyVisual use ALCA_EVENT_TMPDIR and remove temp directories', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-event-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  tempEnv(t)(root)
  const work = await mkdtemp(join(tmpdir(), 'alca-event-work-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const audio = join(work, 'speech.wav')
  execFileSync(FFMPEG, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio])
  const model = join(work, 'model')
  await mkdir(join(model, 'AudioEncoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'AudioEncoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'TextDecoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'TextDecoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'MelSpectrogram.mlmodelc'), { recursive: true })
  const previousModel = process.env.ALCA_WHISPERKIT_MODEL
  process.env.ALCA_WHISPERKIT_MODEL = model
  t.after(() => {
    if (previousModel === undefined) delete process.env.ALCA_WHISPERKIT_MODEL
    else process.env.ALCA_WHISPERKIT_MODEL = previousModel
  })
  let audioPath = ''
  const text = await transcribe(audio, {
    cli: '/fake/whisperkit-cli',
    exec: async (_binary, args) => {
      audioPath = args[args.indexOf('--audio-path') + 1]
      const reportDir = args[args.indexOf('--report-path') + 1]
      await writeFile(join(reportDir, 'source.srt'), '1\n00:00:00,000 --> 00:00:01,000\n<|zh|>湖面\n')
      return { stdout: '', stderr: '' }
    },
  })
  assert.equal(text, '1\n00:00:00,000 --> 00:00:01,000\n湖面')
  assert.ok(audioPath.startsWith(root), audioPath)
  assert.deepEqual(await readdir(root), [])

  const video = join(work, '现场.mp4')
  execFileSync(FFMPEG, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
    'smptebars=size=160x90:rate=15:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video])
  const marker = join(work, 'helper-cwd.txt')
  const helper = join(work, 'MuseRead')
  await writeFile(helper, '#!/bin/sh\npwd > \'' + marker + '\'\n' +
    'printf \'%s\' \'{"images":[{"labels":[{"id":"guitar","confidence":0.9}]}]}\'')
  await chmod(helper, 0o755)
  const shots = await classifyVisual(video, { helper })
  assert.equal(shots.length, 1)
  const cwd = (await readFile(marker, 'utf8')).trim()
  assert.ok(cwd.startsWith(await realpath(root)), cwd)
  assert.deepEqual(await readdir(root), [])
})

test('M42 transcribe cancellation kills the sandboxed cli process tree and cleans temp files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-event-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  tempEnv(t)(root)
  const work = await mkdtemp(join(tmpdir(), 'alca-event-work-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const audio = join(work, 'speech.wav')
  execFileSync(FFMPEG, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', audio])
  const model = join(work, 'model')
  await mkdir(join(model, 'AudioEncoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'AudioEncoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'TextDecoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'TextDecoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'MelSpectrogram.mlmodelc'), { recursive: true })
  const previousModel = process.env.ALCA_WHISPERKIT_MODEL
  process.env.ALCA_WHISPERKIT_MODEL = model
  t.after(() => {
    if (previousModel === undefined) delete process.env.ALCA_WHISPERKIT_MODEL
    else process.env.ALCA_WHISPERKIT_MODEL = previousModel
  })
  const pidFile = join(work, 'pids.txt')
  const cli = join(work, 'slow-whisperkit')
  await writeFile(cli, '#!/bin/sh\nsleep 3 &\nprintf \'%s %s\\n\' "$$" "$!" > \'' + pidFile + '\'\nwait\n')
  await chmod(cli, 0o755)
  let live = true
  const pending = transcribe(audio, { cli, active: () => live })
  let pids
  for (let i = 0; i < 150; i++) {
    try {
      pids = (await readFile(pidFile, 'utf8')).trim().split(/\s+/).map(Number)
      if (pids.length === 2 && pids.every(Number.isFinite)) break
    } catch {
      await delay(20)
    }
  }
  assert.ok(pids && pids.length === 2, 'cli pid file ' + String(pids))
  const started = Date.now()
  live = false
  await assert.rejects(pending, /项目/)
  assert.ok(Date.now() - started < 3000)
  const dead = (pid) => {
    try {
      process.kill(pid, 0)
      return false
    } catch {
      return true
    }
  }
  for (let i = 0; i < 100; i++) {
    if (pids.every(dead)) break
    await delay(20)
  }
  assert.ok(pids.every(dead), 'leftover cli processes ' + pids.filter(pid => !dead(pid)).join(','))
  assert.deepEqual(await readdir(root), [])
})

test('M42 inspectSource and detectScenes stop on inactive or aborted operations', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'alca-event-control-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await assert.rejects(inspectSource(slowAudio, { active: () => false }), /项目/)
  const aborted = new AbortController()
  aborted.abort()
  await assert.rejects(inspectSource(slowAudio, { signal: aborted.signal }), /已取消当前操作/)
  let live = true
  const inspecting = inspectSource(slowAudio, { active: () => live })
  setTimeout(() => { live = false }, 30)
  const inspectStarted = Date.now()
  await assert.rejects(inspecting, /项目/)
  assert.ok(Date.now() - inspectStarted < 3000)
  assert.equal(running(slowAudio), '')

  let sceneLive = true
  const scanning = detectScenes(slowVideo, 60_000, { active: () => sceneLive })
  setTimeout(() => { sceneLive = false }, 30)
  const scanStarted = Date.now()
  await assert.rejects(scanning, /项目/)
  assert.ok(Date.now() - scanStarted < 3000)
  assert.equal(running(slowVideo), '')
  const stop = new AbortController()
  const abortedScan = detectScenes(slowVideo, 60_000, { signal: stop.signal })
  setTimeout(() => { stop.abort() }, 30)
  await assert.rejects(abortedScan, /已取消当前操作/)
  assert.equal(running(slowVideo), '')
})

test('M42 renderEvent and eventService cancel ffmpeg, remove temp dirs and allow immediate retry', async t => {
  const root = await mkdtemp(join(tmpdir(), 'alca-event-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const work = await mkdtemp(join(tmpdir(), 'alca-event-render-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const stop = new AbortController()
  const output = join(work, 'cancel.mp4')
  const pending = renderEvent([{ path: slowVideo, start: 0, end: 90 }], 'mp4', output, { signal: stop.signal })
  setTimeout(() => { stop.abort() }, 40)
  const started = Date.now()
  await assert.rejects(pending, /已取消当前操作/)
  assert.ok(Date.now() - started < 5000)
  assert.equal(existsSync(output), false)
  assert.deepEqual((await readdir(work)).filter(name => name.startsWith('.alca-event-')), [])
  assert.equal(running(work), '')

  tempEnv(t)(root)
  let live = true
  const file = fileOf(await stat(slowVideo), slowVideo)
  const activeRender = eventService({ op: 'render', format: 'mp4', clips: [{ file, start: 0, end: 90 }] }, () => live)
  setTimeout(() => { live = false }, 40)
  const activeStarted = Date.now()
  await assert.rejects(activeRender, /项目/)
  assert.ok(Date.now() - activeStarted < 5000)
  assert.deepEqual(await readdir(root), [])
  assert.equal(running(root), '')
  const bytes = await eventService({ op: 'render', format: 'wav', clips: [{ file, start: 0, end: 1 }] }, () => true)
  assert.ok(bytes instanceof Uint8Array && bytes.byteLength > 0)
})

test('M42 cancel requests are isolated by owner and project and release signals', async t => {
  tempEnv(t)(undefined)
  const dir = await mkdtemp(join(tmpdir(), 'alca-event-scope-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const ownerA = {}
  const ownerB = {}
  const projectA = join(dir, 'project-a')
  const projectB = join(dir, 'project-b')
  const handle = openEventRequest(ownerA, projectA, 'request-1')
  assert.equal(cancelEventRequest(ownerB, projectA, 'request-1'), false)
  assert.equal(cancelEventRequest(ownerA, projectB, 'request-1'), false)
  assert.equal(cancelEventRequest(ownerA, projectA, 'other-request'), false)
  assert.equal(handle.signal.aborted, false)
  handle.dispose()
  assert.equal(cancelEventRequest(ownerA, projectA, 'request-1'), false)

  const file = fileOf(await stat(slowVideo), slowVideo)
  const runningHandle = openEventRequest(ownerA, projectA, 'request-2')
  const pending = eventService({ op: 'render', format: 'mp4', clips: [{ file, start: 0, end: 90 }] }, () => true, {
    signal: runningHandle.signal,
  })
  await delay(40)
  assert.equal(cancelEventRequest(ownerB, projectA, 'request-2'), false)
  assert.equal(cancelEventRequest(ownerA, projectB, 'request-2'), false)
  assert.equal(cancelEventRequest(ownerA, projectA, 'request-2'), true)
  await assert.rejects(pending, /已取消当前操作/)
  runningHandle.dispose()
  assert.equal(cancelEventRequest(ownerA, projectA, 'request-2'), false)
  const bytes = await eventService({ op: 'render', format: 'wav', clips: [{ file, start: 0, end: 0.5 }] }, () => true)
  assert.ok(bytes instanceof Uint8Array && bytes.byteLength > 0)
})
