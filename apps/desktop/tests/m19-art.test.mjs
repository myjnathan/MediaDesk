import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { renderKinetic } from '../scripts/director/kinetic.mjs'

const shots = ['机械臂苏醒','手与器械','跨城传递','反馈回路','一张协作网','距离不是叙事终点']
  .map((prompt, seed) => ({ prompt, seconds: 5, camera: 'orbit', seed }))

async function produce(t, engine, source, edits = {}) {
  const tmp = await mkdtemp(join(tmpdir(), 'm19-test-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const calls = []
  const job = { engine, shots, script: 'throw Error()', ...edits }
  await renderKinetic({ job, source, output: join(tmp, 'out.mp4'), tmp,
    signal: new AbortController().signal, progress() {}, ff: 'ffmpeg',
    child: async (cmd, args) => calls.push({ cmd, args }) })
  return { tmp, calls }
}

test('only the six normalized shot parameters reach the offline stage, then 720 silent frames are encoded', async t => {
  const { tmp, calls } = await produce(t, 'code')
  assert.equal(calls.length, 2)
  assert.equal(calls[0].cmd, process.execPath)
  assert.deepEqual(JSON.parse(await readFile(join(tmp, 'film.json'), 'utf8')), { shots, hybrid: false })
  const { cmd, args } = calls[1]
  assert.equal(cmd, 'ffmpeg')
  assert.equal(args[args.indexOf('-frames:v') + 1], '720')
  assert.equal(args[args.indexOf('-framerate') + 1], '24')
  assert.ok(args.includes('-an') && args.includes('libx264'))
})

test('only hybrid reads the supplied MP4, extracting the four seconds starting at second four', async t => {
  const source = join(tmpdir(), '带 空格.mp4')
  const { calls } = await produce(t, 'hybrid', source)
  assert.equal(calls.length, 3)
  assert.equal(calls[0].cmd, 'ffmpeg')
  const { args } = calls[0]
  assert.equal(args[args.indexOf('-i') + 1], source)
  assert.equal(args[args.indexOf('-ss') + 1], '4')
  assert.equal(args[args.indexOf('-t') + 1], '4')
  assert.ok(calls.slice(1).every(call => !call.args.includes(source)))
})

test('invalid parameters and missing source are rejected before opening a browser', async t => {
  await assert.rejects(produce(t, 'hybrid'), /source/)
  await assert.rejects(produce(t, 'hybrid', '../one.mp4'), /source/)
  await assert.rejects(produce(t, 'code', '/tmp/one.mp4'), /source/)
  for (const patch of [{ seconds: 6 }, { seed: -1 }, { camera: 'script' }, { prompt: 'x'.repeat(17) }]) {
    await assert.rejects(produce(t, 'code', undefined, { shots: [{ ...shots[0], ...patch }] }), /shot/)
  }
})

test('articulated pose changes at the shoulder, elbow, wrist and jaws at fixed camera', async () => {
  const { pose } = await import('../scripts/director/kinetic-stage.js')
  const first = pose(0)
  const next = pose(0.35)
  for (const joint of ['shoulder', 'elbow', 'wrist', 'jaw']) {
    assert.ok(Math.abs(first[joint] - next[joint]) > 0.03, joint)
  }
  assert.deepEqual(pose(0), first)
})

test('one-second previews exclude arbitrary fields and use the same 24 fps clock', async t => {
  const input = { prompt: '控制台', seconds: 1, seed: 2147483647, camera: 'portal' }
  const { tmp, calls } = await produce(t, 'code', undefined, {
    shots: [{ ...input, script: 'throw Error()', url: 'file:///private' }],
  })
  assert.deepEqual(JSON.parse(await readFile(join(tmp, 'film.json'), 'utf8')), { shots: [input], hybrid: false })
  const { args } = calls[1]
  assert.equal(args[args.indexOf('-frames:v') + 1], '24')
})

test('cancellation and a corrupt source stop the pipeline before encoding', async t => {
  const tmp = await mkdtemp(join(tmpdir(), 'm19-stop-'))
  t.after(() => rm(tmp, { recursive: true, force: true }))
  const controller = new AbortController()
  const invoked = []
  const options = { job: { engine: 'hybrid', shots }, tmp, source: join(tmp, 'original.mp4'),
    output: join(tmp, 'out.mp4'), signal: controller.signal, ff: 'ffmpeg',
    child: async cmd => { invoked.push(cmd); throw Error('cannot decode source') } }
  await assert.rejects(renderKinetic(options), /cannot decode source/)
  controller.abort()
  await assert.rejects(renderKinetic(options), { name: 'AbortError' })
  assert.deepEqual(invoked, ['ffmpeg'])
})
