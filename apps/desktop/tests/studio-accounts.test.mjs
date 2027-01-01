/** No network or real profiles. Exercise the public platform bridge with synthetic native views. */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { createHash } from 'node:crypto'
const sha = b => createHash('sha256').update(b).digest('hex')
function prepared(req, bytes, account = 'default') {
  const { platform, workId, version, title, body, files } = req
  const digest = sha(JSON.stringify([platform, account, workId, version, title, body, files, bytes.map(sha)]))
  return { ...req, binding: { account, digest } }
}

const home = await mkdtemp(join(tmpdir(), 'creator-accounts-'))
after(() => rm(home, { recursive: true, force: true }))
const fixture = new URL('data:text/javascript,' + encodeURIComponent(`
  import {EventEmitter} from 'node:events'
  export const app = {getPath: () => ${JSON.stringify(home)}}, shell = {}, BrowserWindow = class {}
  export const state = { views: [], cleared: [], scripts: [] }
  const profiles = new Map()
  function profile(key) {
    if (!profiles.has(key)) profiles.set(key, {
      key, setPermissionCheckHandler(){},setPermissionRequestHandler(){},setDevicePermissionHandler(){},
      setDisplayMediaRequestHandler(){},on(){},cookies:new EventEmitter(),webRequest:{onBeforeRequest(){}},
      async clearStorageData(){state.cleared.push(key); await state.clear}, async clearCache(){}
    })
    return profiles.get(key)
  }
  export const session = {fromPartition: profile, fromPath: profile}
  export class WebContentsView {
    constructor({webPreferences}) {
      state.views.push(this)
      const wc = this.webContents = Object.assign(new EventEmitter(),{
        session: webPreferences.session, isDestroyed:()=>!!wc.closed,
        close(){wc.closed=true;wc.emit('destroyed')},stop(){wc.stopped=true},
        getURL:()=>wc.url, setWindowOpenHandler(){}, setZoomFactor(){},
        async loadURL(url){wc.url=url; await state.load},
        async executeJavaScriptInIsolatedWorld(world, scripts){state.scripts.push(scripts); return 'unavailable'}
      })
    }
    setVisible(visible){this.visible=visible}
    getVisible(){return this.visible}
    setBorderRadius(){}
    setBounds(){}
  }
`))
const hooks = registerHooks({ resolve(name, context, next) {
  if (name === 'electron') return { shortCircuit: true, url: fixture.href }
  return next(name, context)
} })
const { StudioPlatforms } = await import('../src/studio-platform-windows.ts')
const { state } = await import(fixture.href)
hooks.deregister()
const owner = Object.assign(new EventEmitter(), {
  isDestroyed: () => false, isVisible: () => true,
  getContentBounds: () => ({ width: 1200, height: 900 }),
  contentView: { addChildView() {}, removeChildView() {} },
})
const dock = { id: crypto.randomUUID(), x: 550, y: 110, width: 600, height: 600 }
const dashboard = { op: 'dashboard', platform: 'red', dock }
const close = { op: 'dock-close', platform: 'red', id: dock.id }
const current = () => state.views.at(-1).webContents
const project = (id) => join(home, 'MediaDesk Projects', id)
function bridge(id) {
  const app = new StudioPlatforms(join(id ? project(id) : home, 'Studio', 'Exports'), id)
  return (req) => app.handle(owner, { platform: 'red', ...req })
}
const accounts = { op: 'accounts' }
const bind = (account, expected = 'default') => ({ op: 'account-bind', account, expected })
const clear = (account) => ({ op: 'clear', account, confirmed: true })
const key = 'persist:mediadesk-creator-red'

test('new projects reuse app login but never share views. Open views prevent clear and project rebinding', async () => {
  const first = bridge()
  const second = bridge(crypto.randomUUID())
  await first(dashboard)
  const main = current()
  assert.equal(main.session.key, key)
  await second(dashboard)
  assert.notEqual(current(), main)
  assert.equal(current().session, main.session)
  assert.equal((await second(bind('project'))).kind, 'manual')
  await second(close)
  assert.equal((await second(clear('default'))).kind, 'manual')
  assert.deepEqual(state.cleared, [])
  await first(close)
  assert.equal((await second({ op: 'clear' })).kind, 'error')
  assert.equal((await second(clear('default'))).kind, 'cleared')
  assert.deepEqual(state.cleared, [key])
})

test('keep an old project partition unless explicitly rebound. Persist across restart and isolate new accounts by platform', async () => {
  const id = crypto.randomUUID()
  const path = join(project(id), 'Partitions', 'mediadesk-creator-red')
  await mkdir(path, { recursive: true })
  const old = bridge(id)
  await old(dashboard)
  assert.equal(current().session.key, path)
  await old(close)
  assert.equal((await old(accounts)).current, 'project')
  assert.equal((await old(bind('default', 'project'))).current, 'default')
  const restored = bridge(id)
  await restored(dashboard)
  assert.equal(current().session.key, key)
  await restored(close)
  const other = await restored({ op: 'account-create', expected: 'default', name: '山水' })
  assert.equal(other.kind, 'accounts')
  assert.equal(other.options.find(o => o.id === other.current).name, '山水')
  assert.equal((await bridge(id)(accounts)).current, other.current)
  const second = bridge(crypto.randomUUID())
  assert.equal((await second(bind(other.current))).current, other.current)
  await second(dashboard)
  const shared = current().session
  assert.notEqual(shared.key, key)
  await second(close)
  await restored(dashboard)
  assert.equal(current().session, shared)
  await restored(close)
  assert.equal((await restored(clear('default'))).kind, 'error')
  assert.equal((await restored({ ...bind(other.current), platform: 'douyin' })).kind, 'error')
  assert.equal((await restored(bind('../path', other.current))).kind, 'error')
  assert.equal((await restored(bind('project', other.current))).current, 'project')
  await restored(dashboard)
  assert.equal(current().session.key, path)
  await restored(close)
})

test('a closed or hidden page cannot resume a pending load, even if shown again', async () => {
  const open = bridge(crypto.randomUUID())
  for (const op of ['dock-close', 'dock-hide']) {
    const load = Promise.withResolvers()
    state.load = load.promise
    const result = open(dashboard)
    const page = current()
    await open({ ...close, op })
    await open({ op: 'dock-resize', dock })
    load.resolve()
    assert.equal((await result).kind, 'manual')
    assert.equal(page.stopped || page.closed, true)
    await open(close)
  }
  state.load = undefined
})

test('a hung load times out, then explicit retry can reopen', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const open = bridge(crypto.randomUUID())
  const load = Promise.withResolvers()
  state.load = load.promise
  const result = open(dashboard)
  t.mock.timers.tick(30000)
  load.resolve()
  assert.match((await result).message, /超时/)
  state.load = undefined
  assert.equal((await open(dashboard)).kind, 'opened')
  await open(close)
})

test('an unrecognized editor is not a login diagnosis', async () => {
  const id = crypto.randomUUID()
  const root = join(project(id), 'Studio', 'Exports')
  const file = 'MediaDesk-' + crypto.randomUUID() + '.png'
  await mkdir(root, { recursive: true })
  await writeFile(join(root, file), Buffer.from('89504e470d0a1a0a','hex'))
  const open = bridge(id)
  const draft = { ...dashboard, platform: 'red', op: 'compose', workId: 'post', version: 1, reviewed: true, files: [file], title: '河', body: '岸' }
  const bytes = [Buffer.from('89504e470d0a1a0a','hex')]
  const n = state.views.length
  assert.equal((await open(draft)).kind, 'stale')
  assert.equal((await open(prepared(draft, bytes, 'project'))).kind, 'stale')
  assert.equal((await open(prepared(draft, [Buffer.alloc(8)]))).kind, 'stale')
  assert.equal((await open({ ...prepared(draft, bytes), body: '新文案' })).kind, 'stale')
  assert.equal(state.views.length, n)
  assert.equal(state.scripts.length, 0)
  const result = await open(prepared(draft, bytes))
  assert.equal(result.kind, 'manual')
  assert.doesNotMatch(result.message, /登录/)
  assert.equal(state.scripts.length, 1)
  await open(close)
})

test('hidden views retain the shared login guard, while clearing an independent account stays local', async () => {
  const a = bridge(crypto.randomUUID())
  const b = bridge(crypto.randomUUID())
  await a(dashboard)
  await a({ ...close, op: 'dock-hide' })
  assert.equal((await b(clear('default'))).kind, 'manual')
  assert.equal((await b(bind('project'))).current, 'project')
  assert.equal((await b(clear('project'))).kind, 'cleared')
  assert.notEqual(state.cleared.at(-1), key)
  await a(close)
  const pause = Promise.withResolvers()
  state.clear = pause.promise
  const clearing = a(clear('default'))
  assert.equal((await b(bind('default', 'project'))).current, 'default')
  const count = state.views.length
  assert.equal((await b(dashboard)).kind, 'manual')
  assert.equal(state.views.length, count)
  pause.resolve()
  assert.equal((await clearing).kind, 'cleared')
  state.clear = undefined
  assert.equal((await b(dashboard)).kind, 'opened')
  await b(close)
})

test('corrupt registry never opens or clears a fallback account', async () => {
  const a = bridge(crypto.randomUUID())
  const count = state.views.length
  const cleared = state.cleared.length
  await writeFile(join(home, 'creator-accounts-douyin.v1.json'), '{"accounts":[null],"bindings":{}}')
  assert.equal((await a({ ...accounts, platform: 'douyin' })).kind, 'error')
  assert.notEqual((await a({ ...dashboard, platform: 'douyin' })).kind, 'opened')
  assert.notEqual((await a({ ...clear('default'), platform: 'douyin' })).kind, 'cleared')
  assert.equal(state.views.length, count)
  assert.equal(state.cleared.length, cleared)
})

test('only the owner can explicitly share an existing login. Other projects opt in and do not inherit the owner’s later private login', async () => {
  const id = crypto.randomUUID()
  const path = join(project(id), 'Partitions', 'mediadesk-creator-red')
  await mkdir(path, { recursive: true })
  await writeFile(join(project(id), 'project-name.txt'), '旧项目')
  const a = bridge(id)
  const b = bridge(crypto.randomUUID())
  const share = { op: 'account-share', expected: 'project', name: '原账号', confirmed: true }
  assert.equal((await a(accounts)).canShare, true)
  assert.equal((await b({ ...share, owner: id })).kind, 'error')
  assert.equal((await a({ ...share, confirmed: false })).kind, 'error')
  await a(dashboard)
  assert.equal((await a(share)).kind, 'manual')
  const original = current().session
  await a(close)
  const shared = await a(share)
  assert.equal(shared.kind, 'accounts')
  assert.equal(shared.canShare, false)
  assert.equal((await bridge(id)(accounts)).current, shared.current)
  const list = await b(accounts)
  assert.equal(list.current, 'default')
  assert.equal(list.options.find(o => o.name === '原账号').id, shared.current)
  assert.equal(JSON.stringify(list).includes(id), false)
  assert.equal((await b(bind(shared.current))).current, shared.current)
  await b(dashboard)
  assert.equal(current().session, original)
  await b({ ...close, op: 'dock-hide' })
  assert.equal((await a(clear(shared.current))).kind, 'manual')
  assert.equal((await a(bind('project', shared.current))).current, 'project')
  await a(dashboard)
  assert.notEqual(current().session, original)
  await a(close)
  await b(close)
  await rm(path, { recursive: true })
  assert.notEqual((await b(dashboard)).kind, 'opened')
  assert.equal((await b(bind('default', shared.current))).current, 'default')
})
