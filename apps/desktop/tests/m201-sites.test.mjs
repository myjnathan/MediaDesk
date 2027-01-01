/** Exercise the serialized editor with synthetic creator pages. No login, network or GUI. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createContext, runInContext } from 'node:vm'
import test from 'node:test'
import { destination, fillScript } from '../src/studio-platforms.ts'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const label = (innerText, attributes = {}) => ({
  innerText, isConnected: true, matches: () => false, closest: () => null, contains: () => false,
  getClientRects: () => [1], getAttribute: name => attributes[name] ?? null,
})

function page(platform = 'red') {
  const movie = platform === 'douyin'
  const files = Array.from({ length: movie ? 1 : 4 }, () => 'MediaDesk-' + crypto.randomUUID() + (movie ? '.mp4' : '.png'))
  const draft = { op: 'compose', platform, workId: 'lake', version: 2, title: '留白', body: '向左看 #摄影', files }
  const location = new URL(destination(draft))
  const media = files.map((_, i) => Buffer.from([10 + i * 50]))
  const copies = media.map(b => ({ mime: movie ? 'video/mp4' : 'image/png', bytes: b.toString('base64') }))
  const hashes = media.map(sha)
  const lease = { id: crypto.randomUUID(), deadline: Date.now() + 20000, expectedAccountHash: sha('alice') }
  const state = {
    account: 'alice', chips: [], thumbs: [], status: '', uploads: 0, fileEvents: [],
    previewFrames: [20, 80, 140], preview: null,
  }
  class Input {
    constructor() { Object.assign(this, label(''), { maxLength: -1 }) }
    get value() { return this.innerText }
    set value(text) { this.innerText = text }
    focus() { document.activeElement = this }
    dispatchEvent() { return true }
  }
  const title = new Input()
  const body = Object.assign(label(''), {
    isContentEditable: true, textContent: '', focus() { document.activeElement = this },
    querySelector: () => null, querySelectorAll: s => /topic|hashtag|challenge/i.test(s) ? state.chips : [],
    dispatchEvent: () => true,
  })
  const input = Object.assign(new Input(), {
    multiple: true, accept: 'video/mp4,image/png', files: [],
    dispatchEvent(event) {
      state.fileEvents.push(event.type)
      if (event.type === 'change') state.uploads++
      state.onFileEvent?.(event.type)
    },
  })
  class Transfer {
    files = Object.assign([], { item(i) { return this[i] } })
    items = { add: file => this.files.push(file) }
  }
  const video = () => ({
    ...label(''), duration: 10, videoWidth: 720, videoHeight: 1280, readyState: 4,
    removeAttribute() {}, load() {},
    set src(url) {
      this.currentSrc = url
      this.frames = url.endsWith('/preview') ? state.previewFrames : [20, 80, 140]
      queueMicrotask(() => this.onloadedmetadata?.())
    },
    set currentTime(seconds) {
      state.seek?.()
      this.time = seconds
      this.pixel = this.frames[Math.floor(seconds * 3 / this.duration)]
      queueMicrotask(() => this.onseeked?.())
    },
    get currentTime() { return this.time ?? 0 },
  })
  const document = {
    visibilityState: 'visible', querySelector: () => null,
    querySelectorAll(selector) {
      if (state.login && selector.includes('iframe')) return [label('扫码登录')]
      if (/data-account-id|data-creator-id/u.test(selector)) {
        return state.account ? [label('昵称', { 'data-account-id': state.account })] : []
      }
      if (selector.includes('标题')) return [title]
      if (selector.includes('tiptap') || selector.includes('zone-container')) return [body]
      if (selector === 'input[type=file]') return [input]
      if (selector.includes('img')) return state.thumbs
      if (selector === 'video') return state.preview ? [state.preview] : []
      if (selector.includes('role=status')) return [label(state.status)]
      if (selector.includes('detectItemTitle')) return [label('作品未见异常')]
      if (selector.includes('role=button')) return [label('发布')]
      return []
    },
    createElement(tag) {
      if (tag === 'video') return video()
      assert.equal(tag, 'canvas')
      const context = {
        clearRect() {}, drawImage(image) { this.pixel = image.pixel },
        getImageData() { return { data: Uint8ClampedArray.of(this.pixel, this.pixel, this.pixel, 255) } },
      }
      return { getContext: () => context }
    },
  }
  const world = createContext({
    Date, URL, URLSearchParams, location, document, crypto, atob, File, Blob, DataTransfer: Transfer, Event, InputEvent: Event,
    setTimeout, clearTimeout, HTMLElement: class {}, HTMLInputElement: Input, HTMLTextAreaElement: class {},
    getComputedStyle: () => ({ visibility: 'visible' }),
    getSelection: () => ({ selectAllChildren() {}, collapseToEnd() {} }),
    createImageBitmap: async blob => ({ pixel: (await blob.bytes()).at(-1), close() {} }),
  })
  world.window = world.top = world
  const run = (step, patch = {}) => runInContext(fillScript({ ...draft, ...patch }, step,
    step === 'select' || (!movie && step !== 'check') ? copies : [], hashes, lease), world)
  async function select() {
    assert.equal(await run('check'), 'ready')
    assert.equal(await run('select'), 'selected')
    showPreview()
  }
  function showPreview() {
    if (movie) {
      location.pathname = '/creator-micro/content/post/video'
      state.status ||= '转码完成'
      state.preview = video()
      state.preview.src = 'blob:' + location.origin + '/preview'
      input.files = []
    } else {
      state.thumbs = media.map(([pixel]) => ({ ...label(''), complete: true, naturalWidth: 100, currentSrc: String(pixel), pixel }))
    }
  }
  return { state, input, body, title, lease, run, select, draft, location, showPreview, execute: code => runInContext(code, world) }
}

test('an existing draft blocks upload even when the text is identical', async () => {
  const p = page()
  p.body.innerText = p.draft.body
  assert.equal(await p.run('check'), 'occupied')
  assert.equal(p.state.uploads, 0)
})

test('changing the visible creator before selection or writing stops that preparation', async () => {
  const p = page()
  assert.equal(await p.run('check'), 'ready')
  p.state.account = 'bob'
  assert.equal(await p.run('select'), 'account-changed')
  assert.equal(p.state.uploads, 0)
  const q = page('douyin')
  await q.select()
  q.state.account = 'bob'
  assert.equal(await q.run('write'), 'account-changed')
  assert.equal(q.title.value, '')
  assert.equal(q.body.innerText, '')
})

test('four ordered previews require matching native topics and a stable account', async () => {
  const p = page()
  await p.select()
  assert.equal(await p.run('write'), 'written')
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影')]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#构图', { 'data-topic-id': '31' })]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  assert.equal(await p.run('verify'), 'preview')
  p.state.thumbs.reverse()
  assert.equal(await p.run('verify'), 'unavailable', 'the correct file input cannot mask swapped previews')
  p.state.thumbs.reverse()
  p.state.account = ''
  assert.equal(await p.run('verify'), 'account-changed')
})

test('a changed revision cannot reuse a selection, and another site keeps its own preparation', async () => {
  const red = page()
  const dy = page('douyin')
  await red.select()
  await dy.select()
  assert.equal(await red.run('write', { version: 3 }), 'unavailable')
  assert.equal(red.body.innerText, '')
  assert.equal(await dy.run('write'), 'written')
  assert.equal(dy.state.uploads, 1)
})

test('a same-size video with identical duration and aspect but a different middle frame cannot receive copy', async () => {
  const p = page('douyin')
  p.state.previewFrames = [20, 250, 140]
  await p.select()
  assert.equal(await p.run('write'), 'video-pending')
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
})

test('quick detection cannot replace final transcoding or native topic proof', async () => {
  const p = page('douyin')
  await p.select()
  p.state.status = '检测通过'
  assert.equal(await p.run('write'), 'written')
  assert.equal(await p.run('verify'), 'transcode-pending')
  p.state.status = '转码完成'
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  assert.equal(await p.run('verify'), 'preview')
  p.state.previewFrames = [20, 10, 140]
  assert.equal(await p.run('verify'), 'video-pending')
  assert.equal(p.state.uploads, 1)
})

function assertUntouched(p) {
  assert.equal(p.state.uploads, 0)
  assert.deepEqual(p.state.fileEvents, [])
  assert.equal(p.input.files.length, 0)
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
}

test('no website identity leaves the preparation pending before selecting any files', async () => {
  for (const platform of ['red', 'douyin']) {
    const p = page(platform)
    p.state.account = ''
    for (const step of ['check', 'select', 'write', 'verify']) assert.equal(await p.run(step), 'account-pending')
    assertUntouched(p)
  }
})

test('a missing trusted target or a different first observation cannot authorize the visible creator', async () => {
  for (const platform of ['red', 'douyin']) {
    const p = page(platform)
    delete p.lease.expectedAccountHash
    assert.equal(await p.run('check'), 'account-pending')
    assertUntouched(p)
    const q = page(platform)
    q.state.account = 'bob'
    assert.equal(await q.run('check'), 'account-changed')
    assert.equal(await q.run('select'), 'account-changed')
    assertUntouched(q)
  }
})

test('an account change on file input prevents change and any later writes', async () => {
  const p = page()
  assert.equal(await p.run('check'), 'ready')
  p.state.onFileEvent = () => { p.state.account = 'bob' }
  assert.equal(await p.run('select'), 'account-changed')
  assert.deepEqual(p.state.fileEvents, ['input'])
  assert.equal(p.state.uploads, 0)
  assert.equal(await p.run('write'), 'account-changed')
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
})

async function desktopFixture(site = 'douyin') {
  const { registerHooks } = await import('node:module')
  const { EventEmitter } = await import('node:events')
  const fixture = 'data:text/javascript,' + encodeURIComponent(`
    import { EventEmitter } from 'node:events'
    export const sample = { bytes: Buffer.from('0000001866747970', 'hex') }
    export const setTimeout = async ms => { sample.elapsed += ms }
    export const app = { getPath: () => sample.root }, BrowserWindow = class {}, shell = {}
    export const dialog = { showMessageBox: async (_, options) => {
      sample.prompts.push(options)
      await sample.onPrompt?.()
      return { response: sample.confirm ? 1 : 0 }
    } }
    export const session = { fromPartition: () => sample.profile ??= ({
      cookies: new EventEmitter(),
      setPermissionRequestHandler(){}, setPermissionCheckHandler(){}, setDevicePermissionHandler(){},
      setDisplayMediaRequestHandler(){}, on(){}, webRequest: {onBeforeRequest(fn){ sample.filter = fn }}
    }) }
    export class WebContentsView {
      constructor({ webPreferences }) {
        const wc = this.webContents
        wc.session = webPreferences.session
        wc.id = sample.views.push({ wc, webPreferences })
        wc.stop = () => { wc.stopped = true }
        wc.close = () => { wc.closed = true; wc.emit('destroyed') }
        wc.isDestroyed = () => !!wc.closed
        wc.loadURL = async url => {
          if (url.includes('/content/upload') || url.includes('/publish/publish')) return
          sample.urls.push(url)
          await sample.onLoad?.(wc, url)
          wc.getURL = () => sample.redirect ?? url
          wc.executeJavaScriptInIsolatedWorld = (_, [{ code }]) => sample.probe(code, wc.getURL())
        }
      }
      webContents = Object.assign(new EventEmitter(), {
        setWindowOpenHandler(){}, setZoomFactor(){}, isDestroyed: () => false,
        getURL: () => sample.page.location.href, isLoadingMainFrame: () => false, loadURL() {},
        executeJavaScriptInIsolatedWorld: (_, [{ code }]) => sample.execute(code),
      })
      setVisible(v) { this.visible = v; sample.visible = v }
      getVisible() { return this.visible }
      setBounds() {}
      setBorderRadius() {}
    }
    export const lstat = async () => ({ size: sample.bytes.length, isFile: () => true })
    export const open = async path => ({ readFile: async () => sample.assets.get(path.split("/").at(-1)), close() {} })
  `)
  const hooks = registerHooks({ resolve(name, context, next) {
    if (name === 'electron') return { shortCircuit: true, url: fixture }
    if (name === 'node:timers/promises' && context.parentURL.endsWith('/studio-platform-windows.ts')) {
      return { shortCircuit: true, url: fixture }
    }
    if (name === 'node:fs/promises' && /studio-(media|platform-windows)\.ts$/.test(context.parentURL)) {
      const source = "export * from 'node:fs/promises'; export { open, lstat } from " + JSON.stringify(fixture)
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(source) }
    }
    return next(name, context)
  } })
  const { StudioPlatforms } = await import('../src/studio-platform-windows.ts').finally(() => hooks.deregister())
  const { sample } = await import(fixture)
  sample.elapsed = 0
  const results = []
  const p = sample.page = page(site)
  sample.bytes = Buffer.from(site === 'douyin' ? '0000001866747970' : '89504e470d0a1a0a', 'hex')
  Object.assign(sample, { views: [], urls: [], prompts: [], profile: undefined, confirm: false,
    redirect: undefined, ids: site === 'red' ? ['0123456789'] : ['alice'], onPrompt: undefined, onLoad: undefined,
    login: false, hidden: false, detachedName: false, noName: false, embedded: false, redText: undefined })
  sample.probe = (code, url) => {
    const window = {}
    window.top = sample.embedded ? {} : window
    const base = label('')
    const node = text => ({ ...label(text), closest: selector => selector === '.base' ? base : null,
      getClientRects: () => sample.hidden ? [] : [1] })
    const document = { querySelectorAll(selector) {
      if (sample.login && selector.includes('iframe')) return [label('扫码登录')]
      if (selector === '.base .text .others.description-text') {
        return sample.ids.map(id => node(sample.redText ?? '小红书账号: ' + id + '\n其他资料'))
      }
      if (selector === '.base .account-name') {
        if (sample.noName) return []
        return [sample.detachedName ? label('nickname') : node('nickname')]
      }
      if (selector.includes('unique_id-') && selector.includes('header-')) {
        return sample.ids.map(id => node('抖音号：' + id))
      }
      if (selector.includes('li.user a.link-wrapper')) {
        return [label('我', { href: '/user/profile/' + 'a'.repeat(24) })]
      }
      if (selector.includes('name-box') || selector.includes('account-name')) return [label('alice')]
      return []
    } }
    return runInContext(code, createContext({ window, document, location: new URL(url), URL,
      getComputedStyle: () => ({ visibility: 'visible', opacity: '1' }) }))
  }
  sample.root = process.cwd() + '/' + crypto.randomUUID()
  sample.execute = async code => {
    const result = await p.execute(code)
    results.push(result)
    if (result === 'selected') p.showPreview()
    p.state.observe?.(result, sample.elapsed)
    return result
  }
  const owner = Object.assign(new EventEmitter(), {
    isVisible: () => true, isDestroyed: () => false, getContentBounds: () => ({ width: 1200, height: 800 }),
    contentView: { addChildView() {}, removeChildView() {} },
  })
  const dock = { id: crypto.randomUUID(), x: 500, y: 100, width: 600, height: 600 }
  const { platform, workId, version, title, body, files } = p.draft
  const account = 'default'
  sample.assets = new Map(files.map((file, i) => [file, site === 'red'
    ? Buffer.concat([sample.bytes, Buffer.of(10 + 50 * i)]) : sample.bytes]))
  const digest = sha(JSON.stringify([platform, account, workId, version, title, body, files, files.map(file => sha(sample.assets.get(file)))]))
  const request = { ...p.draft, dock, binding: { account, digest } }
  const identities = {
    digestFor(site, local) {
      if (site === platform && local === account) return sha('alice')
    },
  }
  const bridge = new StudioPlatforms(sample.root, 'default', identities)
  return { bridge, owner, request, p, sample, results, identities, StudioPlatforms }
}

async function production(site) {
  const f = await desktopFixture(site)
  f.p.state.account = ''
  f.p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  f.bridge = new f.StudioPlatforms(f.sample.root, 'default')
  return f
}

test('slow dashboard loads fit one bounded lease and a fresh editor reuses only the approved pin', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  for (const site of ['red', 'douyin']) {
    let profile
    for (const first of [true, false]) {
      const { bridge, owner, request, p, sample, results } = await production(site)
      sample.profile = profile
      sample.confirm = first
      const times = site === 'red' ? [8400, 10100] : [11500, 10800]
      sample.onLoad = () => t.mock.timers.tick(times[sample.urls.length % 2])
      sample.onPrompt = () => t.mock.timers.tick(8000)
      const result = await bridge.handle(owner, request)
      assert.equal(result.kind, 'handover', site + result.message)
      assert.equal(sample.urls.length, first ? 4 : 3)
      assert.equal(sample.prompts.length, first ? 1 : 0)
      assert.equal(p.state.uploads, 1)
      assert.equal(results.filter(r => r === 'written').length, 1)
      assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
      profile = sample.profile
    }
  }
})

test('a stalled probe stops on timeout, project suspension or owner hide without a late prompt', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  for (const reason of ['timeout', 'suspend', 'hide']) {
    const { bridge, owner, request, p, sample } = await production('red')
    const started = Promise.withResolvers()
    const load = Promise.withResolvers()
    sample.onLoad = wc => { started.resolve(wc); return load.promise }
    const pending = bridge.handle(owner, request)
    const wc = await started.promise
    if (reason === 'suspend') bridge.suspend()
    if (reason === 'hide') owner.emit('hide')
    if (reason === 'timeout') t.mock.timers.tick(25000)
    assert.equal(wc.stopped, true, reason)
    assert.equal(wc.closed, true)
    const result = await pending
    assert.equal(result.kind, 'manual')
    if (reason === 'timeout') assert.match(result.message, /超时/)
    load.resolve()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(sample.prompts.length, 0)
    assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
    assert.equal(owner.listenerCount('hide'), 0)
    assertUntouched(p)
  }
})

test('the total photo deadline includes the native prompt and ignores a late approval', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { bridge, owner, request, p, sample } = await production('red')
  const shown = Promise.withResolvers()
  const answer = Promise.withResolvers()
  sample.confirm = true
  sample.onLoad = () => t.mock.timers.tick(10000)
  sample.onPrompt = () => { shown.resolve(); return answer.promise }
  const pending = bridge.handle(owner, request)
  await shown.promise
  t.mock.timers.tick(90000)
  assert.equal(sample.prompts[0].signal.aborted, true)
  assert.match((await pending).message, /超时/)
  answer.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(sample.urls.length, 1)
  assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
  assertUntouched(p)
  sample.confirm = false
  assert.equal((await bridge.handle(owner, request)).kind, 'manual')
  assert.equal(sample.prompts.length, 2)
  assertUntouched(p)
})

test('a login change during the last dashboard load before selection prevents upload', async () => {
  const { bridge, owner, request, p, sample, results } = await production('red')
  sample.confirm = true
  sample.onLoad = () => {
    if (results.includes('ready')) sample.profile.cookies.emit('changed', {}, { name: 'sessionid', domain: '.xiaohongshu.com' })
  }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
  assertUntouched(p)
})

test('injected photo identity keeps the short deadline even if the editor stalls', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const { bridge, owner, request, p, sample } = await desktopFixture('red')
  sample.execute = async () => { t.mock.timers.tick(20000); return 'ready' }
  const result = await bridge.handle(owner, request)
  assert.match(result.message, /超时/)
  assert.equal(sample.urls.length, 0)
  assertUntouched(p)
})

test('a confirmed Douyin dashboard in the actual editor session can identify an avatar-only upload page', async () => {
  const { bridge, owner, request, p, sample } = await production()
  sample.confirm = true
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'handover', result.message)
  assert.equal(p.state.uploads, 1)
  assert.equal(sample.prompts.length, 1)
  assert.match(sample.prompts[0].detail, /默认账号.*alice/s)
  assert.equal(sample.prompts[0].cancelId, 0)
  assert.ok(sample.urls.length >= 4)
  for (const { wc, webPreferences } of sample.views.slice(1)) {
    assert.equal(wc.session, sample.views[0].wc.session)
    assert.equal(webPreferences.sandbox, true)
    assert.equal(webPreferences.nodeIntegration, false)
    assert.equal(webPreferences.preload, undefined)
    assert.equal(wc.closed, true)
  }
  assert.doesNotMatch(result.message, /alice/)
})

test('a renderer confirmation cannot bind a slot, and ambiguous or redirected dashboards cannot prompt', async () => {
  for (const mode of ['cancel', 'ambiguous', 'redirect']) {
    const { bridge, owner, request, p, sample } = await production()
    if (mode === 'ambiguous') sample.ids.push('other')
    if (mode === 'redirect') sample.redirect = 'https://creator.douyin.com.invalid/creator-micro/home'
    const result = await bridge.handle(owner, { ...request, confirmed: true, expectedAccountHash: sha('alice') })
    assert.equal(result.kind, 'manual')
    assert.match(result.message, /账号.*待核对/)
    assert.equal(sample.prompts.length, mode === 'cancel' ? 1 : 0)
    assertUntouched(p)
  }
})

test('a dashboard replacement before upload, before text or before handover stops the remaining work', async () => {
  for (const when of ['ready', 'selected', 'preview']) {
    const { bridge, owner, request, p, sample } = await production()
    sample.confirm = true
    p.state.observe = state => { if (state === when) sample.ids = ['other'] }
    const result = await bridge.handle(owner, request)
    assert.equal(result.kind, 'stale', when + result.message)
    assert.equal(p.state.uploads, when === 'ready' ? 0 : 1)
    if (when !== 'preview') assert.equal(p.title.value, '')
    assert.equal(sample.prompts.length, 1)
  }
})

test('Red signed-in self and a creator display name cannot establish the creator account', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  sample.ids = []
  const decisions = []
  sample.onLoad = (wc, url) => {
    for (const [webContentsId, target] of [[wc.id, url], [sample.views[0].wc.id, url], [wc.id, url + '/other']]) {
      sample.filter({ resourceType: 'mainFrame', webContentsId, url: target }, ({ cancel }) => decisions.push(cancel))
    }
  }
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'manual')
  assert.match(result.message, /账号.*待核对/)
  assert.deepEqual(sample.urls, ['https://creator.xiaohongshu.com/new/home'])
  assert.deepEqual(decisions, [false, false, true])
  assert.equal(sample.prompts.length, 0)
  assertUntouched(p)
})

test('both creator dashboards support a single confirmed upload and write despite analytics churn and reentry', async () => {
  for (const site of ['red', 'douyin']) {
    const { bridge, owner, request, p, sample, results } = await production(site)
    sample.confirm = true
    let nested
    const execute = sample.execute
    sample.execute = code => {
      if (!code.startsWith('globalThis.revokedHandoff')) {
        sample.profile.cookies.emit('changed', {}, { name: '_ga', domain: p.location.hostname,
          get value() { throw Error('credential read') } }, 'explicit', false)
      }
      return execute(code)
    }
    p.state.onFileEvent = type => { if (type === 'input') nested = bridge.handle(owner, request) }
    const result = await bridge.handle(owner, request)
    assert.equal(result.kind, 'handover', site + result.message)
    assert.equal((await nested).kind, 'manual')
    assert.equal((await bridge.handle(owner, request)).kind, 'manual')
    assert.equal(sample.prompts.length, 1)
    assert.ok(sample.prompts[0].detail.includes(sample.ids[0]))
    assert.ok(!result.message.includes(sample.ids[0]))
    assert.deepEqual(p.state.fileEvents, ['input', 'change'])
    assert.equal(results.filter(r => r === 'written').length, 1)
    assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
  }
})

test('hidden, framed, ambiguous, login and lookalike creator pages cannot initiate a binding', async () => {
  for (const site of ['red', 'douyin']) {
    const cases = [{ hidden: true }, { embedded: true }, { login: true },
      { redirect: 'https://' + new URL(destination({ platform: site, op: 'dashboard' })).host + '/new/home-other' },
      { ids: ['0123456789', '0123456789'] }]
    if (site === 'red') cases.push({ noName: true }, { detachedName: true },
      ...['昵称 小红书账号: 0123456789', '昵称\n小红书账号: 0123456789', '小红书账号：0123456789',
        '小红书账号: 01234567890', '小红书账号: 0123456789x', '小红书账号: 0123456789\n小红书账号: 1234567890']
        .map(redText => ({ redText })))
    for (const patch of cases) {
      const { bridge, owner, request, p, sample } = await production(site)
      Object.assign(sample, patch, { confirm: true })
      assert.equal((await bridge.handle(owner, request)).kind, 'manual', JSON.stringify(patch))
      assert.equal(sample.prompts.length, 0, JSON.stringify(patch))
      assertUntouched(p)
    }
  }
})

test('embedded editor login blocks the first probe until login finishes on both sites', async () => {
  for (const site of ['red', 'douyin']) {
    const { bridge, owner, request, p, sample } = await production(site)
    p.state.login = sample.confirm = true
    assert.equal((await bridge.handle(owner, request)).waitingForLogin, true)
    assert.equal(sample.urls.length, 0)
    assertUntouched(p)
    p.state.login = false
    assert.equal((await bridge.handle(owner, request)).kind, 'handover')
    assert.equal(p.state.uploads, 1)
  }
})

test('restored media stops the first preflight without prompting for an account', async () => {
  for (const site of ['red', 'douyin']) {
    const { bridge, owner, request, p, sample } = await production(site)
    p.state.thumbs = [label('旧稿')]
    const result = await bridge.handle(owner, request)
    assert.match(result.message, /已有内容或素材/)
    assert.equal(sample.urls.length, 0)
    assertUntouched(p)
  }
})

test('a login change after unrelated cookie events still revokes the selection', async () => {
  const { bridge, owner, request, p, sample } = await production()
  sample.confirm = true
  p.state.seek = () => {
    for (const [name, domain] of [['_ga', '.douyin.com'], ['sessionid', 'other.invalid'], ['sessionid', '.douyin.com']]) {
      sample.profile.cookies.emit('changed', {}, { name, domain, get value() { throw Error('credential read') } })
    }
  }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assertUntouched(p)
})

test('a changed Red creator after the read-only form inspection stops before text', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  p.state.observe = state => { if (state === 'ready' && p.state.uploads) sample.ids = ['9876543210'] }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assert.equal(sample.prompts.length, 1)
  assert.equal(p.state.uploads, 1)
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
})

test('another project sharing the default session cannot relabel a changed login', async () => {
  const { bridge, owner, request, p, sample, StudioPlatforms } = await production()
  sample.confirm = true
  assert.equal((await bridge.handle(owner, request)).kind, 'handover')
  sample.ids = ['other']
  const other = new StudioPlatforms(sample.root, crypto.randomUUID())
  const second = page('douyin')
  second.state.account = ''
  sample.page = second
  sample.execute = code => second.execute(code)
  assert.equal((await other.handle(owner, request)).kind, 'stale')
  assert.equal(sample.prompts.length, 1)
  assert.equal(p.state.uploads, 1)
  assertUntouched(second)
})

test('switching accounts in the native confirmation never pins the replacement', async () => {
  const { bridge, owner, request, p, sample } = await production()
  sample.confirm = true
  sample.onPrompt = () => { sample.ids = ['other'] }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assertUntouched(p)
  sample.confirm = false
  assert.equal((await bridge.handle(owner, request)).kind, 'manual')
  assert.equal(sample.prompts.length, 2)
  assertUntouched(p)
})

test('session changes during local decoding and final readback revoke the attempt', async () => {
  for (const stage of ['select', 'final']) {
    const { bridge, owner, request, p, sample } = await production()
    sample.confirm = true
    let previews = 0
    p.state.observe = result => {
      if (result === 'preview' && ++previews === 1) p.state.seek = invalidate
    }
    function invalidate() {
      p.state.seek = undefined
      sample.profile.cookies.emit('changed')
    }
    if (stage === 'select') p.state.seek = invalidate
    const result = await bridge.handle(owner, request)
    assert.equal(result.kind, 'stale', stage + result.message)
    assert.equal(sample.profile.cookies.listenerCount('changed'), 0)
    if (stage === 'select') assertUntouched(p)
    else assert.equal(p.state.uploads, 1)
  }
})

test('a different session on the creator view cannot inherit the pinned session', async () => {
  const { bridge, owner, request, p, sample } = await production()
  sample.confirm = true
  p.state.observe = state => {
    if (state === 'ready') sample.views[0].wc.session = { ...sample.profile }
  }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assertUntouched(p)
})

test('the desktop bridge reports missing evidence and never retries an upload', async () => {
  const { bridge, owner, request, p, sample, results } = await desktopFixture()
  const { platform, workId, version, title, body, files, dock, binding: { account } } = request
  p.state.status = '检测通过'
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'manual', result.message)
  assert.match(result.message, /转码.*待核对/)
  assert.ok(results.filter(state => state === 'transcode-pending').length > 1)
  assert.equal((await bridge.handle(owner, request)).kind, 'manual')
  assert.equal(p.state.uploads, 1)

  await bridge.handle(owner, { op: 'dashboard', platform: 'red', dock })
  assert.equal(sample.visible, true)
  const edited = sha(JSON.stringify([platform, account, workId, version + 1, title, body, files, [sha(sample.bytes)]]))
  const stale = await bridge.handle(owner, { ...request, version: version + 1, binding: { account, digest: edited } })
  assert.equal(stale.kind, 'stale')
  assert.equal(sample.visible, true, 'rejecting the edited Douyin draft must not hide Xiaohongshu')
  assert.equal((await bridge.handle(owner, request)).kind, 'stale', 'the old preparation cannot be resumed after an edit')
  assert.equal(sample.visible, true)
  assert.equal(p.state.uploads, 1)
})

test('the desktop cannot infer a binding from a local alias, renderer fields or the first page observation', async () => {
  const { bridge, owner, request, p, sample, StudioPlatforms } = await desktopFixture()
  const unbound = new StudioPlatforms(sample.root)
  const pending = await unbound.handle(owner, { ...request, expectedAccountHash: sha('alice') })
  assert.equal(pending.kind, 'manual')
  assert.match(pending.message, /账号.*待核对/)
  assertUntouched(p)
  p.state.account = 'bob'
  const mismatch = await bridge.handle(owner, request)
  assert.equal(mismatch.kind, 'stale')
  assertUntouched(p)
})

test('a verified target still requires a visible website identity before upload', async () => {
  const { bridge, owner, request, p, results } = await desktopFixture()
  p.state.account = ''
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'manual')
  assert.match(result.message, /账号.*待核对/)
  assert.ok(results.length > 1 && results.every(state => state === 'account-pending'))
  assertUntouched(p)
})

test('losing the selected profile binding after the check stops before file selection', async () => {
  const { bridge, owner, request, p, identities } = await desktopFixture()
  p.state.observe = state => {
    if (state === 'ready') identities.digestFor = () => undefined
  }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assertUntouched(p)
})

test('late identity, transcode and native topics resolve under one lease with a single upload and write', async () => {
  const { bridge, owner, request, p, results } = await desktopFixture()
  p.state.account = ''
  p.state.status = '检测通过'
  p.state.observe = (state, elapsed) => {
    if (state === 'account-pending' && elapsed >= 1000) p.state.account = 'alice'
    if (state === 'transcode-pending') p.state.status = '转码完成'
    if (state === 'topics-pending') p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  }
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'handover', result.message)
  assert.ok(results.includes('account-pending'))
  assert.deepEqual(results.slice(results.indexOf('ready')),
    ['ready', 'selected', 'written', 'transcode-pending', 'topics-pending', 'preview'])
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
})

test('a different creator during pending verification stops polling without resubmitting', async () => {
  const { bridge, owner, request, p, results } = await desktopFixture()
  p.state.observe = state => {
    if (state === 'topics-pending') p.state.account = 'bob'
  }
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assert.deepEqual(results.slice(-2), ['topics-pending', 'account-changed'])
  assert.equal(p.state.uploads, 1)
})

test('a draft URL, a restored video or a stale transcode result blocks selection', async () => {
  const draft = page()
  draft.location.search = '?target=image&draftId=123'
  assert.equal(await draft.run('check'), 'occupied')
  const restored = page()
  restored.state.preview = label('旧视频')
  assert.equal(await restored.run('check'), 'occupied')
  const stale = page('douyin')
  stale.state.status = '转码完成'
  assert.equal(await stale.run('check'), 'occupied')
})

test('an interrupted check can resume with a fresh lease only before selection and on the same account', async () => {
  const p = page()
  assert.equal(await p.run('check'), 'ready')
  p.lease.id = crypto.randomUUID()
  assert.equal(await p.run('check'), 'ready')
  p.state.account = 'bob'
  p.lease.id = crypto.randomUUID()
  assert.equal(await p.run('check'), 'account-changed')
  assert.equal(p.state.uploads, 0)
})

test('a changed account during decoding or focus leaves the remaining fields untouched', async () => {
  const movie = page('douyin')
  await movie.select()
  movie.state.seek = () => { movie.state.account = 'bob' }
  assert.equal(await movie.run('write'), 'account-changed')
  assert.equal(movie.title.value, '')
  const red = page()
  await red.select()
  const focus = red.title.focus.bind(red.title)
  red.title.focus = () => { focus(); red.state.account = 'bob' }
  assert.equal(await red.run('write'), 'account-changed')
  assert.equal(red.body.innerText, '')
  assert.equal(red.title.value, '')
})

test('hidden thumbnails and an unreadable movie cannot prove media identity', async () => {
  const p = page()
  await p.select()
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  p.state.thumbs[0].getClientRects = () => []
  assert.equal(await p.run('verify'), 'order-pending')
  const q = page('douyin')
  await q.select()
  q.state.preview.currentSrc = 'https://media.invalid/preview'
  assert.equal(await q.run('write'), 'video-pending')
  assert.equal(q.body.innerText, '')
})

test('exact copy and topic order survive readback with a cleared file control', async () => {
  const p = page()
  p.draft.body = '向左看 #摄影 #构图'
  await p.select()
  p.input.files = []
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [label('#构图', { 'data-topic-id': '31' }), label('#摄影', { 'data-topic-id': '42' })]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips.reverse()
  assert.equal(await p.run('verify'), 'preview')
  p.body.innerText = '向右看 #摄影 #构图'
  assert.equal(await p.run('verify'), 'occupied')
})

test('a restored image during video decoding blocks the upload before dispatch', async () => {
  const p = page('douyin')
  assert.equal(await p.run('check'), 'ready')
  p.state.seek = () => { p.state.thumbs.push(label('旧稿')) }
  assert.equal(await p.run('select'), 'occupied')
  assert.equal(p.state.uploads, 0)
})

test('human-corrected native topics, order, fields and media reverify without another upload', async () => {
  const p = page()
  p.draft.body = '向左看 #摄影 #构图'
  await p.select()
  assert.equal(await p.run('write'), 'written')
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' }), label('#构图', { 'data-topic-id': '31' })]
  assert.equal(await p.run('verify'), 'preview')
  const leaseId = p.lease.id
  p.lease.id = crypto.randomUUID()
  assert.equal(await p.run('verify'), 'unavailable', 'a different lease cannot read the preparation')
  p.lease.id = leaseId
  p.state.chips = [label('#摄影'), label('#构图')]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#构图', { 'data-topic-id': '31' }), label('#摄影', { 'data-topic-id': '42' })]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' }), label('#构图', { 'data-topic-id': '31' })]
  p.body.innerText = '向右看 #摄影 #构图'
  assert.equal(await p.run('verify'), 'occupied')
  p.body.innerText = p.draft.body
  p.state.thumbs.reverse()
  assert.equal(await p.run('verify'), 'unavailable')
  p.state.thumbs.reverse()
  p.lease.expectedAccountHash = sha('bob')
  assert.equal(await p.run('verify'), 'account-changed')
  p.lease.expectedAccountHash = sha('alice')
  assert.equal(await p.run('verify', { version: 3 }), 'unavailable')
  p.lease.deadline = Date.now() - 1
  assert.equal(await p.run('verify'), 'unavailable')
  p.lease.deadline = Date.now() + 20000
  p.execute('globalThis.revokedHandoff = ' + JSON.stringify(p.lease.id))
  assert.equal(await p.run('verify'), 'unavailable')
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  assert.equal(p.title.value, '留白')
})

test('a corrected Douyin page reverifies transcode, topics, frames and account without another write', async () => {
  const p = page('douyin')
  await p.select()
  p.state.status = '检测通过'
  assert.equal(await p.run('write'), 'written')
  assert.equal(await p.run('verify'), 'transcode-pending')
  p.state.status = '转码完成'
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  assert.equal(await p.run('verify'), 'preview')
  p.state.previewFrames = [20, 250, 140]
  assert.equal(await p.run('verify'), 'video-pending')
  p.state.previewFrames = [20, 80, 140]
  p.state.preview.currentSrc += '-other'
  assert.equal(await p.run('verify'), 'unavailable')
  p.state.account = 'bob'
  assert.equal(await p.run('verify'), 'account-changed')
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  assert.equal(p.title.value, '留白')
  assert.equal(p.body.innerText, p.draft.body)
})

test('a different lease cannot reverify, select or write after the selected preparation', async () => {
  const p = page()
  await p.select()
  assert.equal(await p.run('write'), 'written')
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  p.lease.id = crypto.randomUUID()
  assert.equal(await p.run('verify'), 'unavailable')
  p.title.value = ''
  p.body.innerText = ''
  assert.equal(await p.run('write'), 'unavailable')
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
  assert.equal(await p.run('select'), 'unavailable')
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
})

test('the desktop reverifies a human-corrected Red page without another upload or write', async () => {
  const { bridge, owner, request, p, results, sample } = await desktopFixture('red')
  const codes = []
  const execute = sample.execute
  sample.execute = code => { codes.push(code); return execute(code) }
  const first = await bridge.handle(owner, request)
  assert.equal(first.kind, 'manual')
  assert.match(first.message, /官网原生话题待核对/)
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  assert.equal(p.title.value, '留白')
  assert.equal(p.body.innerText, p.draft.body)
  const before = results.length
  assert.equal((await bridge.handle(owner, request)).kind, 'manual', 'plain tags stay pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  const second = await bridge.handle(owner, request)
  assert.equal(second.kind, 'handover', second.message)
  assert.match(second.message, /已核对官网账号/)
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  assert.ok(!results.slice(before).includes('selected'))
  assert.ok(!results.slice(before).includes('written'))
  assert.ok(results.slice(before).includes('preview'))
  const leases = new Set(codes.map(code => /\{"id":"([0-9a-f-]{36})","deadline"/.exec(code)?.[1]).filter(Boolean))
  assert.equal(leases.size, 1, 'reverify keeps the original preparation lease')
  assert.equal((await bridge.handle(owner, request)).kind, 'manual', 'handover is not rerun')
  assert.equal(p.state.uploads, 1)
})

test('reverify stops on a changed creator and a revised payload stale to the preparation', async () => {
  const changed = await desktopFixture('red')
  assert.equal((await changed.bridge.handle(changed.owner, changed.request)).kind, 'manual')
  changed.p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  changed.p.state.account = 'bob'
  const account = await changed.bridge.handle(changed.owner, changed.request)
  assert.equal(account.kind, 'stale')
  assert.match(account.message, /账号/)
  assert.equal(changed.p.state.uploads, 1)
  assert.deepEqual(changed.p.state.fileEvents, ['input', 'change'])
  assert.ok(!changed.results.includes('preview'))

  const { bridge, owner, request, p, sample } = await desktopFixture('red')
  assert.equal((await bridge.handle(owner, request)).kind, 'manual')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  const { platform, workId, version, title, body, files, binding: { account: local } } = request
  const nextVersion = version + 1
  const nextTitle = '新标题'
  const digest = sha(JSON.stringify([platform, local, workId, nextVersion, nextTitle, body, files,
    files.map(file => sha(sample.assets.get(file)))]))
  assert.equal((await bridge.handle(owner, {
    ...request, version: nextVersion, title: nextTitle, binding: { account: local, digest },
  })).kind, 'stale')
  assert.equal((await bridge.handle(owner, request)).kind, 'stale')
  assert.equal(p.state.uploads, 1)
  assert.equal(p.title.value, '留白')
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
})

test('the desktop reverifies Douyin transcode and native topics without another upload or write', async () => {
  const { bridge, owner, request, p, results } = await desktopFixture('douyin')
  p.state.status = '检测通过'
  const first = await bridge.handle(owner, request)
  assert.equal(first.kind, 'manual')
  assert.match(first.message, /抖音最终转码结果待核对/)
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  const before = results.length
  p.state.status = '转码完成'
  const pending = await bridge.handle(owner, request)
  assert.equal(pending.kind, 'manual', 'plain tags stay pending')
  assert.match(pending.message, /官网原生话题待核对/)
  p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  const second = await bridge.handle(owner, request)
  assert.equal(second.kind, 'handover', second.message)
  assert.match(second.message, /已核对抖音账号/)
  assert.equal(p.state.uploads, 1)
  assert.deepEqual(p.state.fileEvents, ['input', 'change'])
  assert.ok(!results.slice(before).includes('selected'))
  assert.ok(!results.slice(before).includes('written'))
  assert.ok(results.slice(before).includes('preview'))
})

test('a retained file control does not excuse a changed video source or missing final result', async () => {
  const p = page('douyin')
  assert.equal(await p.run('check'), 'ready')
  assert.equal(await p.run('select'), 'selected')
  const selected = p.input.files
  p.showPreview()
  p.input.files = selected
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [label('#摄影', { 'data-challenge-id': '92' })]
  p.state.status = '作品未见异常'
  assert.equal(await p.run('verify'), 'transcode-pending')
  p.state.status = '转码完成'
  assert.equal(await p.run('verify'), 'matched')
  p.state.preview.currentSrc += '-other'
  assert.equal(await p.run('verify'), 'unavailable')
})

test('topic chips require a one-to-one mapping between trimmed native IDs and labels', async () => {
  const p = page()
  p.draft.body = '向左看 #摄影 #构图'
  await p.select()
  const uploads = p.state.uploads
  const leaseId = p.lease.id
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' }), label('#构图', { 'data-topic-id': '42' })]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': ' 42 ' }), label('#构图', { 'data-hashtag-id': '42' })]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [
    label('#摄影', { 'data-topic-id': '42', 'data-hashtag-id': '99' }),
    label('#构图', { 'data-topic-id': '31' }),
  ]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' }), label('#构图', { 'data-topic-id': '31' })]
  assert.equal(p.lease.id, leaseId)
  assert.equal(await p.run('verify'), 'preview')
  assert.equal(p.state.uploads, uploads)
  p.state.account = 'bob'
  const mismatch = await p.run('verify')
  assert.equal(mismatch, 'account-changed')
  assert.equal(p.state.uploads, uploads)
})

test('repeated topic labels require the same trimmed native ID and repair on the same lease', async () => {
  const p = page()
  p.draft.body = '向左看 #摄影 #构图 #摄影'
  await p.select()
  const uploads = p.state.uploads
  const leaseId = p.lease.id
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [
    label('#摄影', { 'data-topic-id': '42' }),
    label('#构图', { 'data-topic-id': '31' }),
    label('#摄影', { 'data-topic-id': '99' }),
  ]
  assert.equal(await p.run('verify'), 'topics-pending')
  p.state.chips = [
    label('#摄影', { 'data-topic-id': ' 42 ' }),
    label('#构图', { 'data-hashtag-id': '31' }),
    label('#摄影', { 'data-challenge-id': '42' }),
  ]
  assert.equal(p.lease.id, leaseId)
  assert.equal(await p.run('verify'), 'preview')
  assert.equal(p.state.uploads, uploads)
})

test('话题后的标点不属于原生话题标签', async () => {
  const p = page()
  p.draft.body = '向左看 #摄影，记录天光'
  await p.select()
  assert.equal(await p.run('write'), 'written')
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  assert.equal(await p.run('verify'), 'preview')
})

test('delimiter-normalized topics match on both sites without relaxing IDs or missing-topic checks', async () => {
  for (const site of ['red', 'douyin']) {
    const attr = site === 'red' ? 'data-topic-id' : 'data-challenge-id'
    const chip = (text, id) => label(text, { [attr]: id })
    const p = page(site)
    p.draft.body = '向左看 #摄影，记录天光 #风景。 #构图! #人像[话题]#'
    await p.select()
    if (site === 'douyin') p.state.status = '转码完成'
    assert.equal(await p.run('write'), 'written')
    const labels = ['#摄影', '#风景', '#构图', '#人像']
    p.state.chips = labels.map((text, i) => chip(text, String(42 + i)))
    assert.equal(await p.run('verify'), 'preview')
    p.state.chips = [chip('#摄', '42'), chip('#风景', '43'), chip('#构图', '44'), chip('#人像', '45')]
    assert.equal(await p.run('verify'), 'topics-pending')
    p.state.chips = labels.slice(0, 3).map((text, i) => chip(text, String(42 + i)))
    assert.equal(await p.run('verify'), 'topics-pending')
    p.state.chips = labels.map(text => label(text, {}))
    assert.equal(await p.run('verify'), 'topics-pending')
    p.state.chips = labels.map((text, i) => chip(text, String(42 + i)))
    p.state.account = 'bob'
    assert.equal(await p.run('verify'), 'account-changed')
  }
})

test('ambiguous punctuation and URL fragments keep full topic tokens and reject prefixes', async () => {
  for (const site of ['red', 'douyin']) {
    const attr = site === 'red' ? 'data-topic-id' : 'data-challenge-id'
    const topics = ['#section-2', '#f/2.8', '#A-B', '#C++', '#art.shop', '#人像[话题]abc']
    const p = page(site)
    p.draft.body = '参考 https://example.com/#section-2 参数 #f/2.8 #A-B #C++ #art.shop #人像[话题]abc'
    await p.select()
    if (site === 'douyin') p.state.status = '转码完成'
    assert.equal(await p.run('write'), 'written')
    p.state.chips = topics.map((text, i) => label(text, { [attr]: String(60 + i) }))
    assert.equal(await p.run('verify'), 'preview')
    for (const [index, prefix] of ['#section', '#f', '#A', '#C', '#art', '#人像'].entries()) {
      p.state.chips = topics.map((text, i) => label(i === index ? prefix : text, { [attr]: String(60 + i) }))
      assert.equal(await p.run('verify'), 'topics-pending', prefix)
    }
  }
})

test('desktop handover reaches completion with delimiter-normalized topics on both paired sites', async () => {
  for (const site of ['red', 'douyin']) {
    const { bridge, owner, request, p, sample, results } = await production(site)
    const body = '向左看 #摄影，记录天光 #风景。 #构图! #人像[话题]#'
    const files = request.files
    const digest = sha(JSON.stringify([site, request.binding.account, request.workId,
      request.version, request.title, body, files, files.map(file => sha(sample.assets.get(file)))]))
    sample.confirm = true
    const attr = site === 'red' ? 'data-topic-id' : 'data-challenge-id'
    p.state.chips = ['#摄影', '#风景', '#构图', '#人像'].map((text, i) => label(text, { [attr]: String(80 + i) }))
    const result = await bridge.handle(owner, { ...request, body, binding: { ...request.binding, digest } })
    assert.equal(result.kind, 'handover', site + result.message)
    assert.equal(p.state.uploads, 1)
    assert.deepEqual(p.state.fileEvents, ['input', 'change'])
    assert.equal(p.title.value, '留白')
    assert.equal(p.body.innerText, body)
    assert.ok(results.includes('preview'))
  }
})

test('Xiaohongshu Tiptap topic requires a distinct native ID and matching visible name', async () => {
  const p = page()
  await p.select()
  assert.equal(await p.run('write'), 'written')
  const topic = (data, text = '#摄影', attrs = {}, editable = false) => ({
    ...label(text, { 'data-topic': data, ...attrs }),
    children: [{ }], firstElementChild: { matches: s => s === 'span.content-hide', textContent: '[话题]#' },
    matches: selector => selector === '.tiptap-topic,[data-topic]'
      || (!editable && selector === 'a.tiptap-topic[data-topic][contenteditable=false]'),
  })
  const real = JSON.stringify({ name: '摄影', id: 'originalId', link: 'xhsdiscover://topic/v2/anotherId' })
  for (const chip of [
    topic('{'), topic('null'), topic('{"name":"摄影"}'), topic('{"name":"摄影","id":" "}'),
    topic('{"name":"其他","id":"other"}'), topic(real, '#其他'),
    topic(real, '#摄影', { 'data-topic-id': 'otherId' }), topic(real, '#摄影', {}, true),
  ]) {
    p.state.chips = [chip]
    assert.equal(await p.run('verify'), 'topics-pending')
  }
  p.state.chips = [topic(real)]
  assert.equal(await p.run('verify'), 'preview')
  assert.equal(await p.run('write'), 'occupied')
  p.state.chips.push(topic(real))
  assert.equal(await p.run('verify'), 'topics-pending')
})

test('native suggestion handling is confined to one account-bound Xiaohongshu write', () => {
  const lease = { id: 'draft', deadline: Date.now() + 1000, expectedAccountHash: 'a'.repeat(64) }
  for (const platform of ['red', 'douyin', 'x']) {
    const draft = { platform, title: '留白', body: '#摄影', files: ['photo.png'], version: 1, workId: 'lake' }
    for (const step of ['check', 'select', 'write', 'verify']) {
      for (const binding of [undefined, { ...lease, inspectWrite: true }, lease]) {
        const script = fillScript(draft, step, [], [], binding)
        if (platform === 'red' && step === 'write' && binding === lease) {
          assert.match(script, /document\.execCommand\('insertText', false, tag\)/)
          assert.match(script, /choice\.click\(\)/)
          assert.doesNotMatch(script, /requestSubmit|\.submit\(|navigator\.clipboard|document\.cookie/i)
          assert.equal(script.match(/\.click\s*\(/g)?.length, 1)
          assert.equal(script.match(/execCommand/g)?.length, 1)
        } else assert.doesNotMatch(script, /\.click\s*\(|execCommand/i)
      }
    }
  }
})

for (const site of ['red', 'douyin']) {
  test(site + ': an author can finish topics five minutes later without granting another write', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const { bridge, owner, request, p, sample, results } = await production(site)
    sample.confirm = true
    p.state.chips = []
    const first = await bridge.handle(owner, request)
    assert.equal(first.kind, 'manual')
    assert.match(first.message, /原生话题待核对/)
    assert.equal(first.canRecheck, true)
    const calls = results.length
    const prompts = sample.prompts.length
    const probes = sample.urls.length
    t.mock.timers.tick(300000)
    p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
    const second = await bridge.handle(owner, { ...request, readbackOnly: true })
    assert.equal(second.kind, 'handover', second.message)
    assert.equal(sample.prompts.length, prompts)
    assert.equal(sample.urls.length, probes + 2, 'read the same account before and after site evidence')
    assert.equal(p.state.uploads, 1)
    assert.deepEqual(p.state.fileEvents, ['input', 'change'])
    assert.ok(results.slice(calls).every(x => x === 'preview'))
    assert.equal((await bridge.handle(owner, { ...request, readbackOnly: true })).kind, 'stale')
    assert.equal((await bridge.handle(owner, request)).kind, 'manual')
  })

  test(site + ': a late readback cannot replace a caption or switch creators', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const { bridge, owner, request, p, results } = await desktopFixture(site)
    assert.equal((await bridge.handle(owner, request)).kind, 'manual')
    t.mock.timers.tick(300000)
    p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
    p.body.innerText = '改成从右向左'
    assert.notEqual((await bridge.handle(owner, request)).kind, 'handover')
    assert.equal(p.body.innerText, '改成从右向左')
    p.body.innerText = request.body
    p.state.account = 'bob'
    const changed = await bridge.handle(owner, { ...request, readbackOnly: true })
    assert.equal(changed.kind, 'stale')
    assert.equal(changed.canRecheck, undefined)
    assert.equal(p.state.uploads, 1)
    assert.equal(results.filter(x => x === 'written').length, 1)
  })
}

test('a pending Douyin topic does not keep the author waiting through another transcode cycle', async () => {
  const { bridge, owner, request, p, sample, results } = await desktopFixture('douyin')
  const first = await bridge.handle(owner, request)
  assert.match(first.message, /原生话题待核对/)
  assert.ok(sample.elapsed < 7000, 'the video is already transcoded')
  const before = sample.elapsed
  const again = await bridge.handle(owner, request)
  assert.match(again.message, /原生话题待核对/)
  assert.ok(sample.elapsed - before < 3500, 'explicit verification should give control back promptly')
  assert.equal(p.state.uploads, 1)
  assert.equal(results.filter(x => x === 'written').length, 1)
})

test('readback without a live written page never opens a new editor or resumes login', async () => {
  const { bridge, owner, request, p, sample } = await desktopFixture('red')
  const check = { ...request, readbackOnly: true }
  assert.equal((await bridge.handle(owner, check)).kind, 'stale')
  assert.equal(sample.views.length, 0)
  p.state.login = true
  const login = await bridge.handle(owner, request)
  assert.equal(login.waitingForLogin, true)
  assert.equal(login.canRecheck, undefined)
  p.state.login = false
  assert.equal((await bridge.handle(owner, check)).kind, 'stale')
  assertUntouched(p)
})

for (const cause of ['dock-hide', 'dock-close', 'other dock', 'suspended', 'navigated', 'changed URL', 'loading', 'source changed', 'revoked']) {
  test('readback leaves the current dock alone when the original page is invalid – ' + cause, async () => {
    const { bridge, owner, request, p, sample, results } = await desktopFixture('red')
    assert.equal((await bridge.handle(owner, request)).kind, 'manual')
    const check = { ...request, readbackOnly: true }
    if (cause.startsWith('dock-')) await bridge.handle(owner, { op: cause, platform: 'red', id: request.dock.id })
    if (cause === 'other dock') check.dock = { ...request.dock, id: crypto.randomUUID() }
    if (cause === 'suspended') bridge.suspend()
    if (cause === 'navigated') p.location.pathname = '/new/home'
    if (cause === 'changed URL') p.location.search = '?other'
    if (cause === 'loading') sample.views[0].wc.isLoadingMainFrame = () => true
    if (cause === 'source changed') sample.assets.delete(request.files[0])
    if (cause === 'revoked') p.execute('globalThis.revokedHandoff = globalThis.preparation.leaseId')
    const views = sample.views.length
    const visible = sample.visible
    const calls = results.length
    p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
    const result = await bridge.handle(owner, check)
    assert.equal(result.kind, 'stale', result.message)
    assert.equal(result.canRecheck, undefined)
    assert.equal(sample.views.length, views)
    assert.equal(sample.visible, visible)
    if (cause !== 'revoked') assert.equal(results.length, calls)
    assert.equal(p.state.uploads, 1)
    if (cause === 'other dock') {
      assert.equal((await bridge.handle(owner, { ...request, readbackOnly: true })).kind, 'handover')
    }
  })
}

test('only unresolved media evidence enables another readback on the original Douyin page', async () => {
  const { bridge, owner, request, p, sample } = await production('douyin')
  sample.confirm = true
  p.state.status = '检测通过'
  const first = await bridge.handle(owner, request)
  assert.equal(first.kind, 'manual')
  assert.equal(first.canRecheck, true)
  const check = { ...request, readbackOnly: true }
  const start = sample.elapsed
  const pending = await bridge.handle(owner, check)
  assert.equal(pending.canRecheck, true)
  assert.ok(sample.elapsed - start < 3500)
  sample.ids = ['other']
  p.state.status = '转码完成'
  const result = await bridge.handle(owner, check)
  assert.equal(result.kind, 'stale')
  assert.equal(result.canRecheck, undefined)
  assert.equal(sample.prompts.length, 1)
  assert.equal(p.state.uploads, 1)
})

test('a selected file alone does not authorize a readback after an account change', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  p.state.observe = state => { if (state === 'selected') sample.ids = ['9876543210'] }
  const stopped = await bridge.handle(owner, request)
  assert.equal(stopped.kind, 'stale')
  assert.equal(stopped.canRecheck, undefined)
  const probes = sample.urls.length
  const next = await bridge.handle(owner, { ...request, readbackOnly: true })
  assert.equal(next.kind, 'stale')
  assert.equal(sample.urls.length, probes)
  assert.equal(p.body.innerText, '')
  assert.equal(p.state.uploads, 1)
})

test('pending topics do not offer another check after a dashboard account change', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  p.state.chips = []
  p.state.observe = state => { if (state === 'topics-pending') sample.ids = ['9876543210'] }
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'stale')
  assert.equal(result.canRecheck, undefined)
  assert.equal(p.state.uploads, 1)
})

test('a readback cannot complete while the editor navigates during the last account check', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  p.state.chips = []
  assert.equal((await bridge.handle(owner, request)).canRecheck, true)
  p.state.chips = [label('#摄影', { 'data-topic-id': '42' })]
  const probes = sample.urls.length
  sample.onLoad = () => {
    if (sample.urls.length === probes + 2) sample.views[0].wc.isLoadingMainFrame = () => true
  }
  const result = await bridge.handle(owner, { ...request, readbackOnly: true })
  assert.equal(result.kind, 'stale')
  assert.equal(result.canRecheck, undefined)
  assert.equal(p.state.uploads, 1)
})

test('closing the dock during readback cancels that check without changing the site', async () => {
  const { bridge, owner, request, p, sample } = await production('red')
  sample.confirm = true
  p.state.chips = []
  assert.equal((await bridge.handle(owner, request)).canRecheck, true)
  sample.onLoad = () => bridge.handle(owner, { op: 'dock-close', platform: 'red', id: request.dock.id })
  const result = await bridge.handle(owner, { ...request, readbackOnly: true })
  assert.equal(result.kind, 'stale')
  assert.equal(result.canRecheck, undefined)
  assert.equal(sample.visible, false)
  assert.equal(p.state.uploads, 1)
})

test('the isolated editor rejects every non-verification step on a readback lease', async () => {
  const p = page('red')
  assert.equal(await p.run('check'), 'ready')
  p.lease.readbackOnly = true
  assert.equal(await p.run('check'), 'unavailable')
  assert.equal(await p.run('select'), 'unavailable')
  assertUntouched(p)
  delete p.lease.readbackOnly
  assert.equal(await p.run('select'), 'selected')
  p.showPreview()
  p.lease.readbackOnly = true
  assert.equal(await p.run('write'), 'unavailable')
  assert.equal(p.title.value, '')
  assert.equal(p.body.innerText, '')
})

test('a cold Douyin dashboard may render its unique ID after the first ten observations', async () => {
  const { bridge, owner, request, sample, p } = await production('douyin')
  const probe = sample.probe
  let reads = 0
  sample.probe = (...args) => ++reads <= 12 ? undefined : probe(...args)
  sample.confirm = true
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'handover', result.message)
  assert.equal(sample.prompts.length, 1)
  assert.equal(p.state.uploads, 1)
})

test('a blank first Douyin dashboard gets one clean read, never a second file selection', async () => {
  const { bridge, owner, request, sample, p } = await production('douyin')
  const probe = sample.probe
  sample.probe = (...args) => sample.urls.length === 1 ? undefined : probe(...args)
  sample.confirm = true
  const result = await bridge.handle(owner, request)
  assert.equal(result.kind, 'handover', result.message)
  assert.equal(sample.urls.length, 5)
  assert.equal(sample.prompts.length, 1)
  assert.equal(p.state.uploads, 1)
})

test('only a missing Douyin header can get a fresh view and only once', async () => {
  for (const mode of ['empty', 'red', 'malformed', 'ambiguous', 'login', 'redirect']) {
    const { bridge, owner, request, sample, p } = await production(mode === 'red' ? 'red' : 'douyin')
    if (mode === 'empty' || mode === 'red') sample.ids = []
    if (mode === 'malformed') sample.ids = ['bad id']
    if (mode === 'ambiguous') sample.ids.push('other')
    if (mode === 'login') sample.login = true
    if (mode === 'redirect') sample.redirect = 'https://invalid.example/'
    await bridge.handle(owner, request)
    assert.equal(sample.urls.length, mode === 'empty' ? 2 : 1, mode)
    assert.equal(sample.prompts.length, 0)
    assert.equal(p.state.uploads, 0)
  }
})

test('pre-upload failure allows retry only until attachment selection begins', async () => {
  for (const site of ['red', 'douyin']) {
    const { bridge, owner, request, sample, p } = await desktopFixture(site)
    sample.execute = async () => 'hidden'
    const early = await bridge.handle(owner, request)
    assert.equal(early.notSubmitted, true)
    assertUntouched(p)
    let calls = 0
    sample.execute = async () => ++calls === 1 ? 'ready' : 'unavailable'
    const ambiguous = await bridge.handle(owner, request)
    assert.equal(ambiguous.notSubmitted, undefined)
    assert.equal(ambiguous.kind, 'manual')
    assert.ok(calls >= 2)
  }
})
