import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { MULTI_PLATFORMS, renderParameterizedVariants } from '../src/multi-platform-engine.ts'
import { eventService } from '../src/event-service.ts'

const FFMPEG = '/opt/homebrew/bin/ffmpeg'
const FFPROBE = '/opt/homebrew/bin/ffprobe'

function ff(...args) {
  execFileSync(FFMPEG, ['-nostdin', '-hide_banner', '-v', 'error', '-y', ...args])
}

function makeVideo(path, { size = '640x360', duration = 4, audio = true } = {}) {
  const args = ['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${duration}`]
  if (audio) args.push('-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration}`)
  args.push('-map', '0:v')
  if (audio) args.push('-map', '1:a', '-c:a', 'aac', '-ar', '48000', '-ac', '2')
  args.push('-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path)
  ff(...args)
}

function makeAudio(path, duration = 3) {
  ff('-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=48000:duration=${duration}`, '-ac', '2', path)
}

function probeOf(path) {
  const raw = execFileSync(FFPROBE, ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,width,height,duration:stream_disposition=attached_pic', '-of', 'json', path],
  { encoding: 'utf8' })
  const parsed = JSON.parse(raw)
  const video = parsed.streams.find(stream => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  const audio = parsed.streams.find(stream => stream.codec_type === 'audio')
  return {
    video: video ? { width: video.width, height: video.height, duration: Number(video.duration) } : undefined,
    audio: audio ? { duration: Number(audio.duration) } : undefined,
    formatDuration: Number(parsed.format?.duration),
  }
}

function rawFrame(path, time) {
  return execFileSync(FFMPEG, ['-nostdin', '-hide_banner', '-v', 'error', '-ss', String(time), '-i', path,
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 16 * 1024 * 1024 })
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

async function fileOf(path) {
  const info = await stat(path)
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

function baseRow(overrides = {}) {
  return {
    rowId: 'row-a',
    platform: '小红书',
    accountId: 'acc-red',
    aspect: '16:9',
    variables: { title: '湖畔现场：一句原话', badge: '活动现场', hook: '听听他们怎么说', cta: '关注看完整记录' },
    ...overrides,
  }
}

function baseSpec(path, overrides = {}) {
  return {
    masterHash: 'a'.repeat(64),
    sourceClip: { path, start: 0.5, end: 2.5 },
    rows: [baseRow()],
    ...overrides,
  }
}

test('M45 renders parameterized 16:9 and 9:16 variants with M42 audio integrity, CJK drawtext overlays, sha256 and sanitized manifest', { timeout: 240_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'multi-render-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'source.mp4')
  makeVideo(source, { size: '640x360', duration: 4 })
  const originalHash = sha256(await readFile(source))

  assert.deepEqual([...MULTI_PLATFORMS], ['小红书', '抖音', '公众号', '视频号', '哔哩哔哩', 'X 英文', '广播'])
  const spec = baseSpec(source, {
    rows: [
      baseRow(),
      baseRow({
        rowId: 'row-b', platform: '抖音', accountId: 'acc-dy', aspect: '9:16',
        variables: { title: '竖屏开场：同一事实', badge: '精选片段', hook: '先看这句原话', cta: '点开看完整版' },
      }),
      baseRow({
        rowId: 'row-c', platform: 'X 英文', accountId: 'acc-x', aspect: '16:9',
        variables: { title: 'Live notes', badge: 'EVENT', hook: 'One fact, seven platforms.', cta: 'Read the thread' },
      }),
    ],
  })
  const result = await renderParameterizedVariants(spec)
  assert.equal(result.variants.length, 3)
  assert.ok(result.elapsedMs >= 0)
  const manifest = JSON.parse(result.manifestJson)
  assert.equal(manifest.format, 'alca-variants-manifest.json')
  assert.equal(manifest.version, 1)
  assert.equal(manifest.masterHash, 'a'.repeat(64))
  assert.equal(manifest.sourceClip.duration, 2)
  assert.equal(manifest.rows.length, 3)
  assert.ok(!result.manifestJson.includes('/Users/'))
  assert.ok(!result.manifestJson.includes('/tmp/'))
  assert.ok(!result.manifestJson.includes('source.mp4'))

  const first = result.variants[0]
  assert.equal(first.rowId, 'row-a')
  assert.equal(first.platform, '小红书')
  assert.equal(first.accountId, 'acc-red')
  assert.equal(first.aspect, '16:9')
  assert.ok(first.video instanceof Uint8Array && first.video.length > 10_000)
  assert.deepEqual([...first.video.subarray(0, 4)], [0, 0, 0, 32])
  assert.equal(Buffer.from(first.video.subarray(4, 8)).toString('hex'), '66747970')
  assert.equal(first.sha256, sha256(first.video))
  assert.match(first.sha256, /^[0-9a-f]{64}$/)
  assert.equal(first.probe.width, 1280)
  assert.equal(first.probe.height, 720)
  assert.equal(first.probe.hasAudio, true)
  assert.ok(Math.abs(first.probe.videoDuration - 2) <= 0.15, String(first.probe.videoDuration))
  assert.ok(first.probe.audioDuration !== null && Math.abs(first.probe.audioDuration - 2) <= 0.15, String(first.probe.audioDuration))
  assert.equal(first.compositionVariables.masterHash, 'a'.repeat(64))
  assert.equal(first.compositionVariables.burnOverlay, true)
  assert.deepEqual(first.compositionVariables.variables, {
    title: '湖畔现场：一句原话', badge: '活动现场', hook: '听听他们怎么说', cta: '关注看完整记录',
  })
  assert.ok(!JSON.stringify(first.compositionVariables).includes('/'))

  const firstOut = join(dir, 'first.mp4')
  await writeFile(firstOut, first.video)
  const probed = probeOf(firstOut)
  assert.equal(probed.video.width, 1280)
  assert.equal(probed.video.height, 720)
  assert.ok(Math.abs(probed.video.duration - 2) <= 0.15, String(probed.video.duration))
  assert.ok(Math.abs(probed.audio.duration - 2) <= 0.15, String(probed.audio.duration))

  const portrait = result.variants[1]
  assert.equal(portrait.platform, '抖音')
  assert.equal(portrait.aspect, '9:16')
  assert.equal(portrait.probe.width, 720)
  assert.equal(portrait.probe.height, 1280)
  assert.equal(portrait.probe.hasAudio, true)
  assert.ok(Math.abs(portrait.probe.videoDuration - 2) <= 0.15)
  assert.ok(portrait.probe.audioDuration !== null && Math.abs(portrait.probe.audioDuration - 2) <= 0.15)
  assert.equal(portrait.sha256, sha256(portrait.video))
  assert.notEqual(portrait.sha256, first.sha256)
  const portraitOut = join(dir, 'portrait.mp4')
  await writeFile(portraitOut, portrait.video)
  const portraitProbe = probeOf(portraitOut)
  assert.equal(portraitProbe.video.width, 720)
  assert.equal(portraitProbe.video.height, 1280)
  assert.ok(Math.abs(portraitProbe.audio.duration - 2) <= 0.15)

  const xRow = result.variants[2]
  assert.equal(xRow.platform, 'X 英文')
  assert.equal(xRow.probe.width, 1280)
  assert.equal(xRow.probe.height, 720)
  assert.equal(xRow.sha256, sha256(xRow.video))
  assert.equal(manifest.rows[2].sha256, xRow.sha256)

  const plain = await renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ burnOverlay: false })],
  }))
  assert.equal(plain.variants[0].probe.width, 1280)
  assert.equal(plain.variants[0].probe.height, 720)
  assert.equal(plain.variants[0].compositionVariables.burnOverlay, false)
  const plainOut = join(dir, 'plain.mp4')
  await writeFile(plainOut, plain.variants[0].video)
  const burnedFrame = rawFrame(firstOut, 0.5)
  const plainFrame = rawFrame(plainOut, 0.5)
  assert.equal(burnedFrame.length, plainFrame.length)
  assert.equal(burnedFrame.equals(plainFrame), false, 'burned CJK overlays change frame pixels')

  const silent = join(dir, 'silent.mp4')
  makeVideo(silent, { size: '640x360', duration: 2, audio: false })
  const noAudio = await renderParameterizedVariants({
    masterHash: 'b'.repeat(64),
    sourceClip: { path: silent, start: 0, end: 1 },
    rows: [baseRow({ rowId: 'silent-row' })],
  })
  assert.equal(noAudio.variants[0].probe.hasAudio, false)
  assert.equal(noAudio.variants[0].probe.audioDuration, null)
  assert.ok(Math.abs(noAudio.variants[0].probe.videoDuration - 1) <= 0.15)

  const wav = join(dir, 'voice.wav')
  makeAudio(wav, 3)
  const audioOnly = await renderParameterizedVariants({
    masterHash: 'c'.repeat(64),
    sourceClip: { path: wav, start: 0.25, end: 1.75 },
    rows: [baseRow({ rowId: 'audio-row', aspect: '9:16' })],
  })
  assert.equal(audioOnly.variants[0].probe.width, 720)
  assert.equal(audioOnly.variants[0].probe.height, 1280)
  assert.equal(audioOnly.variants[0].probe.hasAudio, true)
  assert.ok(Math.abs(audioOnly.variants[0].probe.videoDuration - 1.5) <= 0.15)
  assert.ok(audioOnly.variants[0].probe.audioDuration !== null && Math.abs(audioOnly.variants[0].probe.audioDuration - 1.5) <= 0.15)

  assert.equal(sha256(await readFile(source)), originalHash, 'original untouched')
})

test('M45 rejects duplicate keys, invalid aspect, empty title, X over 280 code points and invalid source ranges', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'multi-reject-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'source.mp4')
  makeVideo(source, { size: '640x360', duration: 4 })

  await assert.rejects(renderParameterizedVariants(baseSpec('relative.mp4')), /参数|素材/)
  await assert.rejects(renderParameterizedVariants(baseSpec(join(dir, 'missing.mp4'))), /参数|素材|时长|轨道|本机/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow(), baseRow({ accountId: 'other' })],
  })), /重复的 rowId/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ platform: '抖音' }), baseRow({ platform: '抖音' })],
  })), /重复/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ aspect: '4:3' })],
  })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ variables: { title: '   ', badge: 'b', hook: 'h', cta: 'c' } })],
  })), /标题/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({
      platform: 'X 英文',
      variables: { title: 'a'.repeat(200), badge: 'b', hook: 'h'.repeat(100), cta: 'c' },
    })],
  })), /280/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ platform: 'X 英文', variables: { title: '中'.repeat(281), badge: '', hook: '', cta: '' } })],
  })), /280/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [baseRow({ platform: '微博' })],
  })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, { rows: [] })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: Array.from({ length: 9 }, (_, index) => baseRow({ rowId: 'r' + String(index) })),
  })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, { masterHash: '' })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    masterHash: 'a'.repeat(129),
  })), /参数/)
  await assert.rejects(renderParameterizedVariants({
    masterHash: 'a'.repeat(64),
    sourceClip: { path: source, start: 2, end: 2 },
    rows: [baseRow()],
  }), /参数/)
  await assert.rejects(renderParameterizedVariants({
    masterHash: 'a'.repeat(64),
    sourceClip: { path: source, start: 0, end: 99 },
    rows: [baseRow()],
  }), /范围/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, { extra: true })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source, {
    rows: [{ ...baseRow(), extra: 1 }],
  })), /参数/)
  await assert.rejects(renderParameterizedVariants(baseSpec(source), { active: () => false }), /项目/)
  const stop = new AbortController()
  stop.abort()
  await assert.rejects(renderParameterizedVariants(baseSpec(source), { signal: stop.signal }), /已取消当前操作/)
})

test('M45 eventService wires multi-render-batch, validates file metadata and rejects inactive projects', { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'multi-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, 'clip.mp4')
  makeVideo(source, { size: '640x360', duration: 3 })
  const file = await fileOf(source)
  const request = {
    op: 'multi-render-batch',
    masterHash: 'd'.repeat(64),
    sourceClip: { file, start: 0, end: 1 },
    rows: [
      baseRow({ rowId: 'svc-a' }),
      baseRow({ rowId: 'svc-b', platform: '视频号', accountId: 'acc-ch', aspect: '9:16' }),
    ],
  }
  const result = await eventService(request, () => true)
  assert.equal(result.variants.length, 2)
  assert.equal(result.variants[0].probe.width, 1280)
  assert.equal(result.variants[0].probe.height, 720)
  assert.equal(result.variants[1].probe.width, 720)
  assert.equal(result.variants[1].probe.height, 1280)
  assert.equal(result.variants[0].probe.hasAudio, true)
  assert.ok(Math.abs(result.variants[0].probe.audioDuration - 1) <= 0.15)
  assert.ok(result.variants[0].video instanceof Uint8Array && result.variants[0].video.length > 1000)
  assert.equal(result.variants[0].sha256, sha256(result.variants[0].video))
  assert.ok(!result.manifestJson.includes('/Users/'))

  await assert.rejects(eventService(request, () => false), /项目/)
  await assert.rejects(eventService({
    ...request, sourceClip: { ...request.sourceClip, file: { ...file, size: file.size + 1 } },
  }, () => true), /变化/)
  await assert.rejects(eventService({
    ...request, rows: [{ ...baseRow(), aspect: '4:3' }],
  }, () => true), /参数/)
  await assert.rejects(eventService({
    ...request, rows: [],
  }, () => true), /参数/)
  await assert.rejects(eventService({
    ...request, sourceClip: { ...request.sourceClip, start: 1, end: 1 },
  }, () => true), /范围/)
  await assert.rejects(eventService({
    ...request, rows: [baseRow({ platform: 'X 英文', variables: { title: 'a'.repeat(200), badge: '', hook: 'b'.repeat(100), cta: '' } })],
  }, () => true), /280/)
  await assert.rejects(eventService({ op: 'multi-render-batch' }, () => true), /参数/)
})

test('M45 cancels batch rendering, kills FFmpeg and cleans ALCA_EVENT_TMPDIR', { timeout: 120_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'multi-root-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const work = await mkdtemp(join(tmpdir(), 'multi-work-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  tempEnv(t)(root)
  const long = join(work, 'long.mp4')
  ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=30',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=30',
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', long)
  const spec = {
    masterHash: 'e'.repeat(64),
    sourceClip: { path: long, start: 0, end: 30 },
    rows: [
      baseRow({ rowId: 'long-a' }),
      baseRow({ rowId: 'long-b', platform: '抖音', aspect: '9:16' }),
    ],
  }

  let live = true
  const rendering = renderParameterizedVariants(spec, { active: () => live })
  setTimeout(() => { live = false }, 60)
  const started = Date.now()
  await assert.rejects(rendering, /项目/)
  assert.ok(Date.now() - started < 8000)
  await delay(150)
  assert.equal(running('row-0.mp4'), '')
  assert.deepEqual(await readdir(root), [])

  const stop = new AbortController()
  const aborting = renderParameterizedVariants(spec, { signal: stop.signal })
  setTimeout(() => { stop.abort() }, 50)
  await assert.rejects(aborting, /已取消当前操作/)
  await delay(150)
  assert.equal(running('row-0.mp4'), '')
  assert.deepEqual(await readdir(root), [])
  assert.equal(existsSync(root), true)
})
