/** Offline first-draft intent tests using the same staged transport fixture as the Studio tool tests. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const root = resolve(import.meta.dirname, '../../..')
const cards = ['留白\n先看光线', '线条\n再看构图', '色彩\n最后看情绪', '节奏\n停在快门之前']
const draft = { area: 'creation', action: 'create', channel: '小红书', title: '摄影留白', body: '一组本地图文。', tags: '#摄影', cards }
const target = '请通过 mediadesk_studio 生成小红书4张图文卡到右侧，仅在本地。禁止操作其他工具、访问平台或发布。'
const page = () => 'MediaDesk-' + randomUUID() + '.png'

async function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'alca-photo-intent-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  mkdirSync(join(folder, 'node_modules/@deepseek-ai'), { recursive: true })
  symlinkSync(join(root, 'packages/core/tools'), join(folder, 'node_modules/@deepseek-ai/dsh-tools'), 'dir')
  const path = join(folder, 'studio.mjs')
  copyFileSync(join(import.meta.dirname, '../scripts/mediadesk-studio.mjs'), path)
  const { apply } = await import(path)
  const events = [{ type: 'turn/start', seq: 1, time: Date.now() }]
  const sent = []
  const files = cards.map(page)
  let view = { id: 'work', draftKey: 'draft-key', channel: '小红书', source: 'draft', sample: false,
    revision: 'rev', status: 'ready', media: [page()] }
  let staged
  let readTags
  const host = Object.assign(new EventEmitter(), { env: { MEDIADESK_PREVIEW_HOST: '1' }, connected: true })
  host.send = ({ request }) => {
    const args = request.args
    sent.push(args)
    let data
    if (args.area === 'media' && args.action === 'get') data = view
    else if (args.area === 'creation' && args.action === 'create') {
      staged = { ...args, status: 'staged', id: 'draft-next', media: files.slice() }
      view = { id: staged.id, draftKey: 'next-key', channel: staged.channel, source: 'draft', sample: false,
        revision: 'next', status: 'ready', title: staged.title, body: staged.body, tags: staged.tags ?? '', media: files.slice() }
      data = { status: 'staged', id: staged.id, media: files.slice() }
    } else if (args.area === 'creation' && args.action === 'get') {
      data = { ...view, status: 'ready', source: 'draft', active: true, id: staged?.id ?? view.id,
        channel: staged?.channel ?? view.channel, title: staged?.title ?? view.title ?? '',
        body: staged?.body ?? view.body ?? '', tags: readTags ?? staged?.tags ?? view.tags ?? '', media: files.slice() }
    } else data = { status: 'ready' }
    host.emit('message', { type: 'mediadesk-studio:result', requestId: request.requestId, result: { ok: true, data } })
  }
  const session = { id: 'one', snapshotEvents: () => events }
  let tool
  const mock = t.mock.getter(globalThis, 'process', () => host)
  apply({ on: (_, stop) => t.after(stop), tools: { register: value => { tool = value } } })
  mock.mock.restore()
  return {
    sent, events, files,
    setReadTags(value) { readTags = value },
    say(content, time = Date.now()) {
      const event = { type: 'user/message', seq: events.length + 1, time, data: { source: { kind: 'user' }, content } }
      events.push(event)
      return event
    },
    async run(args = draft, signal = new AbortController().signal) {
      const swap = t.mock.getter(globalThis, 'process', () => host)
      try { return JSON.parse(await tool.execute(args, { agent: { session }, signal })) }
      finally { swap.mock.restore() }
    },
  }
}

test('the explicit tool prefix and local-only restriction stage one draft and read it back', async t => {
  const { say, run, sent, files } = await fixture(t)
  say(target)
  const result = await run()
  assert.deepEqual(result.data, { status: 'staged', id: 'draft-next', channel: '小红书', title: draft.title,
    source: 'draft', mediaCount: 4, media: files })
  assert.match(result.message, /已核实右侧独立暂存稿和 4 张配图，可撤销。尚未保存版本或发布。/u)
  assert.deepEqual(sent, [
    { area: 'media', action: 'get' },
    draft,
    { area: 'media', action: 'get' },
    { area: 'creation', action: 'get', id: 'draft-next' },
  ])
  await assert.rejects(run(), /这轮已经处理过/u)
  assert.equal(sent.length, 4)
})

test('the long first-draft instruction sends normalized topics and reads back the same value', async t => {
  const { say, run, sent } = await fixture(t)
  say(target)
  const request = { ...draft, tags: '摄影、构图' }
  const result = await run(request)
  assert.equal(result.data.status, 'staged')
  assert.deepEqual(sent, [
    { area: 'media', action: 'get' },
    { ...draft, tags: '#摄影 #构图' },
    { area: 'media', action: 'get' },
    { area: 'creation', action: 'get', id: 'draft-next' },
  ])
  assert.equal(request.tags, '摄影、构图')
})

test('readback must match the normalized topics that were sent', async t => {
  const { say, run, sent, setReadTags } = await fixture(t)
  setReadTags('摄影、构图')
  say(target)
  const request = { ...draft, tags: '摄影、构图' }
  await assert.rejects(run(request), /未能核对右侧暂存结果/u)
  assert.equal(sent.find(args => args.area === 'creation' && args.action === 'create').tags, '#摄影 #构图')
  assert.equal(request.tags, '摄影、构图')
})

test('simple word and explicit topic lists normalize for 小红书 first drafts', async t => {
  const cases = [
    ['摄影、构图', '#摄影 #构图'],
    ['摄影，构图', '#摄影 #构图'],
    ['摄影, 构图', '#摄影 #构图'],
    ['摄影；构图', '#摄影 #构图'],
    ['摄影;构图', '#摄影 #构图'],
    ['摄影', '#摄影'],
    ['摄影构图', '#摄影构图'],
    ['#摄影', '#摄影'],
    ['#摄影 #构图', '#摄影 #构图'],
    ['#摄影、#构图', '#摄影 #构图'],
    ['Vlog、vlog、Vlog', '#Vlog #vlog #Vlog'],
    ['摄影、摄影', '#摄影 #摄影'],
    [' 摄影 、 构图 ', '#摄影 #构图'],
  ]
  for (const [tags, expected] of cases) {
    await t.test(tags, async t => {
      const { say, run, sent } = await fixture(t)
      say('作者确认写入暂存稿。')
      const args = { ...draft, tags }
      await run(args)
      assert.equal(sent.find(item => item.area === 'creation' && item.action === 'create').tags, expected)
      assert.equal(args.tags, tags)
    })
  }
})

test('ambiguous, punctuated, linked, emoji and empty topics stay verbatim', async t => {
  const cases = [
    '摄影、构图。', '摄影-构图', '摄影/构图', 'https://example.com/摄影', '摄影📷、构图',
    'street photography、构图', '摄影 #构图', '#摄影 构图', 'C++、构图', '摄影、', '摄影、、构图',
    '', '   ',
  ]
  for (const tags of cases) {
    await t.test(JSON.stringify(tags), async t => {
      const { say, run, sent } = await fixture(t)
      say('作者确认写入暂存稿。')
      const args = { ...draft, tags }
      await run(args)
      assert.equal(sent.find(item => item.area === 'creation' && item.action === 'create').tags, tags)
      assert.equal(args.tags, tags)
    })
  }
  await t.test('absent', async t => {
    const { say, run, sent } = await fixture(t)
    say('作者确认写入暂存稿。')
    const { tags, ...args } = draft
    await run(args)
    const create = sent.find(item => item.area === 'creation' && item.action === 'create')
    assert.equal(Object.hasOwn(create, 'tags'), false)
    assert.equal(Object.hasOwn(args, 'tags'), false)
  })
})

test('only 小红书 and 抖音 first drafts normalize; other channels and updates stay verbatim', async t => {
  for (const channel of ['小红书', '抖音']) {
    await t.test(channel + ' works first draft', async t => {
      const { say, run, sent } = await fixture(t)
      say('作者确认写入作品。')
      const args = { area: 'works', action: 'create', channel, title: draft.title, body: draft.body, tags: '摄影、构图', cards }
      await run(args)
      assert.deepEqual(sent.at(-1), { ...args, tags: '#摄影 #构图' })
      assert.equal(args.tags, '摄影、构图')
      assert.equal(args.body, draft.body)
    })
    await t.test(channel + ' project first draft', async t => {
      const { say, run, sent } = await fixture(t)
      say('新建一个项目，介绍摄影')
      say('受众是摄影爱好者，项目名叫「摄影留白」。')
      const args = { area: 'projects', action: 'create', projectName: '摄影留白', channel, title: draft.title, body: draft.body, tags: '摄影、构图', cards }
      await run(args)
      assert.deepEqual(sent.at(-1), { ...args, tags: '#摄影 #构图' })
      assert.equal(args.tags, '摄影、构图')
    })
  }
  await t.test('other channel', async t => {
    const { say, run, sent } = await fixture(t)
    say('作者确认写入暂存稿。')
    const args = { ...draft, channel: 'X 英文', tags: '摄影、构图' }
    await run(args)
    assert.equal(sent.find(item => item.area === 'creation' && item.action === 'create').tags, '摄影、构图')
    assert.equal(args.tags, '摄影、构图')
  })
  await t.test('update request', async t => {
    const { run, sent } = await fixture(t)
    const args = { area: 'creation', action: 'update', id: 'draft-next', revision: 'next', tags: '摄影、构图' }
    await run(args)
    assert.equal(sent.at(-1).tags, '摄影、构图')
    assert.equal(args.tags, '摄影、构图')
  })
})

test('the existing plain request and grouped 图文 form keep the same bounded behavior', async t => {
  for (const sentence of [
    '请生成小红书4张图文卡到右侧',
    '请通过 mediadesk_studio 把这组图文写入右侧，仅在本机，不要访问平台或发布。',
  ]) {
    await t.test(sentence, async t => {
      const { say, run, sent } = await fixture(t)
      say(sentence)
      const result = await run()
      assert.equal(result.data.status, 'staged')
      assert.equal(sent.filter(x => x.action === 'create').length, 1)
    })
  }
})

test('online, ambiguous, inquiry, negated, mixed and wait wording never starts first drafting', async t => {
  const { say, run, sent } = await fixture(t)
  const rejected = [
    ['online action', '请生成小红书4张图文卡到右侧并发布到小红书'],
    ['online action after local-only', '请生成小红书4张图文卡到右侧，仅在本地，然后发布。'],
    ['other tool prefix', '请通过其他工具生成小红书4张图文卡到右侧，仅在本地。'],
    ['ambiguous count', '请生成小红书4张左右图文卡到右侧，仅在本地。'],
    ['ambiguous wording', '请生成小红书一些图文卡到右侧，仅在本地。'],
    ['polite inquiry', '请生成小红书4张图文卡到右侧，仅在本地，可以吗？'],
    ['negated generating', '请不要通过 mediadesk_studio 生成小红书4张图文卡到右侧，仅在本地。'],
    ['negated local restriction', '请生成小红书4张图文卡到右侧，不要仅在本地。'],
    ['mixed action', '请生成小红书4张图文卡到右侧并保存版本，仅在本地。'],
    ['mixed tool action', '请通过 mediadesk_studio 生成小红书4张图文卡到右侧，仅在本地，并操作其他工具。'],
    ['do not borrow an earlier prohibition', '请生成小红书4张图文卡到右侧，不要访问平台，发布。'],
    ['positive online clause', '请生成小红书4张图文卡到右侧，仅在本地。禁止操作其他工具、访问平台或发布，并发布。'],
    ['wait instruction', '请生成小红书4张图文卡到右侧，仅在本地，然后等待确认。'],
  ]
  for (const [kind, sentence] of rejected) {
    const before = sent.length
    say(sentence)
    await run().catch(() => undefined)
    assert.equal(sent.slice(before).some(args => args.area === 'media' && args.action === 'get'), false, kind + ': ' + sentence)
  }
})

test('count, channel and freshness checks remain enforced', async t => {
  const { say, run, sent } = await fixture(t)
  say(target)
  await assert.rejects(run({ ...draft, channel: '抖音' }), /请核对作者要求的平台、页数和稿件/u)
  await assert.rejects(run({ ...draft, cards: cards.slice(0, 3) }), /请核对作者要求的平台、页数和稿件/u)
  assert.deepEqual(sent, [])
  say(target, Date.now() - 120001)
  await assert.rejects(run(), /当前请求已结束或会话发生变化/u)
  assert.deepEqual(sent, [])
})

test('expired local-only authorization fails closed without any IPC', async t => {
  const { say, run, sent } = await fixture(t)
  say(target, Date.now() - 120001)
  await assert.rejects(run(), /当前请求已结束或会话发生变化/u)
  assert.deepEqual(sent, [])
})

test('cancelled local-only authorization fails closed without any IPC', async t => {
  const { say, run, sent } = await fixture(t)
  say(target)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(run(draft, controller.signal), /当前请求已结束或会话发生变化/u)
  assert.deepEqual(sent, [])
})

test('very long malformed input is capped and never starts local first drafting', async t => {
  const { say, run, sent } = await fixture(t)
  const malformed = target + '禁止操作其他工具、访问平台或发布。'.repeat(80)
  assert.ok(malformed.length > 512)
  say(malformed)
  await run().catch(() => undefined)
  assert.equal(sent.some(args => args.area === 'media' && args.action === 'get'), false)
})

test('the standalone tool and legacy project handoff agree without touching the saved revision', async t => {
  const { handoffText } = await import('../../../packages/client/ui-layout/src/client/platform-topics.ts')
  const { videoTarget } = await import('../../../packages/client/ui-layout/src/client/EditorHandoff.ts')
  for (const tags of ['摄影、构图', '#摄影、#构图', '123', '摄影 练习', 'C#', '#123', '构图、35mm', '旅行\n摄影', '#摄影  #构图']) {
    const { say, run, sent } = await fixture(t)
    say(target)
    const args = Object.freeze({ ...draft, tags })
    await run(args)
    const staged = sent.find(item => item.area === 'creation' && item.action === 'create')
    const expected = [args.body, staged.tags].join('\n\n')
    assert.equal(handoffText('red',args.body,tags),expected)
    assert.equal(videoTarget('video',args).body,expected)
    assert.equal(args.tags,tags)
  }
})
