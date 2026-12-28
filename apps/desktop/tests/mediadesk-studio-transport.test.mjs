import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import * as profile from '../scripts/muse-profile.ts'
import { DESKTOP_IPC } from '../src/ipc.ts'

const root = resolve(import.meta.dirname, '../../..')
const source = process.env.MEDIADESK_TEST_SOURCE || root
const pluginName = '@deepseek-ai/dsh-web-app/src/mediadesk-studio.mjs'
function prepare(t) {
  const temp = mkdtempSync(join(tmpdir(), 'muse-transport-'))
  t.after(() => rmSync(temp, { force: true, recursive: true }))
  const web = join(temp, 'node_modules/@deepseek-ai/dsh-web-app')
  mkdirSync(join(web, 'presets'), { recursive: true })
  const files = ['standard', 'minimal', 'ptc', 'chat', 'cordis'].map(name => 'presets/' + name + '.patch.yml')
  const stage = process.env.MEDIADESK_STAGED_RUNTIME
  const bundled = stage ? join(stage, 'node_modules/@deepseek-ai/dsh-web-app') : join(source, 'packages/bundle/web-app')
  const tools = stage ? join(stage, 'node_modules/@deepseek-ai/dsh-tools') : join(source, 'packages/core/tools')
  for (const file of ['cordis.patch.yml', 'package.json', ...files]) {
    copyFileSync(join(bundled, file), join(web, file))
  }
  symlinkSync(tools, join(web, '../dsh-tools'), 'dir')
  if (stage) profile.upgradeMusePreviewProfile(temp)
  else profile.stageMuseProfile(temp)
  assert.match(readFileSync(join(web, 'cordis.patch.yml'), 'utf8'), /session-query-sqlite\s+config:\s+path: ':memory:'\s+openAt: first-search/)
  const desktop = readFileSync(join(web, 'cordis.patch.yml'), 'utf8')
  assert(desktop.includes("documentsDirectory: !!js dshHomePath('..', 'Studio')"), 'new conversations must stay within this profile')
  for (const name of ['cordis.patch.yml', 'presets/standard.patch.yml']) {
    const persona = readFileSync(join(web, name), 'utf8')
    assert.match(persona, /右侧对应平台的图文稿/)
    assert.match(persona, /mediaCount/)
  }
  assert(!readFileSync(join(bundled, 'cordis.patch.yml'), 'utf8').includes('documentsDirectory:'))
  for (const file of files) {
    const count = readFileSync(join(web, file), 'utf8').split(pluginName).length - 1
    assert.equal(count, file === 'presets/standard.patch.yml' ? 1 : 0, 'preset ' + file)
    assert.equal(readFileSync(join(bundled, file), 'utf8').includes(pluginName), false)
  }
  return temp
}

class Renderer extends EventEmitter {
  mainFrame = {}
  getURL() { return 'dsh-app://app/' }
  isDestroyed() { return false }
  send(topic, value) { this.emit(topic, value) }
}

const sample = { area: 'works', action: 'update', id: 'draft-1', revision: 'v3', title: '晨间日记' }
test('only the staged creative Host registers the native tool using the published export', { timeout: 6000 }, async t => {
  const temp = prepare(t)
  const child = fork(join(import.meta.dirname, 'fixtures/mediadesk-studio-host.mjs'), [pluginName], {
    cwd: temp, env: { HOME: temp, DSH_HOME: temp, DSH_TELEMETRY_DISABLED: '1' },
  })
  t.after(() => { if (child.connected) child.disconnect() })
  const [catalog] = await once(child, 'message')
  assert.equal(catalog.name, 'mediadesk_studio')
  assert.equal(catalog.timeoutMs, 120000)
  assert.deepEqual(catalog.params.sort(), ['area', 'action', 'id', 'revision', 'title', 'body', 'tags', 'channel', 'at', 'done', 'workId', 'images', 'cards', 'projectName'].sort())

  const { StudioChannel } = await import('../src/studio-channel.ts')
  const renderer = new Renderer()
  const channel = new StudioChannel(() => renderer)
  const receive = channel.attach(child, { stopping: () => false })
  const outcomes = new EventEmitter()
  child.on('message', message => {
    if (message.type === 'outcome') outcomes.emit('outcome', message)
    else assert.equal(receive(message), true)
  })
  const run = (sessionId, args) => {
    const result = once(outcomes, 'outcome').then(([value]) => value)
    child.send({ type: 'run', sessionId, args })
    return result
  }
  let deliveries = 0
  renderer.on(DESKTOP_IPC.studioRequest, () => deliveries++)
  for (const session of [undefined, '', 'pending', 'new']) assert.ok((await run(session, sample)).failure)
  for (const extra of [{ sessionId: 'b' }, { path: '/invalid' }, { action: 'publish' }, { revision: '' }, { done: 'true' }]) {
    assert.ok((await run('a', { ...sample, ...extra })).failure)
  }
  assert.equal(deliveries, 0)

  let next = once(renderer, DESKTOP_IPC.studioRequest)
  let result = run('session-a', sample)
  const [request] = await next
  assert.equal(request.sessionId, 'session-a')
  assert.deepEqual(request.args, sample)
  assert.ok(request.expiresAt > Date.now() && request.expiresAt <= Date.now() + 120000)
  channel.reply(new Renderer(), request.requestId, { ok: true, message: 'wrong window' })
  channel.reply(renderer, request.requestId, { ok: true, message: '已确认', data: { revision: 'v4' } })
  assert.deepEqual(JSON.parse((await result).text), { ok: true, message: '已确认', data: { revision: 'v4' } })
  next = once(renderer, DESKTOP_IPC.studioRequest)
  result = run('session-a', sample)
  const [declined] = await next
  assert.notEqual(request.requestId, declined.requestId)
  channel.reply(renderer, declined.requestId, { ok: false, code: 'declined', message: '作者拒绝' })
  assert.match((await result).failure, /作者拒绝/)
  next = once(renderer, DESKTOP_IPC.studioRequest)
  result = run('session-b', sample)
  const [pending] = await next
  const cancellation = once(renderer, DESKTOP_IPC.studioCancel)
  child.send({ type: 'stop' })
  assert.equal((await cancellation)[0], pending.requestId)
  channel.reply(renderer, pending.requestId, { ok: true, message: '迟到确认' })
  assert.ok((await result).failure)
  assert.equal(deliveries, 3)
})

test('expiry, renderer loss, host disconnect and replay never complete a pending mutation', { timeout: 3000 }, async () => {
  const { StudioChannel } = await import('../src/studio-channel.ts')
  const child = new EventEmitter()
  child.connected = true
  const replies = []
  child.send = value => replies.push(value)
  const renderer = new Renderer()
  const channel = new StudioChannel(() => renderer)
  const receive = channel.attach(child, { stopping: () => false })
  const request = (requestId = crypto.randomUUID(), duration = 120000) => ({
    type: 'mediadesk-studio:request', request: { requestId, sessionId: 'session-a', expiresAt: Date.now() + duration, args: sample },
  })
  const cancelled = []
  renderer.on(DESKTOP_IPC.studioCancel, id => cancelled.push(id))
  assert.equal(receive({ type: 'ready' }), false)
  const item = request(undefined, 30)
  const timeout = once(renderer, DESKTOP_IPC.studioCancel)
  assert.equal(receive(item), true)
  await timeout
  channel.reply(renderer, item.request.requestId, { ok: true, message: 'late' })
  assert.equal(replies.length, 1)
  assert.equal(replies[0].result.ok, false)
  receive(item)
  assert.equal(cancelled.length, 1)
  for (const malformed of [{ sessionId: 'pending' }, { args: { ...sample, path: '.' } }, { args: { ...sample, action: 'publish' } }]) {
    const invalid = request()
    Object.assign(invalid.request, malformed)
    receive(invalid)
    assert.equal(replies.at(-1).requestId, invalid.request.requestId)
    assert.equal(replies.at(-1).result.ok, false)
  }
  const b = request()
  receive(b)
  renderer.emit('render-process-gone')
  channel.reply(renderer, b.request.requestId, { ok: true, message: 'stale' })
  assert.equal(replies.at(-1).result.ok, false)
  const c = request()
  receive(c)
  child.connected = false
  child.emit('disconnect')
  assert.deepEqual(cancelled, [item.request.requestId, b.request.requestId, c.request.requestId])
})
