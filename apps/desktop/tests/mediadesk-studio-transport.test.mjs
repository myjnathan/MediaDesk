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

async function projectTool(t) {
  const { apply } = await import(join(prepare(t), 'node_modules', pluginName))
  const requests = []
  const events = []
  const session = { id: 'source', snapshotEvents: () => events }
  const signal = new AbortController().signal
  const host = new EventEmitter()
  host.env = { MEDIADESK_PREVIEW_HOST: '1' }
  host.connected = true
  host.send = ({ request }) => {
    requests.push(request.args)
    host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result: { ok: true } })
  }
  t.mock.getter(globalThis, 'process', () => host)
  let tool
  apply({ on: (_, stop) => t.after(stop), tools: { register: value => { tool = value } } })
  return {
    requests,
    description: tool.description,
    say(content) {
      events.push({ seq: events.length + 1, type: 'user/message', data: { source: { kind: 'user' }, content } })
    },
    run: args => tool.execute(args, { agent: { session }, signal }),
  }
}

const project = {
  area: 'projects', action: 'create', projectName: '腔镜手术机器人', channel: '小红书',
  title: '谁在操作？', body: '一起来看三个部分如何配合。', tags: '#科普 #机器人',
}
const topic = '新建一个项目，介绍腔镜手术机器人'
const reply = '面向普通读者，先做小红书图文，再把同一篇带到抖音图文。项目名就叫「腔镜手术机器人」。从患者最关心的“谁在操作”切入，用三张知识卡讲清楚医生控制台、镜头、机械臂怎么配合。标题不超过18字，正文约150字，配两个话题。用通俗中文，不比较疗效，不给个体治疗建议。请直接生成并让我在工作室核对新项目，图文放到右侧，不要发布。'

test('reviewing a new project continues the original brief exactly once', async t => {
  const { say, run, requests } = await projectTool(t)
  say(topic)
  await assert.rejects(run(project), /先和作者沟通/)
  say([{ type: 'text', text: reply }])
  await assert.rejects(run(sample), /不要修改旧项目/)
  await run(project)
  await assert.rejects(run(project))
  say('请核对新项目的内容。')
  await assert.rejects(run(project))
  say('再新建一个项目，介绍城市公园')
  const second = { ...project, projectName: '城市公园', title: '公园里的秋天' }
  await assert.rejects(run(second), /先和作者沟通/)
  say('给居民看，小红书，讲散步路线。')
  await run(second)
  assert.deepEqual(requests, [project, second])
})

test('a successful handoff ends the source turn before another platform can touch it', async t => {
  const { say, run, requests } = await projectTool(t)
  say(topic)
  say(reply)
  const result = JSON.parse(await run(project))
  await assert.rejects(run({ area: 'works', action: 'create', channel: '抖音', title: project.title, body: project.body }), /新项目.*平台标签/)
  await assert.rejects(run({ area: 'works', action: 'list' }), /新项目/)
  assert.deepEqual(requests, [project])
  assert.match(result.nextStep, /新项目.*平台标签.*未.*其他平台/)
  say('回到原项目，继续处理原稿')
  await run(sample)
  assert.deepEqual(requests, [project, sample])
})

test('cancelling a project restores the previous draft and invalidates the brief', async t => {
  const { say, run, requests } = await projectTool(t)
  say(topic)
  say('取消新建项目，改回原稿。')
  await run(sample)
  say('请把标题再改短一点。')
  await assert.rejects(run(project))
  say(topic)
  say('取消。')
  await assert.rejects(run(project))
  assert.deepEqual(requests, [sample])
})

const cards = ['医生控制台\n谁在操作？', '镜头\n画面从哪里来？', '机械臂\n如何配合？']

test('a new project accepts ordered card text together with the draft', async t => {
  const { say, run, requests } = await projectTool(t)
  const illustrated = { ...project, cards }
  say(topic)
  await assert.rejects(run(illustrated), /先和作者沟通/)
  say(reply)
  await run(illustrated)
  assert.deepEqual(requests, [illustrated])
})

test('projects reject file references and malformed cards before requesting approval', async t => {
  const { say, run, requests, description } = await projectTool(t)
  say(topic)
  say(reply)
  for (const action of ['list', 'get']) {
    await assert.rejects(run({ area: 'projects', action }), /projects.*create.*list\/get/)
  }
  for (const fields of [
    { images: ['cards/01.png'] }, { id: 'source' }, { projectName: '../source' }, { path: '/tmp/draft' },
    { cards, images: ['cards/01.png'] }, { cards: [] }, { cards: Array(13).fill(cards[0]) },
    { cards: ['缺少换行'] }, { cards: ['标题\n '] }, { cards: ['标题\n说明\n多余'] },
    { cards: ['长'.repeat(25) + '\n说明'] }, { cards: ['标题\n' + '长'.repeat(121)] },
  ]) await assert.rejects(run({ ...project, ...fields }))
  assert.deepEqual(requests, [])
  assert.match(description, /projects.*不支持 list\/get.*cards/)
})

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
