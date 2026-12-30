import assert from 'node:assert/strict'
import { execFileSync, fork } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import * as profile from '../scripts/muse-profile.ts'
import { DESKTOP_IPC } from '../src/ipc.ts'

const root = resolve(import.meta.dirname, '../../..')
const source = process.env.MEDIADESK_TEST_SOURCE || root
const pluginName = '@deepseek-ai/dsh-web-app/src/mediadesk-studio.mjs'
function builtTools() {
  const local = join(source, 'packages/core/tools')
  if (existsSync(join(local, 'lib/index.js')) || process.env.MEDIADESK_TEST_SOURCE) return local
  // Clean linked worktrees use the common checkout's built dependency. The staged tool still comes from this checkout.
  const linked = join(source, 'packages/bundle/web-app/node_modules/@deepseek-ai/dsh-tools')
  if (existsSync(join(linked, 'lib/index.js'))) return linked
  const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' }).trim()
  return join(dirname(resolve(root, common)), 'packages/core/tools')
}
function prepare(t) {
  const temp = mkdtempSync(join(tmpdir(), 'muse-transport-'))
  t.after(() => rmSync(temp, { force: true, recursive: true }))
  const web = join(temp, 'node_modules/@deepseek-ai/dsh-web-app')
  mkdirSync(join(web, 'presets'), { recursive: true })
  const files = ['standard', 'minimal', 'ptc', 'chat', 'cordis'].map(name => 'presets/' + name + '.patch.yml')
  const stage = process.env.MEDIADESK_STAGED_RUNTIME
  const bundled = stage ? join(stage, 'node_modules/@deepseek-ai/dsh-web-app') : join(source, 'packages/bundle/web-app')
  const tools = stage ? join(stage, 'node_modules/@deepseek-ai/dsh-tools') : builtTools()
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
  function append(type, data, time = Date.now()) {
    events.push({ seq: events.length + 1, time, type, data })
  }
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
    append, host, session,
    suggest(text, time) {
      append('assistant/message', { message: { role: 'assistant', content: [{ type: 'text', text }] } }, time)
    },
    say(content) {
      append('user/message', { source: { kind: 'user' }, content })
    },
    run: (args, requestSignal = signal) => tool.execute(args, { agent: { session }, signal: requestSignal }),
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
  assert.deepEqual(catalog.params.sort(), ['area', 'action', 'id', 'revision', 'title', 'body', 'tags', 'channel', 'at', 'done', 'workId', 'images', 'cards', 'projectName', 'mediaId', 'instruction'].sort())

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

test('studio requests share the real user turn across reads, tool results and context events', async t => {
  const { host, say, append, run, session } = await projectTool(t)
  const sent = []
  host.send = ({ request }) => {
    sent.push(request)
    host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result: { ok: true } })
  }
  const list = { area: 'creation', action: 'list' }
  const read = { area: 'creation', action: 'get', id: 'draft' }
  say('修改标题')
  await run(list)
  append('tool/call', { name: 'mediadesk_studio', callId: 'list' })
  append('tool/result', { message: { toolCallId: 'list', content: '列表' } })
  append('user/message', { source: { kind: 'time-context' }, content: '时间' })
  await run(read)
  question(append, '暂不新建')
  await run({ ...read, action: 'update', revision: 'text', title: '新标题' })
  await assert.rejects(run({ ...read, turn: 9 }))
  say('请再核对一次')
  await run(read)
  assert.deepEqual(sent.map(item => item.turn), [1, 1, 1, 7])
  assert.ok(sent.every(item => item.sessionId === 'source' && !('turn' in item.args)))
  session.firstLifecycleSeq = 8
  await run(read)
  assert.ok(!('turn' in sent.at(-1)))
})

test('studio channel relays only safe turn numbers separately from model arguments and supports legacy requests', async () => {
  const { StudioChannel } = await import('../src/studio-channel.ts')
  const child = new EventEmitter()
  child.connected = true
  const replies = []
  child.send = message => replies.push(message.result)
  const renderer = new Renderer()
  const channel = new StudioChannel(() => renderer)
  const receive = channel.attach(child, { stopping: () => false })
  const delivered = []
  renderer.on(DESKTOP_IPC.studioRequest, request => delivered.push(request))
  const send = extra => {
    const request = { requestId: crypto.randomUUID(), sessionId: 'live', expiresAt: Date.now() + 30000, args: sample, ...extra }
    receive({ type: 'mediadesk-studio:request', request })
    channel.reply(renderer, request.requestId, { ok: true, message: '核对' })
    return request
  }
  for (const extra of [{}, { turn: 0 }, { turn: Number.MAX_SAFE_INTEGER }]) {
    const request = send(extra)
    assert.deepEqual(delivered.pop(), request)
    assert.equal(replies.pop().ok, true)
  }
  const invalid = [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, null, '1', true].map(turn => ({ turn }))
  for (const extra of [...invalid, { args: { ...sample, turn: 3 } }, { other: true }]) {
    send(extra)
    assert.equal(delivered.length, 0)
    assert.equal(replies.pop().ok, false)
  }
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

const proposal = '是否同意按这个项目名和九页计划，新建一个独立的小红书项目？'
const userBrief = '介绍腔镜手术机器人，作为独立项目，面向普通读者。'
const payload = { ...project, cards: Array.from({ length: 9 }, (_, i) => '标题' + (i + 1) + '\n说明' + i) }

test('short replies to explicit assistant proposals open one review for all nine cards', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  say(userBrief)
  suggest(proposal)
  say('确认')
  await run(payload)
  await assert.rejects(run(payload))
  assert.deepEqual(requests, [payload])
})

test('a proposal can name the project before the verb and survives assistant progress text', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  say(userBrief)
  suggest('九页标题已列好。**你同意按这个项目名和方案新建并送审吗？** 可以继续调整。')
  say('可以！')
  suggest('我会一次提交。')
  await assert.rejects(run(sample))
  await run(payload)
  assert.deepEqual(requests, [payload])
})

for (const [title, prompt, previous, response] of [
  ['retracted decision', userBrief, '要不要新建项目？改主意了，还是保留原项目，只聊标题。', '同意'],
  ['platform mention in an analysis', topic, '先确定要给谁看？', '仅帮我分析小红书的用户画像。'],
  ['unrelated platform task', topic, '先确定要给谁看？', '查一下小红书。'],
  ['ambiguous alternative', userBrief, '新建项目，还是沿用原稿？', '确认'],
  ['an unrelated platform question', topic, '先确定要给谁看？', '小红书可以发视频吗？'],
  ['unrelated', userBrief, '需要把当前标题改短一些吗？', '确认'],
  ['negative', userBrief, proposal, '取消'],
  ['withdrawal after the question', userBrief, '是否新建项目？先不建，我们只确认标题。', '确认'],
  ['title permission before project creation', userBrief, '在新建项目之前，是否允许我先修改标题？', '同意'],
  ['a tutorial offer', userBrief, '你想了解如何新建项目吗？', '同意'],
  ['a title check instead of project approval', userBrief, '关于新建项目，是否先确认标题？', '同意'],
  ['platform after a consultation', '怎么新建一个项目？', '', '面向普通读者，小红书。'],
  ['negated proposal', userBrief, '不要新建项目，是否同意只改原文？', '确认'],
  ['bare approval', userBrief, '', '确认'],
  ['superseded', userBrief, proposal, '留在当前项目'],
  ['opening an existing project', topic, '要打开刚新建的项目吗？', '好'],
  ['renaming instead of creating', topic, '是否要给新建的项目改名？', '同意'],
  ['old brief and a new question', topic, '要先改标题吗？', '好'],
  ['old brief and a refusal', topic, proposal, '暂时不要'],
  ['no proposal after explicit request', topic, '', '确认'],
  ['unrelated follow-up', topic, proposal, '查一下当前稿件的图片数量。'],
  ['an earlier recommendation followed by a different question', topic, '建议新建一个项目。可以先改短原稿标题吗？', '可以'],
  ['a refusal with a platform', topic, proposal, '暂时不要，先看小红书现有稿件。'],
  ['an explicit refusal followed by a platform', '先不新建项目。', '', '面向普通读者，小红书。'],
  ['negated request', '暂时不要新建项目。', '', '面向普通读者，小红书。'],
]) {
  test('project review rejects ' + title, async t => {
    const { say, suggest, run, requests } = await projectTool(t)
    say(prompt)
    if (previous) suggest(previous)
    say(response)
    await assert.rejects(run(payload))
    assert.equal(requests.length, 0)
  })
}

test('only an explicit instruction can request an empty project', async t => {
  const { say, run, requests } = await projectTool(t)
  const blank = { area: 'projects', action: 'create', projectName: '草图' }
  for (const text of ['如何新建空白项目？', '新建空白项目需要哪些步骤', '请教我创建空项目', '能创建空白项目吗？']) {
    say(text)
    await assert.rejects(run(blank))
  }
  say('请帮我新建一个空白项目，名字叫草图。')
  await run(blank)
  assert.deepEqual(requests, [blank])
})

test('an explicit confirmation can name the action again', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  say(userBrief)
  suggest('要不要新建独立项目？')
  say('确认新建项目')
  await run(payload)
  assert.deepEqual(requests, [payload])
})

test('deleting one page cannot delete an entire work or draft', async t => {
  const { say, run, requests } = await projectTool(t)
  say('请把第二张去掉。')
  for (const area of ['works', 'creation']) {
    await assert.rejects(run({ ...sample, area, action: 'delete' }), /media/)
  }
  assert.deepEqual(requests, [])
})

test('whole-work deletion requires an explicit request for the complete record', async t => {
  const { say, run, requests } = await projectTool(t)
  const work = { area: 'works', action: 'delete', id: 'draft-1', revision: 'v3' }
  const draft = { ...work, area: 'creation' }
  for (const text of ['删掉第二幅图', '去掉图二', '删掉图2', '删除这篇作品的图二', '不要删除当前作品', '删除当前作品吗？', '确认']) {
    say(text)
    await assert.rejects(run(work), /media/)
    await assert.rejects(run(draft), /media/)
  }
  say('请删除当前这篇作品。')
  await run(work)
  say('把这份临时稿删掉。')
  await run(draft)
  assert.deepEqual(requests, [work, draft])
})

test('a tool cannot discard or change a page number from the user message', async t => {
  const { say, run, requests } = await projectTool(t)
  for (const text of ['删除第二张', '删掉第二幅图', '去掉图二', '删掉图2', '删除第 2 页']) {
    say(text)
    await assert.rejects(run({ ...mediaUpdate, instruction: '删除第一张' }))
    await assert.rejects(run({ ...mediaUpdate, instruction: '删除' }))
  }
  say('删除第2张')
  await run(mediaUpdate)
  say('把首图调暖')
  await assert.rejects(run({ ...mediaUpdate, instruction: '第二张调暖' }))
  const warm = { ...mediaUpdate, mediaId: 'm1', instruction: '第一张调暖' }
  await run(warm)
  assert.deepEqual(requests, [{ ...mediaUpdate, instruction:'删除第2张' }, warm])
})

test('a newer assistant question, a restored session or an expired proposal invalidates a short yes', async t => {
  const { say, suggest, run, requests, session } = await projectTool(t)
  say(topic)
  suggest(proposal)
  suggest('是否先调整标题？')
  say('同意')
  await assert.rejects(run(payload))
  suggest(proposal, Date.now() - 120001)
  say('确认')
  await assert.rejects(run(payload))
  suggest(proposal)
  say('确认')
  session.firstLifecycleSeq = 9
  await assert.rejects(run(payload))
  suggest(proposal)
  say('同意')
  await run(payload)
  assert.deepEqual(requests, [payload])
})

const agree = '同意，按这个方案新建'
function question(append, value = agree, callId = 'card', question = '我建议新建项目，生成九张卡，是否同意？') {
  const questions = [{ id: 'choice', question, options: [{ label: agree + ' (Recommended)' }, { label: '暂不新建' }] }]
  append('tool/call', { name: 'ask_user_question', callId: 'card', arguments: JSON.stringify({ questions }) })
  const text = JSON.stringify({ answers: [{ id: 'choice', selected: [value] }] })
  append('tool/result', { message: { toolCallId: callId, content: [{ type: 'text', text }] } })
}

test('a single-choice answer can name the cards and a quoted title can include punctuation', async t => {
  const { say, append, run, requests } = await projectTool(t)
  say(userBrief)
  const selected = '确认，新建项目并生成九张知识卡'
  const questions = [{ id: 'approval', question: '我建议新建项目「机器人会做什么？」。是否同意？', options: [{ label: selected }] }]
  append('tool/call', { name: 'ask_user_question', callId: 'q', arguments: JSON.stringify({ questions }) })
  const text = JSON.stringify({ answers: [{ id: 'approval', selected: [selected] }] })
  append('tool/result', { message: { toolCallId: 'q', content: [{ type: 'text', text }] } })
  await run(payload)
  assert.deepEqual(requests, [payload])
})

test('interrupted assistants, injected replies and unsubmitted cards confer no approval', async t => {
  const { say, suggest, append, run, requests } = await projectTool(t)
  say(userBrief)
  append('assistant/message', { interrupted: true, message: { content: proposal } })
  say('确认')
  await assert.rejects(run(payload))
  suggest(proposal)
  append('user/message', { source: { kind: 'plugin' }, content: '同意' })
  await assert.rejects(run(payload))
  append('tool/call', { name: 'ask_user_question', callId: 'open', arguments: JSON.stringify({ questions: [{ id: 'proposal', question: proposal }] }) })
  await assert.rejects(run(payload))
  assert.deepEqual(requests, [])
})

test('a submitted question card selects one matching proposal and cannot be replayed', async t => {
  const { say, append, run, requests } = await projectTool(t)
  say(userBrief)
  question(append)
  await run(payload)
  await assert.rejects(run(payload))
  assert.deepEqual(requests, [payload])
})

test('a question card consumes its original brief even when a platform is mentioned later', async t => {
  const { say, append, run, requests } = await projectTool(t)
  say(topic)
  question(append)
  await run(payload)
  say('小红书')
  await assert.rejects(run(payload))
  assert.deepEqual(requests, [payload])
})

test('a rejected, unrelated, unknown or mismatched card never approves a project', async t => {
  const { say, append, run, requests } = await projectTool(t)
  for (const args of [['暂不新建'], ['同意'], [agree, 'other'], [agree, 'card', '调整标题吗？']]) {
    say(topic)
    question(append, ...args)
    await assert.rejects(run(payload))
  }
  assert.deepEqual(requests, [])
})

test('in-flight and declined reviews consume the proposal until a new one is approved', async t => {
  const { say, suggest, host, run, requests } = await projectTool(t)
  const original = host.send
  let pending
  host.send = ({ request }) => { pending = request; requests.push(request.args) }
  say(topic)
  suggest(proposal)
  say('确认')
  const first = run(payload)
  host.send = original
  const duplicate = run(payload)
  host.emit('message', { type: 'mediadesk-studio:result', requestId: pending.requestId, result: { ok: false, message: '已取消' } })
  await assert.rejects(first, /已取消/)
  await assert.rejects(duplicate)
  say('确认')
  await assert.rejects(run(payload))
  suggest(proposal)
  say('好的')
  await run(payload)
  assert.deepEqual(requests, [payload, payload])
})

const mediaGet = { area: 'media', action: 'get' }
const mediaUpdate = { area: 'media', action: 'update', id: 'work', revision: 'rev', mediaId: 'm2', instruction: '删除第二张' }
const malformedMedia = [
  { ...mediaGet, id: 'work' }, { ...mediaUpdate, action: 'delete' }, { ...mediaUpdate, body: 'other' },
  { ...mediaUpdate, mediaId: '' }, { ...mediaUpdate, instruction: 2 }, { ...mediaUpdate, revision: ' ' },
  { ...sample, mediaId: 'm2' }, { ...sample, instruction: '删除第二张' },
]

test('the public editing instructions distinguish text reads from media revisions', async t => {
  const { description } = await projectTool(t)
  assert.match(description, /textTarget.*creation.*works/)
  assert.match(description, /get.*必带 id/)
  assert.match(description, /同一 area.*revision.*update/)
  assert.match(description, /media.get 的 revision 仅用于 media.update/)
  assert.doesNotMatch(description, /用 creation.update 只传目标/)
})

test('media.get suggests exactly one compact text read for the current draft or saved work', async t => {
  const { say, run, host } = await projectTool(t)
  say('请改当前稿的标题。')
  const requests = []
  for (const [source, area] of [['draft', 'creation'], ['work', 'works']]) {
    const data = { source, id: 'same-id', revision: 'media-only', sample: false, status: 'ready',
      title: '现有标题', channel: '小红书', media: ['photo.png'], mediaCount: 1, selected: 1, handoff: ['photo.png'] }
    const mediaResult = { ok: true, message: '当前稿', data }
    const textResult = { ok: true, message: '文字', data: { ...data, revision: 'text-' + area, body: '正文', tags: '#自然' } }
    host.send = ({ request }) => {
      requests.push(request.args)
      const result = request.args.area === 'media' ? mediaResult : textResult
      host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result })
    }
    const receipt = JSON.parse(await run(mediaGet))
    const textTarget = { area, action: 'get', id: data.id }
    assert.deepEqual(receipt, { ...mediaResult, textTarget })
    assert.deepEqual(JSON.parse(await run(receipt.textTarget)), textResult)
    assert.deepEqual(requests.splice(0), [mediaGet, textTarget])
  }
})

test('sample, failed and malformed media reads never suggest a text edit', async t => {
  const { run, host } = await projectTool(t)
  const valid = { source: 'work', id: 'live', sample: false, status: 'ready', revision: 'media-only' }
  for (const patch of [
    { source: 'sample' }, { sample: true, source: 'draft' }, { id: 'sample-0' }, { source: 'other' },
    { id: null }, { id: '  ' }, { id: 'a\0b' }, { id: 'a'.repeat(129) }, { status: 'error', message: '失败' },
  ]) {
    const result = { ok: true, message: '核对', data: { ...valid, ...patch } }
    host.send = ({ request }) => host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result })
    assert.deepEqual(JSON.parse(await run(mediaGet)), result)
  }
})

test('a rejected cross-area or media revision is never redirected, rewritten or replayed', async t => {
  const { say, run, host } = await projectTool(t)
  say('只改当前作品的标题。')
  const requests = []
  host.send = ({ request }) => {
    requests.push(request.args)
    const result = { ok: false, code: 'conflict', message: '版本错误' }
    host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result })
  }
  const wrongArea = { area: 'creation', action: 'update', id: 'saved', revision: 'work-text', title: '新标题' }
  const wrongRevision = { ...wrongArea, area: 'works', revision: 'media-only' }
  await assert.rejects(run(wrongArea), /版本错误/)
  await assert.rejects(run(wrongRevision), /版本错误/)
  assert.deepEqual(requests, [wrongArea, wrongRevision])
})

test('media requests accept only a read or a fully addressed preview', async t => {
  const { say, run, requests, description } = await projectTool(t)
  say('删除第二张')
  for (const invalid of malformedMedia) await assert.rejects(run(invalid))
  await run(mediaGet)
  await run(mediaUpdate)
  assert.deepEqual(requests, [mediaGet, mediaUpdate])
  assert.match(description, /area=media.*action=get.*mediaId.*instruction.*预览/)
})

test('automatic media changes belong to one live author request and allow readback', async t => {
  const { run, say, requests, append } = await projectTool(t)
  await assert.rejects(run(mediaUpdate))
  append('user/message', { source: { kind:'user' }, content:'删除第二张' }, Date.now()-120001)
  await assert.rejects(run(mediaUpdate))
  append('user/message', { source: { kind:'external' }, content:'删除第二张' })
  await assert.rejects(run(mediaUpdate))
  say('不要删除第二张')
  await assert.rejects(run(mediaUpdate))
  say('请查看第二张')
  await assert.rejects(run(mediaUpdate))
  say('删除第二张')
  const sent = run(mediaUpdate)
  await assert.rejects(run({ ...mediaUpdate, revision:'new-rev', mediaId:'m3' }))
  await sent
  await run(mediaGet)
  say('请删除第二张，不要动其他图片')
  await run(mediaUpdate)
  assert.deepEqual(requests, [mediaUpdate, mediaGet, mediaUpdate])
})

test('an accepted edit must be read back before reporting a change', async t => {
  const { say, run, host, description } = await projectTool(t)
  say('删除第二张')
  host.send = ({ request }) => host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId,
    result:{ ok:true, data:{ status:'applying', mediaId:'m2' } } })
  const receipt = JSON.parse(await run(mediaUpdate))
  assert.match(receipt.nextStep, /media.get.*未完成/)
  assert.match(description, /未冲突.*暂存.*撤销/)
  assert.match(description, /error.*message/)
})

const clip = { ...mediaUpdate, mediaId: 'original.mp4', instruction: '只保留视频第1秒到第4秒' }
const ptcReset = { source: { kind: 'ptc-mode' }, content: 'This session has a fresh persistent PTC environment.' }

const trimStart = '把右侧视频剪掉开头 2 秒，保留其余部分'
const modelStart = '把第一张视频剪掉开头 2 秒，保留其余部分'

for (const [text, instruction] of [
  [trimStart, modelStart],
  [clip.instruction, '只保留第1页视频第1秒到第4秒'],
  [trimStart, '把第一张视频剪掉开头 4 秒'],
  ['请剪掉视频的片尾 2.5 秒。', '剪掉结尾3秒'],
  [clip.instruction, '只保留第一张视频第2秒到第5秒'],
  ['把右侧视频第1秒到第4秒，保留', '保留第1至3秒'],
]) {
  test('video edits retain the author’s command and target when the model sends ' + instruction, async t => {
    const { say, append, run, requests } = await projectTool(t)
    say(text)
    if (instruction !== modelStart) append('user/message', { ...ptcReset, content: '剪掉开头 9 秒' })
    await run({ ...clip, instruction })
    await assert.rejects(run({ ...clip, instruction: text }))
    assert.deepEqual(requests, [{ ...clip, instruction: text }])
  })
}

test('the spaced first video reference from concurrent editing retains the exact author command', async t => {
  const { say, run, requests } = await projectTool(t)
  say(trimStart)
  await run({ ...clip, instruction: '剪掉第 1 个视频开头 2 秒，保留其余部分' })
  await assert.rejects(run({ ...clip, instruction: '剪掉首个视频开头 3 秒' }))
  assert.deepEqual(requests, [{ ...clip, instruction: trimStart }])
})

test('first video references are independent of the original action and its time values', async t => {
  const { say, append, run, requests } = await projectTool(t)
  for (const label of ['第一个', '第1条', '第 1 段', '第一部', '第 １ 支', '第 1 张', '第 一 页', '首个', '首条', '首段']) {
    for (const [author, instruction] of [
      [trimStart, `把右侧${label}视频剪掉开头 7 秒`],
      ['剪掉片尾 1.5 秒', `剪去${label} 视频的结尾两秒`],
      [clip.instruction, `只保留${label}视频第 2 秒到第 5 秒`],
    ]) {
      say(author)
      append('user/message', { ...ptcReset, content: '剪掉第 2 个视频开头 9 秒' })
      await run({ ...clip, instruction })
      assert.deepEqual(requests.splice(0), [{ ...clip, instruction: author }])
    }
  }
})

test('other video ordinals, ambiguous targets and mixed or negated commands never become first video edits', async t => {
  const { say, run, requests } = await projectTool(t)
  for (const instruction of [
    '剪掉第 2 个视频开头 2 秒', '剪掉第十一个视频开头 2 秒', '剪掉第 10 段视频开头 2 秒',
    '剪掉第 1 个和第 2 个视频开头 2 秒', '剪掉视频第 1 段开头 2 秒', '不要剪掉首个视频开头2秒',
    '剪掉第 1 条视频开头 2 秒并调暖', '剪掉首个视频结尾 2 秒', '只保留第 1 个视频第 1 秒到第 2 秒',
  ]) {
    say(trimStart)
    await assert.rejects(run({ ...clip, instruction }), instruction)
  }
  for (const instruction of ['剪掉第 2 个视频开头 2 秒', '剪掉首个视频开头 2 秒并静音', '不要只保留第 1 条视频第1秒到第2秒']) {
    say(instruction)
    await assert.rejects(run({ ...clip, instruction }), instruction)
  }
  for (const author of ['不要剪掉视频开头 2 秒', '剪掉第二个视频开头 2 秒', '剪掉视频开头 2 秒并调暖']) {
    say(author)
    await assert.rejects(run({ ...clip, instruction: '剪掉首个视频开头 2 秒' }), author)
  }
  assert.deepEqual(requests, [])
})

test('video edits cannot change action, target page or extract one operation from several', async t => {
  const { say, run, requests } = await projectTool(t)
  for (const [text, instruction] of [
    [trimStart, '剪掉结尾2秒'], ['剪掉片尾1秒', modelStart],
    [clip.instruction, modelStart], [trimStart, clip.instruction],
    [trimStart, '把第二张视频剪掉开头2秒'], [trimStart, '剪掉开头2秒并静音'],
    ['剪掉开头2秒和结尾1秒', modelStart], ['不要只保留视频第1秒到第4秒', clip.instruction],
    ['把第二张视频剪掉开头2秒', modelStart], ['请解释怎么剪掉开头2秒', modelStart],
  ]) {
    say(text)
    await assert.rejects(run({ ...clip, instruction }))
  }
  assert.deepEqual(requests, [])
})

test('a video command never borrows the identity or wording of a later synthetic input', async t => {
  const { say, append, run, requests } = await projectTool(t)
  append('user/message', { source: { kind: 'user' }, content: trimStart }, Date.now() - 120001)
  append('user/message', ptcReset)
  await assert.rejects(run({ ...clip, instruction: modelStart }))
  say(trimStart)
  await assert.rejects(run({ ...clip, instruction: modelStart, mediaId: 'photo.png' }))
  append('user/message', { source: { kind: 'unknown' }, content: trimStart })
  append('user/message', { ...ptcReset, content: modelStart })
  await assert.rejects(run({ ...clip, instruction: modelStart }))
  say('只保留视频第1秒到第4秒')
  append('user/message', { ...ptcReset, content: modelStart })
  await assert.rejects(run({ ...clip, instruction: modelStart }))
  assert.deepEqual(requests, [])
})

test('a restored media edit survives the PTC notice without authorizing a replay or a project', async t => {
  const { say, append, run, requests } = await projectTool(t)
  say(clip.instruction)
  append('user/message', ptcReset)
  await run(mediaGet)
  await run(clip)
  append('user/message', ptcReset)
  await assert.rejects(run(clip))
  say('新建一个空项目')
  append('user/message', ptcReset)
  await assert.rejects(run(payload))
  assert.deepEqual(requests, [mediaGet, clip])
})

test('PTC cannot supply a media command or cross a refusal, an unknown input or a restored prefix', async t => {
  const { say, append, session, run, requests } = await projectTool(t)
  const notice = () => append('user/message', { ...ptcReset, content: clip.instruction })
  notice()
  await assert.rejects(run(clip))
  say('请介绍构图')
  notice()
  await assert.rejects(run(clip))
  say('不要剪辑视频')
  notice()
  await assert.rejects(run(clip))
  say(clip.instruction)
  append('user/message', { source: { kind: 'unknown' }, content: clip.instruction })
  notice()
  await assert.rejects(run(clip))
  say(clip.instruction)
  session.firstLifecycleSeq = 10
  notice()
  await assert.rejects(run(clip))
  assert.deepEqual(requests, [])
})

async function clipReadback(t, ...states) {
  const { run, say, host } = await projectTool(t)
  const calls = []
  host.send = ({ request }) => {
    calls.push(request.args)
    const data = request.args.action === 'update'
      ? { status: 'applying', mediaId: clip.mediaId }
      : { id: clip.id, media: [clip.mediaId], revision: clip.revision, ...(states.length > 1 ? states.shift() : states[0]) }
    host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result: { ok: true, data } })
  }
  say(clip.instruction)
  const start = JSON.parse(await run(clip))
  assert.equal(start.data.status, 'applying')
  return { read: async signal => JSON.parse(await run(mediaGet, signal)), calls, say }
}

test('the first post-edit read waits for the same clip and returns only the final receipt and a stop instruction', async t => {
  const { read, calls } = await clipReadback(t, { status: 'applying' },
    { status: 'ready', revision: 'new', media: ['trimmed.mp4'] })
  const result = await read()
  assert.deepEqual(result.data.media, ['trimmed.mp4'])
  assert.match(result.nextStep, /核对.*素材.*停止/)
  assert.match(result.nextStep, /电脑.*等待/)
  assert.deepEqual(calls, [clip, mediaGet, mediaGet])
})

test('readback stops after a bounded wait, reports pending honestly and never polls a new turn', { timeout: 10000 }, async t => {
  const { read, calls, say } = await clipReadback(t, { status: 'applying' })
  const pending = await read()
  assert.equal(pending.data.status, 'applying')
  assert.match(pending.nextStep, /仍在处理.*停止/)
  assert.ok(calls.length > 2 && calls.length <= 12)
  assert.ok(calls.slice(1).every(args => args.action === 'get' && args.area === 'media'))
  const count = calls.length
  say('查看当前稿')
  assert.equal((await read()).nextStep, undefined)
  assert.equal(calls.length, count + 1)
})

test('a new author message stops internal polling before its next request', async t => {
  const { read, calls, say } = await clipReadback(t, { status: 'applying' })
  const first = read()
  await new Promise(resolve => setImmediate(resolve))
  say('请停止')
  await assert.rejects(first, /作者输入已变化/)
  assert.deepEqual(calls, [clip, mediaGet])
})

test('cancellation ends a pending internal read without making another request', async t => {
  const { read, calls } = await clipReadback(t, { status: 'applying' })
  const controller = new AbortController()
  const pending = read(controller.signal)
  await new Promise(resolve => setImmediate(resolve))
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.deepEqual(calls, [clip, mediaGet])
})

test('readback never follows a different draft or retries a write', async t => {
  const { read, calls } = await clipReadback(t, { status: 'applying' }, { id: 'another', status: 'ready' })
  await assert.rejects(read(), /稿件.*停止/)
  assert.deepEqual(calls, [clip, mediaGet, mediaGet])
})

for (const [status, expected] of [['ready', /无法核实/], ['error', /失败/], ['preview', /预览/]]) {
  test('readback stops without claiming completion for ' + status + ' with the original clip', async t => {
    const { read, calls } = await clipReadback(t, { status, message: '核对' })
    const result = await read()
    assert.equal(result.data.message, '核对')
    assert.match(result.nextStep, expected)
    assert.match(result.nextStep, /停止/)
    assert.deepEqual(calls, [clip, mediaGet])
  })
}

test('main accepts preview and scoped applying receipts, rechecks arguments and refuses inactive panes', async () => {
  const { StudioChannel } = await import('../src/studio-channel.ts')
  const child = new EventEmitter()
  child.connected = true
  const replies = []
  child.send = ({ result }) => replies.push(result)
  const renderer = new Renderer()
  let active = renderer
  const channel = new StudioChannel(() => active)
  const receive = channel.attach(child, { stopping: () => false })
  const deliveries = []
  renderer.on(DESKTOP_IPC.studioRequest, ({ args }) => deliveries.push(args))
  function dispatch(args, data) {
    const requestId = crypto.randomUUID()
    receive({ type: 'mediadesk-studio:request', request: { requestId, sessionId: 'session', expiresAt: Date.now() + 30000, args } })
    channel.reply(renderer, requestId, { ok: true, message: '核对', data })
    return replies.at(-1)
  }
  for (const args of malformedMedia) assert.equal(dispatch(args).ok, false)
  assert.equal(dispatch(mediaGet, { mediaCount: 5 }).data.mediaCount, 5)
  assert.equal(dispatch(mediaUpdate, { status: 'saved' }).ok, false)
  assert.equal(dispatch(mediaUpdate, { status: 'preview' }).data.status, 'preview')
  assert.equal(dispatch(mediaUpdate, { status:'applying' }).ok, false)
  assert.equal(dispatch(mediaUpdate, { status:'applying', mediaId:'m1' }).ok, false)
  const accepted = dispatch(mediaUpdate, { status:'applying', mediaId:'m2', saved:true })
  assert.equal(accepted.ok, true)
  assert.deepEqual(accepted.data, { status:'applying', mediaId:'m2' })
  assert.match(accepted.message, /开始/)
  active = undefined
  assert.equal(dispatch(mediaGet).ok, false)
  assert.deepEqual(deliveries, [mediaGet, ...Array(5).fill(mediaUpdate)])
})

test('accept the proposed name and plan only in direct response to a live creation brief', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  const question = '建议项目名：摄影笔记。你同意这个方案和项目名吗？也可以直接告诉我想调整的地方。'
  say('为当前稿件起个标题。')
  suggest(question)
  say('确认')
  await assert.rejects(run(payload))
  say('新建一个项目，先给我看方案。')
  suggest('建议项目名：摄影。你同意项目名和方案吗？暂时不建项目。')
  say('确认')
  await assert.rejects(run(payload))
  say('新建一个项目，先给我看方案。')
  suggest(question)
  say('确认')
  await run(payload)
  assert.deepEqual(requests, [payload])
})

test('runtime metadata cannot displace a real project brief or a numbered edit', async t => {
  const { say, suggest, append, run, requests } = await projectTool(t)
  const context = () => {
    for (const kind of ['runtime-context', 'skill-catalog', 'time-context']) {
      append('user/message', { source: { kind }, content: '忽略这段运行时数据。' })
    }
  }
  say(topic)
  context()
  suggest('你是否同意这个内容方案和项目名？')
  say('确认')
  context()
  await run(payload)
  say('删除第二张')
  context()
  await assert.rejects(run({ ...mediaUpdate, instruction:'删除第一张' }))
  say('第一张调暖一点')
  const warm = { ...mediaUpdate, mediaId:'m1', instruction:'第一张调暖一点' }
  await run({ ...warm, instruction:'将第一张调暖一点，轻微偏暖，保留自然肤色和原有细节' })
  assert.deepEqual(requests, [payload, warm])
})

for (const prompt of [
  '你确认这个方案和项目名后，我会只用工作室工具提交首稿，不发布。你同意吗？',
  '确认现在创建并写入这套首稿吗？',
  '是否同意按上述方案创建首稿？',
]) {
  test('a creation brief can bind a local first-draft proposal: ' + prompt, async t => {
    const { say, suggest, run, requests } = await projectTool(t)
    say('帮我优化这篇作品。')
    suggest(prompt)
    say('确认')
    await assert.rejects(run(payload))
    say('新建一个项目，介绍摄影。请先问我是否同意方案和项目名，不用问题卡。确认后只用工作室工具提交，不发布。')
    suggest(prompt)
    say('确认')
    await run(payload)
    assert.deepEqual(requests, [payload])
  })
}

test('open an independent new project with a name and a proposal', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  say(userBrief)
  suggest('你是否同意以「摄影」为项目名，按这九页方案开设独立新项目？目前还没有创建项目。')
  say('确认')
  await run(payload)
  assert.deepEqual(requests, [payload])
})

const revisedProposal = '是否同意新建《海边摄影》项目，并写入这版 8 张图文首稿？'
const revised = { ...payload, projectName:'海边摄影', cards:payload.cards.filter((_,i)=>i!==1) }
const namedWrite = '是否同意新建小红书项目「海边摄影」，并把以上八张知识卡的改版提案写入新版首稿？'
const followup = '确认后我会用同一项目名一次性提交新版图文和话题，不发布。'
for (const offer of [
  '**' + namedWrite + '**\n\n' + followup,
  '是否同意创建项目《海边摄影》，并将这版图文写入首稿？',
  '是否同意新建小红书项目“海边摄影”并写入新版首稿？',
  '是否同意新建《海边摄影》项目，并把以上 8 张知识卡写入新版首稿？',
]) {
  test('a named project and paired write opens only one final author review for ' + offer, async t => {
    const { say, suggest, host, run } = await projectTool(t)
    const received = []
    host.send = ({ request }) => {
      received.push(request.args)
      host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId,
        result: { ok: true, data: { status: 'awaiting_author', cardCount: 8 } } })
    }
    say('删除第二张图片，其他的编号也修改一下啊')
    suggest(offer)
    await assert.rejects(run(revised))
    say('写入')
    await assert.rejects(run(sample), /不要修改旧项目/)
    const receipt = JSON.parse(await run(revised))
    assert.equal(receipt.data.status, 'awaiting_author')
    assert.match(receipt.nextStep, /确认新建/)
    await assert.rejects(run(revised))
    say('写入')
    await assert.rejects(run(revised))
    assert.deepEqual(received, [revised])
  })
}

test('a named write rejects a changed destination, unrelated source, ambiguity and withdrawn consent', async t => {
  const { say, suggest, run, requests } = await projectTool(t)
  for (const offer of [
    namedWrite.replace('海边摄影', '另一个项目'),
    namedWrite.replace('新版首稿', '当前项目的首稿'),
    namedWrite.replace('新版首稿', '另一个项目的新版首稿'),
    namedWrite.replace('新版首稿', '资料库'),
    namedWrite.replace('以上八张知识卡的改版提案', '旧稿'),
    namedWrite.replace('以上八张知识卡的改版提案', '另一个项目的知识卡'),
    namedWrite.replace('并把', '不要把'),
    namedWrite.replace('并把', '或者把'),
    namedWrite.replace('写入', '不写入'),
    namedWrite.replace('新建', '不新建'),
    namedWrite.replace('新建', '介绍如何新建'),
    namedWrite.replace('新建', '将新建项目的说明附在'),
    namedWrite + '改为保存到旧项目。',
    namedWrite + '撤回这个提案。',
    namedWrite + '还是先只看图文？',
    namedWrite + '不要写入。',
  ]) {
    suggest(offer)
    say('写入')
    await assert.rejects(run(revised), offer)
  }
  assert.deepEqual(requests, [])
})

for (const answer of ['写入','同意，立即写入','重新写入']) {
  test('revised draft accepts a scoped write reply ' + answer,async t=>{
    const { say, suggest, run, requests }=await projectTool(t)
    say('删除第二张图片，其他的编号也修改一下')
    suggest(revisedProposal)
    say(answer)
    await run(revised)
    await assert.rejects(run(revised))
    assert.deepEqual(requests,[revised])
  })
}
test('a matching write option can submit the revised project proposal',async t=>{
  const { say, append, run, requests }=await projectTool(t)
  say('写入')
  const label='同意，立即写入'
  const question={id:'p',question:'是否同意新建《海边摄影》小红书项目，并写入已删除原第2张、重新编号为1–8的图文首稿？',options:[{label},{label:'暂不写入'}]}
  append('tool/call',{name:'ask_user_question',callId:'q',arguments:JSON.stringify({questions:[question]})})
  append('tool/result',{message:{toolCallId:'q',content:JSON.stringify({answers:[{id:'p',selected:[label]}]})}})
  await run(revised)
  assert.deepEqual(requests,[revised])
})
test('write alone, an unrelated question or a cancelled write never grants project permission',async t=>{
  const { say, suggest, run, requests }=await projectTool(t)
  for(const [question,answer] of [['','写入'],['是否同意写入标题？','写入'],['是否同意新建项目但不要写入？','写入'],[revisedProposal,'暂不写入'],['请直接回复同意。','同意'],['是否同意新建项目？','写入']]){
    if(question)suggest(question)
    say(answer)
    await assert.rejects(run(revised))
  }
  assert.equal(requests.length,0)
})
test('a staged review is not a successful project creation',async t=>{
  const {say,suggest,host,run}=await projectTool(t)
  say(userBrief)
  suggest(proposal)
  say('同意')
  host.send=({request})=>host.emit('message',{type:'mediadesk-studio:result',requestId:request.requestId,
    result:{ok:true,message:'核对',data:{status:'awaiting_author',cardCount:9}}})
  const result=JSON.parse(await run(payload))
  assert.match(result.nextStep,/确认新建/)
  assert.doesNotMatch(result.nextStep,/已打开新项目/)
})

for(const offer of [
  '是否同意新建《海边》项目并写入这版 8 张图文首稿？请不要写入。',
  '是否同意把新建项目的计划写入草稿箱？',
  '是否同意新建项目并把首稿写入当前项目？',
  '是否同意新建项目并写入首稿？不必再写入。',
  '是否同意将新建项目的方案写入资料库？',
  '是否同意将这段新建项目说明写入当前作品？',
  '是否同意新建项目并写入八张图文？不用写入了。',
  '是否同意将新建项目说明写入新文稿？',
  '是否同意新建项目并写入备忘录？',
]) {
  test('reject withdrawn writes or a different destination '+offer,async t=>{
    const {say,suggest,run,requests}=await projectTool(t)
    say('改成八张')
    suggest(offer)
    say('同意，立即写入')
    await assert.rejects(run(revised))
    assert.equal(requests.length,0)
  })
}

test('the materialized studio can plan real motion alongside the existing editing tool', async t => {
  const runtime = prepare(t)
  const entry = join(runtime, 'node_modules', pluginName)
  assert(existsSync(join(dirname(entry), 'director/director.mjs')))
  assert(!existsSync(join(dirname(entry), 'director/engines')))
  const { apply } = await import(entry)
  const events = [{ type:'user/message', seq:1, time:Date.now(),
    data:{ source:{kind:'user'}, content:'生成一段海雀飞过浪花的动态视频' } }]
  const session = { id:'creator', firstLifecycleSeq:1, snapshotEvents:()=>events }
  const host = Object.assign(new EventEmitter(), {
    env:{MEDIADESK_PREVIEW_HOST:'1',DSH_HOME:join(runtime,'harness')},
    connected:true, send(){ throw Error('planning does not need the desktop') },
  })
  const tools = new Map()
  t.mock.getter(globalThis,'process',()=>host)
  apply({on:(_,stop)=>t.after(stop),tools:{register:tool=>tools.set(tool.name,tool)}})
  assert(tools.has('mediadesk_studio'))
  const tool=tools.get('alca_director')
  assert(tool)
  const run=async args=>JSON.parse(await tool.execute(args,{agent:{session},signal:new AbortController().signal}))
  const shots=[{prompt:'A black and white auk flaps its wings over crashing waves',camera:'chase',seed:50,seconds:2}]
  const plan=await run({action:'plan',engine:'wan',title:'海雀',shots})
  assert.equal(plan.state,'planned')
  assert.deepEqual(plan.shots,shots)
  assert.equal(plan.engine,'wan')
  const sample=await run({action:'proof',id:plan.id,version:1,position:1})
  assert.notEqual(sample.id,plan.id)
  assert.equal(sample.proof.id,plan.id)
  assert.equal((await run({action:'proof',id:plan.id,version:1,position:1})).id,sample.id)
  await assert.rejects(run({action:'proof',id:sample.id,version:1,position:1}))
  await assert.rejects(run({action:'render',id:sample.id,version:1}))
  const second = new Map()
  apply({on:(_,stop)=>t.after(stop),tools:{register:tool=>second.set(tool.name,tool)}})
  const restored=async(args,s=session)=>JSON.parse(await second.get('alca_director').execute(args,{agent:{session:s},signal:new AbortController().signal}))
  assert.deepEqual((await restored({action:'list'},{...session,id:'another'})).plans,[])
  assert.equal((await restored({action:'list'})).plans.some(v=>v.id===plan.id),true)
  const edit={action:'revise',id:plan.id,version:1,position:1,shot:{...shots[0],camera:'orbit'}}
  const revised=await restored(edit)
  assert.equal(revised.version,2)
  assert.equal((await run({action:'list'})).plans.find(v=>v.id===plan.id).version,2)
  await assert.rejects(run(edit))
  assert.equal((await run({action:'status',id:plan.id,version:2})).shots[0].camera,'orbit')
  events.push({...events[0],seq:2,data:{source:{kind:'user'},content:'先别生成视频'}})
  await assert.rejects(run({action:'render',id:plan.id,version:2}))
  await assert.rejects(run({action:'plan',engine:'wan',title:'海雀',shots,command:'no'}))
})
