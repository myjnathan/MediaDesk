import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { detectScenes, inspectSource, probe, renderEvent, transcribe } from '../src/event-engine.ts'

const LONG_SAMPLE = '/Volumes/Lenovo PS10/Alca-Work/M42-long-event/source/eduwiki-ai-chinese-106m.webm'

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

test('M42 reads only source.srt captions with segment timing', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-asr-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const audio = join(dir, 'speech.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio)
  const model = join(dir, 'model')
  await mkdir(join(model, 'AudioEncoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'AudioEncoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'TextDecoder.mlmodelc', 'weights'), { recursive: true })
  await writeFile(join(model, 'TextDecoder.mlmodelc', 'weights', 'weight.bin'), '')
  await mkdir(join(model, 'MelSpectrogram.mlmodelc'), { recursive: true })
  const previous = process.env.ALCA_WHISPERKIT_MODEL
  process.env.ALCA_WHISPERKIT_MODEL = model
  t.after(() => {
    if (previous === undefined) delete process.env.ALCA_WHISPERKIT_MODEL
    else process.env.ALCA_WHISPERKIT_MODEL = previous
  })
  const transcribeWith = async report => {
    let invocation
    const exec = async (binary, args) => {
      invocation = { binary, args }
      const reportDir = args[args.indexOf('--report-path') + 1]
      await report(reportDir)
      return { stdout: '', stderr: '' }
    }
    const text = await transcribe(audio, { cli: '/fake/whisperkit-cli', exec })
    return { text, invocation }
  }
  const { text, invocation } = await transcribeWith(async reportDir => {
    await writeFile(join(reportDir, '._source.srt'), '1\n00:00:00,000 --> 00:00:01,000\n元数据\n')
    await writeFile(join(reportDir, 'source.srt'), '1\n00:00:00,000 --> 00:00:01,000\n<|zh|>湖面\n')
  })
  assert.equal(text, '1\n00:00:00,000 --> 00:00:01,000\n湖面')
  assert.equal(invocation.binary, '/usr/bin/sandbox-exec')
  assert.deepEqual(invocation.args.slice(0, 4), [
    '-p', '(version 1)(allow default)(deny network*)', '/fake/whisperkit-cli', 'transcribe',
  ])
  assert.ok(!invocation.args.some(arg => arg.startsWith('--word-timestamps')))
  assert.equal(invocation.args[invocation.args.indexOf('--model-path') + 1], model)
  assert.equal(invocation.args[invocation.args.indexOf('--chunking-strategy') + 1], 'vad')
  assert.equal(invocation.args[invocation.args.indexOf('--language') + 1], 'zh')
  assert.ok(invocation.args.includes('--skip-special-tokens'))
  assert.ok(invocation.args.includes('--report'))
  await assert.rejects(transcribeWith(async reportDir => {
    await writeFile(join(reportDir, '._source.srt'), '1\n00:00:00,000 --> 00:00:01,000\n元数据\n')
  }), /转写|字幕/)
  await assert.rejects(transcribeWith(async reportDir => {
    await writeFile(join(reportDir, 'notes.srt'), '1\n00:00:00,000 --> 00:00:01,000\n无关\n')
  }), /转写|字幕/)
  const outside = join(dir, 'outside.srt')
  await writeFile(outside, '1\n00:00:00,000 --> 00:00:01,000\n外部\n')
  await assert.rejects(transcribeWith(async reportDir => {
    await symlink(outside, join(reportDir, 'source.srt'))
  }), /转写|字幕/)
})

async function unsupportedLink(staged, target, create) {
  assert.equal((await lstat(staged)).isFile(), true)
  await create(target)
  const error = new Error('unsupported link')
  error.code = 'ENOTSUP'
  throw error
}

test('M42 export copies exclusively when hard links are unsupported', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-export-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, '原声.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', source)
  const dest = join(dir, '导出.wav')
  let attempts = 0
  await renderEvent([{ path: source, start: 0, end: 1 }], 'wav', dest, {
    link: async (staged, target) => {
      attempts++
      return unsupportedLink(staged, target, async () => {})
    },
  })
  assert.equal(attempts, 1)
  const info = await inspectSource(dest)
  assert.equal(info.audio, true)
  assert.ok(Math.abs(info.duration - 1) < 0.1)
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('.alca-event-')), [])
})

test('M42 export fallback never clobbers existing destinations or symlinks', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-export-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, '原声.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', source)
  const existing = join(dir, '已存在.wav')
  await assert.rejects(renderEvent([{ path: source, start: 0, end: 1 }], 'wav', existing, {
    link: (staged, target) => unsupportedLink(staged, target, path => writeFile(path, 'keep')),
  }))
  assert.equal(await readFile(existing, 'utf8'), 'keep')
  const victim = join(dir, '目标.txt')
  await writeFile(victim, 'original')
  const alias = join(dir, '符号链接.wav')
  await assert.rejects(renderEvent([{ path: source, start: 0, end: 1 }], 'wav', alias, {
    link: (staged, target) => unsupportedLink(staged, target, path => symlink(victim, path)),
  }))
  assert.equal((await lstat(alias)).isSymbolicLink(), true)
  assert.equal(await readFile(victim, 'utf8'), 'original')
  const denied = join(dir, '拒绝.wav')
  await assert.rejects(renderEvent([{ path: source, start: 0, end: 1 }], 'wav', denied, {
    link: async () => {
      const error = new Error('denied')
      error.code = 'EACCES'
      throw error
    },
  }), error => error.code === 'EACCES')
  assert.ok(!(await readdir(dir)).includes('拒绝.wav'))
  assert.deepEqual((await readdir(dir)).filter(name => name.startsWith('.alca-event-')), [])
})

function toneRises(samples, startSeconds, seconds) {
  const from = Math.round(startSeconds * 8000)
  const to = Math.min(samples.length / 2 - 1, from + Math.round(seconds * 8000))
  let rises = 0
  for (let i = from + 1; i <= to; i++) {
    if (samples.readInt16LE((i - 1) * 2) <= 0 && samples.readInt16LE(i * 2) > 0) rises++
  }
  return rises
}

test('M42 probe exposes separate audio and video stream durations', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-probe-tracks-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const video = join(dir, '双轨.mp4')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', video)
  const info = await probe(video)
  assert.ok(Math.abs(info.audioDuration - 2) < 0.15, String(info.audioDuration))
  assert.ok(Math.abs(info.videoDuration - 2) < 0.15, String(info.videoDuration))
  const audio = join(dir, '单轨.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', audio)
  const single = await probe(audio)
  assert.ok(Math.abs(single.audioDuration - 1) < 0.1, String(single.audioDuration))
  assert.equal(single.videoDuration, undefined)
})

test('M42 offset-timestamp export keeps audio and video durations within 100ms', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-atrim-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, '合成长片.webm')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25:duration=12',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-map', '0:v', '-map', '1:a',
    '-c:v', 'libvpx-vp9', '-b:v', '80k', '-deadline', 'realtime', '-cpu-used', '8',
    '-c:a', 'libopus', source)
  const original = await readFile(source)
  for (const format of ['wav', 'mp3', 'mp4']) {
    const output = join(dir, 'offset.' + format)
    await renderEvent([{ path: source, start: 6, end: 10 }], format, output)
    const result = await probe(output)
    const audioDuration = result.audioDuration ?? result.duration
    assert.ok(Math.abs(audioDuration - 4) <= 0.1, format + ' audio ' + String(audioDuration))
    if (format === 'mp4') {
      assert.equal(result.audio, true)
      assert.equal(result.video, true)
      assert.ok(Math.abs(result.videoDuration - 4) <= 0.1, 'mp4 video ' + String(result.videoDuration))
    } else {
      assert.equal(result.video, false)
    }
    const samples = ffmpeg('-i', output, '-ac', '1', '-ar', '8000', '-f', 's16le', '-')
    assert.ok(Math.abs(toneRises(samples, 0.3, 0.3) / 0.3 - 440) < 20, format + ' start tone')
    assert.ok(Math.abs(toneRises(samples, 3.3, 0.3) / 0.3 - 440) < 20, format + ' tail tone')
  }
  assert.deepEqual(await readFile(source), original)
})

test('M42 export rejects a missing audio range instead of masking it with video', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-truncated-audio-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const source = join(dir, '先停音轨.mkv')
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=25:duration=6',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source)
  for (const format of ['wav', 'mp3', 'mp4']) {
    await assert.rejects(renderEvent([{ path: source, start: 0, end: 4 }], format, join(dir, 'bad.' + format)),
      /导出时长或轨道异常/)
  }
})

test('M42 real 106m AV1/Opus export keeps full tracks at head and tail offsets', {
  skip: !existsSync(LONG_SAMPLE), timeout: 180_000,
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'event-long-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const start of [3190, 6300]) {
    for (const format of ['wav', 'mp3', 'mp4']) {
      const output = join(dir, 'long-' + String(start) + '.' + format)
      await renderEvent([{ path: LONG_SAMPLE, start, end: start + 4 }], format, output)
      const result = await probe(output)
      const audioDuration = result.audioDuration ?? result.duration
      assert.ok(Math.abs(audioDuration - 4) <= 0.1, String(start) + ' ' + format + ' audio ' + String(audioDuration))
      assert.equal(result.audio, true)
      if (format === 'mp4') {
        assert.equal(result.video, true)
        assert.ok(Math.abs(result.videoDuration - 4) <= 0.1, String(start) + ' mp4 video ' + String(result.videoDuration))
      } else {
        assert.equal(result.video, false)
      }
      const bytes = await readFile(output)
      assert.ok(bytes.length > 1000)
    }
  }
  const voice = join(dir, 'long-3190.wav')
  const samples = ffmpeg('-i', voice, '-ac', '1', '-ar', '8000', '-f', 's16le', '-')
  let active = 0
  for (let i = 0; i < samples.length; i += 2) {
    if (Math.abs(samples.readInt16LE(i)) > 200) active++
  }
  assert.ok(active > 4000, 'tail export voice sample count ' + String(active))
})
