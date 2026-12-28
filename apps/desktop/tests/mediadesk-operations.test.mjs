/** The private desktop preview owns the account workspace, with no public listener. */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { stageMuseProfile } from '../scripts/muse-profile.ts'

function stage(t) {
  const root = mkdtempSync(join(tmpdir(), 'operations-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const web = join(root, 'node_modules/@deepseek-ai/dsh-web-app')
  mkdirSync(join(web, 'presets'), { recursive: true })
  const presets = ['standard', 'minimal', 'ptc', 'chat', 'cordis'].map(name => 'presets/' + name + '.patch.yml')
  for (const file of ['cordis.patch.yml', 'package.json', ...presets]) {
    copyFileSync(join(import.meta.dirname, '../../../packages/bundle/web-app', file), join(web, file))
  }
  stageMuseProfile(root)
  const patch = readFileSync(join(web, 'cordis.patch.yml'), 'utf8')
  assert.ok(patch.includes('@deepseek-ai/dsh-web-app/src/operations/host.js'), 'preview must register the account workspace')
  return { root, web }
}

async function session(web, home) {
  const plugin = await import(join(web, 'src/operations/host.js'))
  const disposals = []
  let route
  plugin.apply({
    effect: setup => disposals.push(setup()),
    webServer: { register: spec => { route = spec } },
    get: () => undefined,
  }, { home })
  assert.equal(route.auth, 'required')
  assert.equal(route.path, '/media-desk')
  const call = async (path, body, principal = 'owner') => {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    Object.assign(req, { method: body ? 'POST' : 'GET', url: '/media-desk/' + path, headers: {} })
    let output
    const res = { setHeader() {}, end(data) { output = data } }
    await route.handler(req, res, { principal: { kind: principal } })
    return { status: res.statusCode, ...JSON.parse(output) }
  }
  return { call, dispose: () => disposals.forEach(fn => fn?.()) }
}

test('prepare a local authenticated account workspace and reject unowned requests', async t => {
  const { root, web } = stage(t)
  const first = await session(web, join(root, 'A'))
  t.after(first.dispose)
  assert.equal((await first.call('state', null, 'guest')).status, 403)
  assert.equal((await first.call('settings')).automationAvailable, false)
  assert.equal((await first.call('ops', { ops: [{ op: 'add_account', handle: '山川', platform: '小红书' }] })).status, 200)
  const a = (await first.call('state')).state.accounts.find(row => row.handle === '山川')
  assert(a)
  const created = await first.call('ops', { accountId: a.id, ops: [{ op: 'add_item', kind: 'note', title: '八幅风景', body: '沿湖的八个时刻' }] })
  assert.equal(created.status, 200)
  assert.equal(created.state.items.find(row => row.title === '八幅风景').accountId, a.id)
  const second = await session(web, join(root, 'B'))
  t.after(second.dispose)
  assert.ok(!(await second.call('state')).state.items.some(row => row.title === '八幅风景'))
  const reopened = await session(web, join(root, 'A'))
  t.after(reopened.dispose)
  assert.equal((await reopened.call('state')).state.items.find(row => row.title === '八幅风景').body, '沿湖的八个时刻')
  assert.equal((await reopened.call('monid/import', { accountId: a.id })).status, 403)
})

test('the same preview contains a runnable browser component and its license', async t => {
  const { web } = stage(t)
  assert.match(readFileSync(join(web, 'src/operations/LICENSE'), 'utf8'), /woniuniuniu/)
  const browserSource = readFileSync(join(web, 'src/operations/workbench.mjs'), 'utf8')
  assert.equal(browserSource.includes('DeepSeek Harness'), false)
  assert.equal(browserSource.includes('DSH Skill'), false)
  const { createWorkbench } = await import(join(web, 'src/operations/workbench.mjs'))
  assert.equal(typeof createWorkbench, 'function')
})

test('local revisions, schedule, creator CSV and network consent are separate actions', async t => {
  const { web, root } = stage(t)
  const { call, dispose } = await session(web, join(root, 'offline'))
  t.after(dispose)
  const initial = await call('state')
  assert.equal(initial.state.items.length, 0)
  assert.equal(initial.state.accounts.length, 0)
  assert.ok(initial.state.styles.length)
  writeFileSync(join(root, 'offline/files/u_test.jpg'), 'reference')
  assert.ok((await call('mentions')).contexts.some(row => row.id === 'file:u_test.jpg'))
  const skill = join(root, 'offline/skills/media-desk-voice')
  mkdirSync(skill, { recursive: true })
  writeFileSync(join(skill, 'previous.md'), 'author notes')
  assert.equal((await call('skills/export', {})).status, 400)
  assert.equal(readFileSync(join(skill, 'previous.md'), 'utf8'), 'author notes')
  const accountId = (await call('ops', { ops: [{ op: 'add_account', handle: '江湖', platform: 'X' }] })).state.accounts[0].id
  const mutate = async op => {
    const reply = await call('ops', { ops: [op], accountId })
    assert.equal(reply.status, 200)
    assert.equal(reply.errors?.length ?? 0, 0, reply.errors?.[0])
    return reply
  }
  const { target: id } = (await mutate({ op: 'add_item', platform: 'X', creationFormat: 'article', title: '湖面', body: '蓝天' })).receipts[0]
  const { versionId } = (await mutate({ op: 'save_version', id, name: '初稿' })).receipts[0]
  await mutate({ op: 'save_draft', format: 'article', id, text: '山风' })
  const saved = await mutate({ op: 'restore_version', id, versionId })
  assert.equal(saved.state.items[0].drafts.article.text, '蓝天')
  const scheduledAt = '2030-01-02T10:00:00.000Z'
  assert.equal((await mutate({ op: 'schedule_item', id, scheduledAt })).state.items[0].scheduledAt, scheduledAt)
  const imported = await call('creator', { action: 'file', accountId, text: '作品ID,标题,播放量,点赞\nab,山水,120,9' })
  assert.equal(imported.status, 200)
  assert.equal((await call('state')).state.metrics[0].views, 120)
  for (const [endpoint, action] of [
    ['monid/prepare'], ['monid/import'], ['article-workflow', 'rewrite_selection'], ['creator', 'connect'], ['creator', 'sync'],
    ['capture-url'], ['chat'], ['settings/test'], ['produce'], ['account/refresh'], ['style/extract'],
  ]) {
    assert.equal((await call(endpoint, { id, accountId, action })).status, 403, endpoint)
  }
})

test('mounted account workspace receives the native text and sends it back to the author', async t => {
  const { web, root } = stage(t)
  const { call, dispose } = await session(web, join(root, 'render'))
  t.after(dispose)
  await call('ops', { ops: [{ op: 'add_account', handle: '海风', platform: 'X', url: 'https://x.com/sample' }] })
  const { JSDOM } = await import('jsdom')
  const dom = new JSDOM('<!doctype html><html lang="zh"><body><div id="app"></div></body></html>', { pretendToBeVisual: true })
  dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  dom.window.HTMLElement.prototype.scrollTo = () => {}
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  const requests = []
  const globals = {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: dom.window.requestAnimationFrame, cancelAnimationFrame: dom.window.cancelAnimationFrame,
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    fetch: async (path, init) => {
      assert.match(path, /^\/?media-desk\//)
      requests.push({ path, allowed: init?.headers?.['x-mediadesk-allow'] })
      if (path === '/media-desk/monid/prepare') {
        assert.equal(init.headers['x-mediadesk-allow'], 'yes')
        return Response.json({ ticket: 'simulation', platform: 'X', calls: 1, url: 'https://x.com/sample' })
      }
      if (path === '/media-desk/monid/import') assert.fail('cancel must not trigger a charge')
      const data = await call(path.replace(/^\/?media-desk\//, ''), init?.body ? JSON.parse(init.body) : undefined)
      return Response.json(data, { status: data.status })
    },
  }
  const previous = Object.fromEntries(Object.keys(globals).map(name => [name, globalThis[name]]))
  Object.assign(globalThis, globals)
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { createWorkbench } = await import(join(web, 'src/operations/workbench.mjs'))
  const Desk = createWorkbench(React)
  const renderer = createRoot(document.querySelector('#app'))
  t.after(async () => {
    renderer.unmount()
    await new Promise(resolve => setImmediate(resolve))
    dom.window.close()
    Object.assign(globalThis, previous)
  })
  let returned
  const source = { title: '沙滩', body: '椰树下', tags: '#风景 #海岛', channel: 'X 英文' }
  renderer.render(React.createElement(Desk, { source, onDraft: copy => { returned = copy } }))
  const find = async (label, selector = 'button') => {
    for (let n = 0; n < 100; n++) {
      const found = [...document.querySelectorAll(selector)].find(el => el.textContent.trim() === label || (selector !== 'button' && el.textContent.includes(label)))
      if (found) return found
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.fail(label + ' missing. Buttons ' + [...document.querySelectorAll('button')].map(el => el.textContent).join(' '))
  }
  const open = await find('Monid 导入')
  open.click()
  const cancel = await find('取消')
  assert.match(document.querySelector('[role="dialog"]').textContent, /启用联网与模型/)
  assert.ok(!requests.some(req => req.path.includes('monid')))
  cancel.click()
  const click = async label => {
    const button = await find(label)
    button.click()
    await new Promise(resolve => setTimeout(resolve, 24))
  }
  for (const name of ['海风', '排期', '复盘']) await click(name)
  await click('启用联网与模型')
  await click('本次启用')
  await click('Monid 导入')
  const check = await find('检查连接与账号')
  assert.equal(check.disabled, true)
  document.querySelector('[role="dialog"] input[type="checkbox"]').click()
  await click('检查连接与账号')
  await find('确认本次付费导入')
  assert.match(document.querySelector('[role="dialog"]').textContent, /最多调用 1 次计费接口/)
  await click('取消')
  assert.deepEqual(requests.filter(req => req.path.includes('monid')).map(req => req.path), ['/media-desk/monid/prepare', '/media-desk/monid/cancel'])
  await click('关闭联网与模型')
  const count = requests.length
  for (const name of ['风格', 'X', '内容', '收为灵感']) await click(name)
  const card = await find('沙滩', '[role="button"]')
  card.click()
  const send = await find('带回创作')
  send.click()
  assert.deepEqual(returned, source)
  assert.ok(!requests.slice(count).some(req => req.allowed))
})

test('schedule and undo identify the article title displayed on the calendar', async () => {
  const { applyOps } = await import('../scripts/operations/src/ops.js')
  const item = { id: 'dawn', title:'旧灵感', accountId:null, production:{ title:'晨光', status:'done' } }
  const state = { accounts:[], items:[item] }
  for (const scheduledAt of ['2032-04-17T06:00:00Z', null]) {
    const result = applyOps(state,[{ op:'schedule_item', id:item.id, scheduledAt }])
    assert.deepEqual(result.errors,[])
    assert.match(result.receipts[0].text,/晨光/)
    assert.equal(item.title,'旧灵感')
  }
})
