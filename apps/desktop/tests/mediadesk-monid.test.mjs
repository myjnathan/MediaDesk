import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Store } from '../scripts/operations/src/store.js'
import { prepareImport, importAccountRoute } from '../scripts/operations/src/host.js'
import { createMonidRunner } from '../scripts/operations/src/monid.js'

test('only the verified bundled Node runner can execute a fixed CLI request', async () => {
  const file = '/fixture/node_modules/@monid-ai/cli/dist/index.js'
  const invoked = []
  const exec = (node, args, opts, done) => {
    invoked.push({ node, args, opts })
    done(null, '{"balance":{"value":1.2}}')
  }
  const locate = async () => file
  const run = createMonidRunner(exec, locate)
  assert.equal(invoked.length, 0)
  assert.equal((await run(['balance', '-j'])).balance.value, 1.2)
  assert.deepEqual(invoked[0].args, [file, 'balance', '-j'])
  assert.equal(invoked[0].node, process.execPath)
  assert.equal(invoked[0].opts.shell, false)
  assert.equal(invoked[0].opts.cwd, '/')
  assert.equal(invoked[0].opts.env.NODE_OPTIONS, undefined)
  assert.equal(invoked[0].opts.env.MONID_API_KEY, undefined)
  assert.ok(invoked[0].opts.maxBuffer <= 16 * 1024 * 1024)
  assert.equal(await createMonidRunner(exec, async () => null)(['balance', '-j']), null)
  assert.equal(invoked.length, 1)
})

test('a checked account and one explicit confirmation allow a single mocked import', async t => {
  const path = mkdtempSync(join(tmpdir(), 'operations-connector-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  const store = new Store(path)
  const calls = []
  const desk = {
    monid: async args => {
      calls.push(args)
      if (args[0] === 'balance') return { balance: { value: 5 } }
      assert.equal(args[0], 'run')
      assert.equal(args[4], '/api/v1/twitter/web/fetch_user_post_tweet')
      assert.deepEqual(JSON.parse(args[6]), { screen_name: 'sample' })
      return { status: 'COMPLETED', cost: { value: 0.001 }, output: {
        user: { name: '测试稿', profile: 'sample' },
        timeline: [{ tweet_id: '101', text: '藻类的颜色', views: 131, favorites: 7 }],
      } }
    },
  }
  const form = { text: 'https://x.com/sample', own: true }
  await assert.rejects(prepareImport(store, desk, { ...form, own: false }), { status: 403 })
  await assert.rejects(importAccountRoute({}, store, desk, { acceptCharge: true }), { status: 403 })
  assert.equal(calls.length, 0)
  const checked = await prepareImport(store, desk, form)
  assert.equal(checked.platform, 'X')
  assert.equal(checked.calls, 1)
  assert.deepEqual(calls, [['balance', '-j']])
  const confirm = { ...form, ticket: checked.ticket, acceptCharge: true }
  await assert.rejects(importAccountRoute({}, store, desk, { ...confirm, acceptCharge: false }), { status: 403 })
  await assert.rejects(importAccountRoute({}, store, desk, { ...confirm, accountId: 'other' }), { status: 403 })
  assert.equal(calls.length, 1)
  const imported = await importAccountRoute({}, store, desk, confirm)
  assert.equal(imported.state.items[0].body, '藻类的颜色')
  assert.equal(imported.state.metrics[0].views, 131)
  assert.equal(imported.styleName, null)
  await assert.rejects(importAccountRoute({}, store, desk, confirm), { status: 403 })
  assert.equal(calls.length, 2)
})

test('missing CLI or absent authorization never returns a confirmation ticket', async t => {
  const path = mkdtempSync(join(tmpdir(), 'operations-connector-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  const store = new Store(path)
  for (const value of [null, { error: { code: 'AUTH_FAILED', message: 'private' } }]) {
    const checked = await prepareImport(store, { monid: async () => value }, { own: true, text: 'https://x.com/sample' })
    assert.equal(checked.ticket, undefined)
    assert.doesNotMatch(JSON.stringify(checked), /private/)
  }
})

test('a reassigned post keeps its owner and prior observation when the original author reimports', async () => {
  const { importPosts } = await import('../scripts/operations/src/monid.js')
  const state = { accounts: [], items: [], metrics: [] }
  const data = {
    account: { platform: '抖音', id: 'a', url: 'https://www.douyin.com/user/a' },
    posts: [{ id: 'p', title: '旅途', body: '第一站', views: 10 }], profile: { nickname: '行走' },
    now: '2026-01-01T08:00:00Z',
  }
  const source = importPosts(state, data)
  state.accounts.push({ id: 'b', platform: '抖音' })
  state.items[0].accountId = 'b'
  state.items[0].body = '作者编辑'
  const update = importPosts(state, { ...data, now: '2026-01-02T08:00:00Z' })
  assert.equal(update.added, 0)
  assert.equal(state.items.length, 1)
  assert.equal(state.items[0].body, '作者编辑')
  assert.deepEqual(state.metrics.map(entry => entry.accountId), [source.accountId, 'b'])
})
