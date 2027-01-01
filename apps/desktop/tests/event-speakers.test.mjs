import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { alignRttm, channelAdvice } from '../src/event-engine.ts'
import { eventService } from '../src/event-service.ts'

const rttm = (name, start, duration, speaker) =>
  `SPEAKER ${name} 1 ${start} ${duration} <NA> <NA> ${speaker} <NA> <NA>`

test('RTTM alignment unions duplicate intervals and numbers speakers by first speech', () => {
  const cues = [
    { id: 'a', start: 0, end: 4 },
    { id: 'b', start: 5, end: 10 },
    { id: 'c', start: 11, end: 15 },
  ]
  const lines = [
    // out of order, duplicate speaker Z intervals that union to 3.5 s of cue a
    rttm('采访.mp4', 2.5, 1.5, 'Z'),
    rttm('采访.mp4', 0, 2, 'Z'),
    // speaker A covers exactly 80% of cue b
    rttm('采访.mp4', 5, 4, 'A'),
    // cue c has both speakers, so no suggestion
    rttm('采访.mp4', 11, 3, 'A'),
    rttm('采访.mp4', 12, 1, 'Z'),
  ]
  const result = alignRttm(lines.join('\n'), '采访.mp4', cues, 20)
  assert.deepEqual(result, [
    { cueId: 'a', speaker: '发言人 1' },
    { cueId: 'b', speaker: '发言人 2' },
  ])
  assert.ok(!JSON.stringify(result).includes('Z'))
})

test('RTTM alignment rejects wrong or mixed sources, bad lines, out-of-range times and oversized input', () => {
  const cues = [{ id: 'a', start: 0, end: 2 }]
  assert.throws(() => alignRttm(rttm('别的.mp4', 0, 2, 'A'), '采访.mp4', cues, 10), /来源/)
  assert.throws(() => alignRttm(rttm('采访.mp4', 0, 1, 'A') + '\n' + rttm('别的.mp4', 0, 1, 'B'), '采访.mp4', cues, 10), /来源/)
  assert.throws(() => alignRttm('SPEAKER 采访.mp4 1 nope 1 <NA> <NA> A <NA> <NA>', '采访.mp4', cues, 10), /时间/)
  assert.throws(() => alignRttm(rttm('采访.mp4', 9, 2, 'A'), '采访.mp4', cues, 10), /时间/)
  assert.throws(() => alignRttm('not rttm at all', '采访.mp4', cues, 10), /RTTM|无效|行/)
  assert.throws(() => alignRttm(rttm('采访.mp4', 0, 2, 'A'), '采访.mp4', cues, 10, { audioStreams: 2 }), /音轨/)
  assert.throws(() => alignRttm('', '采访.mp4', cues, 10), /RTTM|区间/)
  const many = Array.from({ length: 50_001 }, () => rttm('采访.mp4', 0, 2, 'A')).join('\n')
  assert.throws(() => alignRttm(many, '采访.mp4', cues, 10), /行|过大/)
})

test('RTTM alignment handles a two hour timeline and rejects overlaps below 80%', () => {
  const cues = [
    { id: 'late', start: 7100, end: 7190 },
    { id: 'short', start: 7192, end: 7199 },
  ]
  const lines = [
    rttm('活动.mp4', 7192, 5, 'B'), // only 5 s of 7 s
    rttm('活动.mp4', 7100, 72, 'B'), // exactly 80%
  ]
  const result = alignRttm(lines.join('\n'), '活动.mp4', cues, 7200)
  assert.deepEqual(result, [{ cueId: 'late', speaker: '发言人 1' }])
})

function ffmpeg(...args) {
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args])
}

async function stereo(dir, name, filter, duration) {
  const path = join(dir, name)
  ffmpeg('-f', 'lavfi', '-i', `sine=frequency=440:duration=${duration}`, '-af', filter,
    '-ar', '8000', '-c:a', 'pcm_s16le', path)
  return path
}

test('dual-mic advice requires valid sound, channel difference, duration and coverage', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'event-mics-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const left = await stereo(dir, 'left.wav', 'pan=stereo|c0=0.8*c0|c1=0*c0', 1.5)
  const right = await stereo(dir, 'right.wav', 'pan=stereo|c0=0*c0|c1=0.8*c0', 1.5)
  const same = await stereo(dir, 'same.wav', 'pan=stereo|c0=0.8*c0|c1=0.8*c0', 1.5)
  const quiet = await stereo(dir, 'quiet.wav', 'pan=stereo|c0=0.001*c0|c1=0*c0', 1.5)
  const cues = [{ id: 'one', start: 0, end: 1.2 }]
  assert.deepEqual(await channelAdvice(left, cues), [{ cueId: 'one', side: 'left' }])
  assert.deepEqual(await channelAdvice(right, cues), [{ cueId: 'one', side: 'right' }])
  assert.deepEqual(await channelAdvice(same, cues), [])
  assert.deepEqual(await channelAdvice(quiet, cues), [])
  // out of range cue is abandoned while valid cues still produce advice
  assert.deepEqual(await channelAdvice(left, [
    { id: 'out', start: 1, end: 5 },
    { id: 'neg', start: -1, end: 0.5 },
    { id: 'ok', start: 0, end: 0.6 },
  ]), [{ cueId: 'ok', side: 'left' }])
  const mono = join(dir, 'mono.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ar', '8000', '-ac', '1', mono)
  await assert.rejects(channelAdvice(mono, cues), /双声道/)
  await assert.rejects(channelAdvice(left, cues, { active: () => false }), /项目/)
  let calls = 0
  await assert.rejects(channelAdvice(left, cues, { active: () => calls++ < 1 }), /项目/)
  await assert.rejects(channelAdvice('https://example.invalid/a.wav', cues))
  await assert.rejects(channelAdvice(join(dir, 'missing.wav'), cues))
})

test('dual-mic advice abandons a cue that switches sides, has too few windows or too little coverage', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'event-mics-switch-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const switched = join(dir, 'switched.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5',
    '-filter_complex',
    '[0:a]pan=stereo|c0=0.8*c0|c1=0*c0[a];[1:a]pan=stereo|c0=0*c0|c1=0.8*c0[b];[a][b]concat=n=2:v=0:a=1[out]',
    '-map', '[out]', '-ar', '8000', '-c:a', 'pcm_s16le', switched)
  assert.deepEqual(await channelAdvice(switched, [{ id: 's', start: 0, end: 1 }]), [])

  const sparse = join(dir, 'sparse.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.3',
    '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=stereo:d=1.7',
    '-filter_complex',
    '[0:a]pan=stereo|c0=0.8*c0|c1=0*c0[a];[a][1:a]concat=n=2:v=0:a=1[out]',
    '-map', '[out]', '-ar', '8000', '-c:a', 'pcm_s16le', sparse)
  assert.deepEqual(await channelAdvice(sparse, [{ id: 'long', start: 0, end: 2 }]), [])

  const brief = await stereo(dir, 'brief.wav', 'pan=stereo|c0=0.8*c0|c1=0*c0', 0.15)
  assert.deepEqual(await channelAdvice(brief, [{ id: 'brief', start: 0, end: 0.15 }]), [])
})

test('RTTM alignment stays exact on a large multi-hour sample with reversed input', () => {
  const count = 7200
  const labels = ['B', 'A', 'C']
  const rank = { B: 1, A: 2, C: 3 }
  const cues = []
  const lines = []
  for (let i = 0; i < count; i++) {
    const label = labels[i % 3]
    cues.push({ id: 'c' + i, start: i, end: i + 0.9 })
    lines.push(rttm('长活动.mp4', i, 0.9, label))
    if (i % 10 === 0) lines.push(rttm('长活动.mp4', i + 0.2, 0.7, label))
  }
  lines.reverse()
  const result = alignRttm(lines.join('\n'), '长活动.mp4', cues, count)
  assert.equal(result.length, count)
  for (let i = 0; i < count; i++) {
    assert.deepEqual(result[i], { cueId: 'c' + i, speaker: '发言人 ' + String(rank[labels[i % 3]]) })
  }
})

test('RTTM alignment bounds the number of distinct speaker labels', () => {
  const cues = [{ id: 'a', start: 0, end: 1 }]
  const lines = Array.from({ length: 257 }, (_, i) => rttm('采访.mp4', i, 0.1, 'S' + i)).join('\n')
  assert.throws(() => alignRttm(lines, '采访.mp4', cues, 300), /标签|过多/)
})

test('dual-mic advice rejects mixed simultaneous content on both channels', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'event-mics-mixed-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const mixed = join(dir, 'mixed.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-f', 'lavfi', '-i', 'sine=frequency=220:duration=1',
    '-filter_complex',
    '[0:a]volume=4,pan=stereo|c0=0.6*c0|c1=0*c0[left];' +
    '[1:a]volume=4,pan=stereo|c0=0*c0|c1=0.5*c0,adelay=1000|1000[right];' +
    '[left][right]amix=inputs=2:normalize=0[out]',
    '-map', '[out]', '-ar', '8000', '-c:a', 'pcm_s16le', mixed)
  assert.deepEqual(await channelAdvice(mixed, [{ id: 'mix', start: 0, end: 2 }]), [])
  const clear = await stereo(dir, 'clear.wav', 'pan=stereo|c0=0.8*c0|c1=0*c0', 2)
  assert.deepEqual(await channelAdvice(clear, [{ id: 'clear', start: 0, end: 2 }]), [
    { cueId: 'clear', side: 'left' },
  ])
})

test('dual-mic advice rejects excessively overlapping cues before decoding', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'event-mics-overlap-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = await stereo(dir, 'left.wav', 'pan=stereo|c0=0.8*c0|c1=0*c0', 0.5)
  const cues = Array.from({ length: 10_000 }, (_, i) => ({ id: 'c' + i, start: 0, end: 0.5 }))
  await assert.rejects(channelAdvice(path, cues), /重叠|过多|同时/)
})

test('event service routes RTTM and dual-mic through the original file and cancellation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'event-mics-service-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = await stereo(dir, 'left.wav', 'pan=stereo|c0=0.8*c0|c1=0*c0', 1.5)
  const original = await readFile(path)
  const info = await stat(path)
  const file = { path, size: info.size, modified: Math.floor(info.mtimeMs) }
  const active = () => true
  const ranges = [{ id: 'one', start: 0, end: 1.2 }]
  const rttm = 'SPEAKER left.wav 1 0 1.2 <NA> <NA> A <NA> <NA>'
  assert.deepEqual(await eventService({ op: 'align', file, rttm, cues: ranges }, active),
    [{ cueId: 'one', speaker: '发言人 1' }])
  await assert.rejects(eventService({ op: 'align', file, rttm, cues: ranges }, () => false), /项目/)
  await assert.rejects(eventService({ op: 'align', file, rttm: rttm.replace('left.wav', 'other.wav'), cues: ranges }, active), /来源/)
  await assert.rejects(eventService({ op: 'align', file, rttm, cues: [{ id: 'bad', start: 0, end: -1 }] }, active), /原句/)
  await assert.rejects(eventService({ op: 'align', file, rttm: 'x'.repeat(1024 * 1024 + 1), cues: ranges }, active), /过大/)
  assert.deepEqual(await eventService({ op: 'channels', file, cues: ranges }, active), [{ cueId: 'one', side: 'left' }])
  await assert.rejects(eventService({ op: 'channels', file, cues: ranges }, () => false), /项目/)
  const mono = join(dir, 'mono.wav')
  ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-ar', '8000', '-ac', '1', mono)
  const m = await stat(mono)
  await assert.rejects(eventService({ op: 'channels', file: { path: mono, size: m.size, modified: Math.floor(m.mtimeMs) }, cues: ranges }, active), /双声道/)
  assert.deepEqual(await readFile(path), original)
})
