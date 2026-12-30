/** Destination and draft boundary. No requests reach the real platforms. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseHandoff, destination, allowedPage, eligibleEditor, fillScript } from '../src/studio-platforms.ts'
const request = {
  op: 'compose', platform: 'x', version: 2, workId: 'sample-1',
  title: 'title', body: '春天\n>&text=“你好”\n</script> #摄影', files: [],
}
const image = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'
const movie = image.replace('.png', '.mp4')

// A paste transaction may carry only the selected text in a fresh in-memory
// DataTransfer. The system clipboard and submission APIs remain off limits.
function assertIsolated(script) {
  const transaction = "new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true, composed: true })"
  if (script.includes(transaction)) {
    assert.match(script, /const transfer = new DataTransfer\(\)\s+transfer\.setData\('text\/plain', text\)\s+if \(!node\.dispatchEvent\(new ClipboardEvent/)
  }
  assert.doesNotMatch(script.replace(transaction, ''), /\.click\s*\(|\.submit\s*\(|requestSubmit|clipboard|localStorage|document\.cookie|execCommand/i)
}

test('isolated editor transaction never authorizes clipboard access or submission', () => {
  const plan = parseHandoff({...request, platform:'douyin', files:[image]})
  for (const step of ['check','select','write','verify']) {
    const code = fillScript(plan,step)
    assertIsolated(code)
    for (const unsafe of ['navigator.clipboard.readText()', 'window.clipboardData', 'document.execCommand("paste")',
      'form.requestSubmit()', 'button.click()', 'form.submit()', 'document.cookie', 'window.localStorage']) {
      assert.throws(() => assertIsolated(code + unsafe))
    }
  }
})

test('X opens only the official intent with UTF-8 text, never leaks the local title or arbitrary destination', () => {
  const parsed = parseHandoff({ ...request, url: 'https://not-a-platform.invalid' })
  const url = new URL(destination(parsed))
  assert.equal(url.origin + url.pathname, 'https://x.com/intent/tweet')
  assert.deepEqual([...url.searchParams], [['text', request.body]])
  for (const platform of ['red', 'douyin', 'x']) {
    const url = destination({ op: 'dashboard', platform })
    assert(allowedPage(platform, url))
    assert(!eligibleEditor(platform, url))
    for (const invalid of ['https://x.com.example.org/', 'https://other@x.com/', 'http://x.com/', 'https://x.com:8080/', 'file:///tmp/a', 'javascript:bad()']) {
      assert(!allowedPage(platform, invalid))
      assert(!eligibleEditor(platform, invalid))
    }
  }
  assert(eligibleEditor('red', 'https://creator.xiaohongshu.com/publish/publish?target=image'))
  assert(eligibleEditor('douyin', 'https://creator.douyin.com/creator-micro/content/post/video'))
  assert(!eligibleEditor('red', 'https://creator.xiaohongshu.com/login'))
  assert(!eligibleEditor('x', 'https://x.com/messages/compose'))
  assert(!eligibleEditor('red', 'https://creator.xiaohongshu.com/publish/publish-fake'))
})

test('do not deliver a partial, invalid or mixed revision', () => {
  for (const patch of [{ platform: 'toString' }, { platform: 'red', files: [] }, { platform: 'douyin', files: [] },
    { files: ['../../source.png'] }, { files: [image, image] }, { files: [image, movie] }, { files: [movie.replace('mp4', 'docx')] },
    { files: [null] }, { version: 0 }, { version: -3 }, { workId: '' }, { body: '    ' }, { body: 'a'.repeat(281) }]) {
    assert.throws(() => parseHandoff({ ...request, ...patch }))
  }
  for (const [platform, file] of [['red', image], ['douyin', movie], ['douyin', image], ['x', image]]) {
    const plan = parseHandoff({ ...request, platform, files: [file] })
    assert.deepEqual(plan.files, [file])
    const script = fillScript(plan, 'check')
    assertIsolated(script)
  }
})

test('dashboard requests still discard content and do not match editors', () => {
  const extras = { bilibili: 'member.bilibili.com', kuaishou: 'cp.kuaishou.com', channels: 'channels.weixin.qq.com', wechat: 'mp.weixin.qq.com' }
  for (const [platform, host] of Object.entries(extras)) {
    const dashboard = parseHandoff({ ...request, platform, op: 'dashboard', url: 'https://example.com', files: [image] })
    assert.deepEqual(dashboard, { platform, op: 'dashboard' })
    assert.equal(new URL(destination(dashboard)).host, host)
    assert(allowedPage(platform, destination(dashboard)))
    assert(!allowedPage(platform, 'https://' + host + '.example.com/'))
    assert(!eligibleEditor(platform, destination(dashboard)))
    assert(!eligibleEditor(platform, 'https://' + host + '/publish/publish'))
  }
})

test('a saved media draft opens a fixed creator route, never a submit action', () => {
  const cases = {
    red: [image, 'https://creator.xiaohongshu.com/publish/publish?target=image'],
    douyin: [image, 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3'],
    bilibili: [movie, 'https://member.bilibili.com/platform/upload/video/frame'],
    kuaishou: [movie, 'https://cp.kuaishou.com/article/publish/video'],
    channels: [movie, 'https://channels.weixin.qq.com/platform/post/create'],
    tiktok: [movie, 'https://www.tiktok.com/tiktokstudio/upload'],
    wechat: [image, 'https://mp.weixin.qq.com/'],
    youtube: [movie, 'https://studio.youtube.com/'],
    instagram: [image, 'https://www.instagram.com/'],
  }
  for (const [platform, [file, target]] of Object.entries(cases)) {
    const plan = parseHandoff({ ...request, platform, files: [file] })
    assert.equal(destination(plan), target)
    assert.equal(eligibleEditor(platform, target), !['wechat','instagram','youtube'].includes(platform))
    assert(!eligibleEditor(platform, new URL('/invalid/path', target).href))
    assertIsolated(fillScript(plan, 'write'))
    for (const reviewed of [true, false]) {
      assert.deepEqual(parseHandoff({ ...request, reviewed, platform, files: [file] }), plan)
    }
    assert.throws(() => parseHandoff({ ...request, platform, files: [file], op: 'publish' }))
    if (file === movie) assert.throws(() => parseHandoff({ ...request, platform, files: [image] }))
  }
  assert.equal(destination(parseHandoff({ ...request, platform:'douyin',files:[movie] })), 'https://creator.douyin.com/creator-micro/content/upload')
  assert.throws(() => parseHandoff({ ...request, platform:'wechat', files:[movie] }))
  assert(eligibleEditor('wechat','https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit'))
  assert(!eligibleEditor('wechat','https://mp.weixin.qq.com/cgi-bin/appmsg?action=masssend'))
  assert(!eligibleEditor('youtube','https://studio.youtube.com/video/old/edit'))
  assert(!eligibleEditor('instagram','https://www.instagram.com/direct/inbox'))
})

test('retry after login returns from the creator home only before the first attachment', async () => {
  const { resumeFromHome } = await import('../src/studio-platforms.ts')
  const home = 'https://creator.douyin.com/creator-micro/home'
  const fresh = { selected: false, filled: false }
  assert.equal(resumeFromHome('douyin', home, fresh), true)
  assert.equal(resumeFromHome('douyin', home, { ...fresh, selected: true }), false)
  assert.equal(resumeFromHome('douyin', home, { ...fresh, filled: true }), false)
  for (const url of [home + '#edit', home + '?draft=1', home + '/editor', 'about:blank',
    'https://creator.douyin.com/login', 'https://creator.douyin.com/creator-micro/content/post/image',
    'https://other.example/creator-micro/home']) assert.equal(resumeFromHome('douyin', url, fresh), false)
  assert.equal(resumeFromHome('red', home, fresh), false)
})

test('a hidden embedded editor stops before inspecting the page', async () => {
  const { runInNewContext } = await import('node:vm')
  const draft = parseHandoff({ ...request, platform: 'red', files: [image] })
  const document = { visibilityState: 'hidden', querySelectorAll: () => { throw Error('Touched hidden editor') } }
  const lease = { id: 'lease', deadline: Date.now() + 20000 }
  assert.equal(await runInNewContext(fillScript(draft, 'check', [], [], lease), { document }), 'hidden')
  assert.equal(await runInNewContext(fillScript(draft, 'select', [], [], lease), { document }), 'unavailable')
})

test('a revoked or expired embedded handoff never mutates a live page', async () => {
  const { runInNewContext } = await import('node:vm')
  const draft = parseHandoff({ ...request, platform: 'red', files: [image] })
  const location = new URL(destination(draft))
  for (const step of ['select', 'write']) {
    for (const revoked of [true, false]) {
      const lease = { id: 'lease', deadline: Date.now() + (revoked ? 20000 : -1000) }
      const document = { visibilityState: 'visible', querySelectorAll: () => { throw Error('Touched stale editor') } }
      const world = { URLSearchParams, location, document, revokedHandoff: revoked ? lease.id : '' }
      world.window = world.top = world
      assert.equal(await runInNewContext(fillScript(draft, step, [], [], lease), world), 'unavailable')
    }
  }
})
