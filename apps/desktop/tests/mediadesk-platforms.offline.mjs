/** Explicit Electron fixture. All creator sessions replace HTTPS before any windows load. */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, nativeImage, session } from 'electron'
import { StudioPlatforms } from '../lib/types/studio-platform-windows.js'

import { createHash } from 'node:crypto'
const sha = b => createHash('sha256').update(b).digest('hex')
function prepared(req, bytes, account = 'default') {
  const { platform, workId, version, title, body, files } = req
  const digest = sha(JSON.stringify([platform, account, workId, version, title, body, files, bytes.map(sha)]))
  return { ...req, binding: { account, digest } }
}

const root = mkdtempSync(join(tmpdir(), 'creator-platforms-offline-'))
app.setPath('userData', root)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.commandLine.appendSwitch('disable-background-networking')
app.on('window-all-closed', () => {})
const body = '雨后的云，还有 <b>光</b>\n#测试'
const title = '这一秒的风'
const file = 'MediaDesk-11111111-1111-4111-8111-111111111111'
const png = file + '.png', movie = file + '.mp4'
const sample = { op: 'compose', version: 3, workId: 'work-1', title, body }
let mode = 'empty'
const paused = Promise.withResolvers()
const resume = Promise.withResolvers()
function fixture(platform, url) {
  const editors = {
    bilibili: '<input placeholder="请输入标题"><div class="ql-editor" contenteditable="true"></div>',
    douyin: '<input placeholder="添加作品标题"><div class="zone-container" contenteditable="true"><div data-line-wrapper="true"><br></div></div>',
    kuaishou: '<div contenteditable="true" data-placeholder="添加作品描述"></div>',
    channels: '<input placeholder="填写短标题"><div class="input-editor" contenteditable="true"></div>',
    wechat: '<input id="title"><div class="ProseMirror" contenteditable="true"></div>',
    tiktok: '<div class="public-DraftEditor-content" contenteditable="true"></div>',
    instagram: '<div contenteditable="true" aria-label="Write a caption..."></div>',
    youtube: '<div id="title-textarea"><input placeholder="标题"></div><div id="description-textarea"><div id="textbox" contenteditable="true"></div></div>',
  }
  if (['rendered','swapped','restored'].includes(mode)) {
    editors.douyin = '<input placeholder="添加作品标题"><div contenteditable="true" class="zone-container editor-kit-container"><div class="ace-line" data-node="true"><div data-line-wrapper="true"><span data-leaf="true"><span data-string="true" data-enter="true">\u200b</span></span></div></div></div>'
  }
  if (mode === 'paragraphs') editors.red = '<input placeholder="请输入标题"><div class="tiptap ProseMirror" contenteditable="true"><p><br></p></div>'
  const field = editors[platform] ?? (platform === 'x' ? '<div data-testid="tweetTextarea_0" contenteditable="true"></div>'
    : '<input placeholder="请输入标题"><div class="' + (platform === 'red' ? 'tiptap' : 'zone-container') + '" contenteditable="true"></div>')
  const init = platform === 'x' ? "field.innerText = new URL(location.href).searchParams.get('text') || ''"
    : mode === 'restored' ? "field.append('原有文字')" : mode === 'occupied' ? "field.innerText = '官网原有草稿'" : ''
  if (mode === 'jump' && url.includes('/unavailable')) return '请重新登录'
  const intercept = mode === 'paragraphs' ? `field.onpaste = e => {
    e.preventDefault()
    field.replaceChildren(...e.clipboardData.getData('text/plain').split('\\n').map(text => {
      const p = document.createElement('p')
      p.append(text || document.createElement('br'))
      return p
    }))
    getSelection().collapse(field,field.childNodes.length)
    if (field.innerText.includes('用户选区')) getSelection().selectAllChildren(field)
    // The creator can reapply its caret after rendering hashtag decorations.
    if (field.innerText.includes('#山间')) setTimeout(() => getSelection().collapse(field,field.childNodes.length), 270)
  }` : mode === 'rendered' && platform === 'douyin' ? `field.onpaste = e => {
    e.preventDefault()
    const line = field.firstChild
    field.replaceChildren(...e.clipboardData.getData('text/plain').split('\\n').map(text=>{
      const copy = line.cloneNode(true)
      copy.querySelector('[data-leaf]').prepend(text)
      return copy
    }))
    getSelection().collapse(field,field.childNodes.length)
  }` : mode === 'cancel' ? "field.onbeforeinput = e => e.preventDefault();"
    : mode === 'filled' ? "field.onbeforeinput = () => { field.innerText = '自动恢复的文字' };"
      : mode === 'embedded' ? "field.innerHTML = '<p><img alt=existing></p>';" : ''
  const handler = ['rendered','swapped','restored','paragraphs'].includes(mode) ? `e=>{
    uploads++
    const files=[...e.target.files]
    e.target.value=''
    if (${mode === 'swapped'}) files.reverse()
    for(const f of files){
      const box=document.createElement('div')
      box.className='img-container'
      box.innerHTML='<div class="${platform === 'red' ? 'format-img' : 'img-test'}"><img class="preview"></div>'
      box.querySelector('img').src=URL.createObjectURL(f)
      document.body.append(box)
    }
  }` : mode === 'short' ? 'e=>{uploads++; const dt=new DataTransfer(); for (const file of [...e.target.files].slice(0,-1)) dt.items.add(file); e.target.files=dt.files}'
    : mode === 'jump' ? '()=>{uploads++;location.replace("/unavailable")}' : '()=>uploads++'
  if (mode === 'login' && !url.includes('/login')) return '<script>location.replace("/login")</script>'
  if (mode === 'login') return '登录'
  const wrap = mode === 'douyin-login' ? '<div class="douyin-login-container-sl0M7z">扫码登录</div>' : mode === 'overlay' ? '<div class="login-mask">登录</div>' : platform === 'wechat' ? '<div id="js_editor">' : platform === 'youtube' ? '<ytcp-uploads-dialog>' : platform === 'instagram' ? '<div role="dialog">' : ''
  return '<!doctype html><meta charset=utf-8><body><h2>Offline creator fixture</h2>' + wrap + '<input type=file multiple accept="image/*,video/*">'
    + field + '<button onclick="posted++">发布</button><script>let posted=0,uploads=0; const field=document.querySelector("[contenteditable]");'
    + 'document.querySelector("[type=file]").onchange=' + handler + ';' + init + ';' + intercept + '</script>'
}

async function run() {
  const engine = new StudioPlatforms(root)
  for (const platform of ['red', 'x', 'douyin', 'bilibili', 'kuaishou', 'channels', 'wechat', 'tiktok', 'instagram', 'youtube']) {
    const profile = session.fromPartition('persist:mediadesk-creator-' + platform)
    profile.protocol.handle('https', async request => {
      if (mode === 'pause') {
        paused.resolve()
        await resume.promise
      }
      return new Response(fixture(platform, request.url), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
    })
    assert(profile.protocol.isProtocolHandled('https'))
  }
  // Keep the offline fixture visible while swapping views. macOS occlusion hides background renderers.
  const owner = new BrowserWindow({ show: true, width: 1280, height: 850, alwaysOnTop: true })
  const dock = { id: crypto.randomUUID(), x: 665, y: 120, width: 590, height: 650 }
  const needsBinding = req => req.op === 'compose' && ['red', 'douyin'].includes(req.platform)
  const handle = req => {
    if (needsBinding(req)) req = prepared(req, req.files.map(name => readFileSync(join(root, name))))
    return engine.handle(owner, ['compose','dashboard','focus'].includes(req.op) ? { dock, ...req } : req)
  }
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  writeFileSync(join(root, png), image)
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=15',
    '-t', '0.5', '-c:v', 'libx264', join(root, movie)])
  const current = () => {
    const other = BrowserWindow.getAllWindows().find(w => w !== owner)
    if (other) return other
    const views = owner.contentView.children.filter(c => c.webContents && c.webContents !== owner.webContents)
    const view = views.find(c => c.getVisible()) ?? views[0]
    assert(view, 'missing creator view')
    return { webContents: view.webContents, isVisible: () => view.getVisible(),
      loadURL: url => view.webContents.loadURL(url), destroy: () => {
        const closed = once(view.webContents, 'destroyed')
        view.webContents.close()
        return closed
      } }
  }
  const inspect = () => current().webContents.executeJavaScript("({title: document.querySelector('input:not([type=file])')?.value, text: field.innerText, posted, uploads, sizes: [...document.querySelector('input[type=file]').files].map(f=>f.size), bridge: typeof window.mediaDeskMedia, runtime: typeof window.require})")
  for (const [platform, files] of [['red', [png]], ['douyin', [movie]], ['douyin', [png]], ['x', []]]) {
    const req = { ...sample, platform, files }
    const status = await handle(req)
    assert.equal(status.kind, 'handover', platform + ': ' + status.message)
    if (platform === 'red' || platform === 'douyin') {
      assert.equal(BrowserWindow.getAllWindows().length, 1, 'creator must not cover the studio with a new window')
      const original = current().webContents
      await handle({ op: 'dock-hide', platform, id: dock.id })
      assert.equal(current().isVisible(), false)
      await handle({ op: 'focus', platform })
      assert.equal(current().webContents, original)
      assert.equal(current().isVisible(), true)
    }
    const actual = await inspect()
    assert.equal(actual.posted, 0)
    assert.equal(actual.bridge, 'undefined')
    assert.equal(actual.runtime, 'undefined')
    assert.equal(actual.text, body)
    if (platform !== 'x') assert.equal(actual.title, title)
    assert.equal(actual.uploads, files.length)
    assert.deepEqual(actual.sizes, files.map(name => readFileSync(join(root, name)).length))
    assert.equal((await handle(req)).kind, 'manual')
    assert.equal((await handle({ ...req, version: 4 })).kind, needsBinding(req) ? 'stale' : 'manual')
    assert.deepEqual(await inspect(), actual)
    assert.equal((await handle({ op: 'clear', platform, account: 'default', confirmed: true })).kind, 'manual')
    await current().destroy()
    assert.equal((await handle({ op: 'clear', platform, account: 'default', confirmed: true })).kind, 'cleared')
    console.log('PASS', platform, files[0]?.split('.').at(-1) ?? 'text', 'preparation, duplicate suppression, no post, isolated session')
  }
  const eight = Array.from({length:8}, (_,i) => {
    const name = file.slice(0,-1) + String(i) + '.png'
    const bytes = nativeImage.createFromBitmap(Buffer.from([0,0,10+i*30,255]),{width:1,height:1}).toPNG()
    writeFileSync(join(root,name),bytes)
    return name
  })
  // Opening the dashboard alone must not transfer even one byte of the post.
  mode = 'empty'
  const redDashboard = await handle({ op:'dashboard', platform:'red' })
  assert.equal(redDashboard.kind, 'opened')
  const dashboardView = current().webContents
  assert.equal((await inspect()).uploads, 0)
  const four = { ...sample, platform:'red', files:eight.slice(0,4) }
  assert.equal((await handle(four)).kind, 'handover')
  const photoPage = await inspect()
  assert.equal(photoPage.posted, 0)
  assert.equal(photoPage.title, title)
  assert.equal(photoPage.text, body)
  assert.equal(photoPage.uploads, 1)
  assert.notEqual(current().webContents, dashboardView)
  assert.equal(owner.contentView.children.filter(c => c.webContents && c.webContents !== owner.webContents && c.getVisible()).length, 1)
  const order = await current().webContents.executeJavaScript("Promise.all([...document.querySelector('input[type=file]').files].map(async f => Array.from(new Uint8Array(await f.arrayBuffer()))))")
  assert.deepEqual(order, four.files.map(f => Array.from(readFileSync(join(root,f)))))
  await current().destroy()
  await handle({ op:'dashboard', platform:'red' })
  assert.equal(current().webContents, dashboardView)
  assert.equal((await inspect()).uploads, 0)
  await current().destroy()
  console.log('PASS Xiaohongshu dashboard to four-photo handoff, same dock, no dashboard writes or publish')
  mode = 'paragraphs'
  const paragraphs = { ...sample, platform: 'red', files: eight.slice(0, 3), body: '首段。\n\n#雨后 #山间' }
  const cursor = () => current().webContents.executeJavaScript(`(() => {
    const sel = getSelection()
    if (!sel.isCollapsed) return 'selection'
    return sel.anchorNode === document.createTreeWalker(field, NodeFilter.SHOW_TEXT).nextNode()
      && sel.anchorOffset === 0 ? 'start' : 'other'
  })()`)
  const paragraphResult = await handle(paragraphs)
  assert.equal(paragraphResult.kind, 'handover', 'a blank paragraph must round-trip: ' + paragraphResult.message)
  assert.equal((await inspect()).uploads, 1)
  assert.equal((await inspect()).posted, 0)
  assert.equal(await cursor(),'start','keep topic suggestions off the image strip')
  await current().destroy()
  for (const [text, position] of [['用户选区 #测试', 'selection'], ['普通正文', 'other']]) {
    const result = await handle({...paragraphs, body:text})
    assert.equal(result.kind,'handover',position + ' ' + result.message)
    assert.equal(await cursor(),position)
    assert.equal((await inspect()).posted,0)
    await current().destroy()
  }
  mode = 'empty'
  const full = {...sample, platform:'red', files:eight }
  const handover = await handle(full)
  assert.equal(handover.kind,'handover',handover.message)
  const good = await inspect()
  assert.equal(good.text,body)
  assert.equal(good.title,title)
  assert.equal(good.posted,0)
  assert.equal(good.uploads,1)
  const pixels = await current().webContents.executeJavaScript("Promise.all([...document.querySelector('input[type=file]').files].map(async f=>Array.from(new Uint8Array(await f.arrayBuffer()))))")
  assert.deepEqual(pixels,eight.map(f=>Array.from(readFileSync(join(root,f)))))
  await current().destroy()
  for (const platform of ['douyin','red']) {
    for (mode of ['rendered','swapped','restored']) {
      const req = {...sample, platform, files:eight.slice(0,3)}
      const status = await handle(req)
      assert.equal(status.kind,mode === 'rendered' ? 'handover' : 'manual',platform + '/' + mode + ' ' + status.message)
      const page = await inspect()
      assert.equal(page.posted,0)
      assert.equal(page.uploads,mode === 'restored' ? 0 : 1)
      if (mode === 'rendered') {
        if (platform === 'douyin') assert.equal(await cursor(),'start','dismiss topic menu without choosing a suggestion')
        assert.match(status.message,/缩略图/)
        assert.equal(page.text.replace(/\u200b/g,''),body)
        assert.equal(page.title,title)
      }
      if (mode === 'restored') assert.match(page.text,/原有文字/)
      assert.equal((await handle(req)).kind,'manual')
      assert.deepEqual(await inspect(),page)
      await current().destroy()
    }
  }
  console.log('PASS cleared file control, ordered thumbnails, swapped images, blank placeholder and restored copy')
  mode = 'short'
  const incomplete = await handle(full)
  const short = await inspect()
  assert.equal(short.text,'')
  assert.equal(short.title,'')
  assert.equal(short.sizes.length,7)
  assert.equal(short.posted,0)
  assert.equal(incomplete.kind,'manual')
  assert.equal((await handle(full)).kind,'manual')
  assert.deepEqual(await inspect(),short)
  await current().destroy()
  console.log('PASS eight ordered PNGs and title/body/tags, missing eighth file stops before writing copy')
  mode = 'occupied'
  const red = { ...sample, files: [png], platform: 'red' }
  assert.equal((await handle(red)).kind, 'manual')
  const actual = await inspect()
  assert.equal(actual.text, '官网原有草稿')
  assert.equal(actual.uploads, 0)
  assert.equal(actual.posted, 0)
  await current().destroy()
  for (mode of ['cancel', 'filled', 'embedded']) {
    assert.equal((await handle(red)).kind, 'manual')
    const outcome = await inspect()
    assert.equal(outcome.posted, 0)
    if (mode === 'filled') assert.equal(outcome.text, '自动恢复的文字')
    else assert.equal(outcome.text.trim(), '')
    if (mode === 'embedded') assert.equal(outcome.uploads, 0)
    await current().destroy()
  }
  console.log('PASS cancelled input, restored draft on beforeinput and embedded media')
  mode = 'overlay'
  assert.equal((await handle(red)).kind,'manual')
  const overlay = await inspect()
  assert.equal(overlay.uploads,0)
  assert.equal(overlay.posted,0)
  assert.equal(overlay.text,'')
  await current().destroy()
  mode = 'pause'
  const pending = handle(red)
  await paused.promise
  engine.suspend()
  resume.resolve()
  assert.equal((await pending).kind,'manual')
  assert.equal(current().isVisible(),false)
  const interrupted = current().webContents
  if (interrupted.getURL().startsWith('https://')) {
    const result = await inspect()
    assert.equal(result.uploads,0)
    assert.equal(result.posted,0)
    assert.equal(result.text,'')
  } else {
    assert.ok(['','about:blank'].includes(interrupted.getURL()))
    assert.equal(interrupted.isLoading(),false)
  }
  await current().destroy()
  console.log('PASS login overlay and switching project while page is loading block all writes')
  mode = 'douyin-login'
  const loggedOut = await handle({ ...red, platform: 'douyin' })
  assert.equal(loggedOut.kind, 'manual')
  assert.match(loggedOut.message, /登录抖音.*自动继续填入/)
  assert.equal(loggedOut.waitingForLogin,true)
  const dyProbe = {op:'dock-login',platform:'douyin',id:dock.id}
  assert.equal((await handle(dyProbe)).kind,'waiting')
  assert.equal((await handle({...dyProbe,platform:'red'})).kind,'stale')
  assert.equal((await inspect()).uploads,0)
  assert.equal((await inspect()).text.trim(),'')
  await current().destroy()
  mode = 'login'
  const redirected = await handle(red)
  assert.equal(redirected.kind, 'manual')
  assert.match(redirected.message, /登录小红书/)
  assert.equal(redirected.waitingForLogin,true)
  const probe = { op:'dock-login',platform:'red',id:dock.id }
  assert.equal((await handle(probe)).kind,'waiting')
  assert.equal((await handle({ ...probe,id:crypto.randomUUID() })).kind,'stale')
  mode = 'empty'
  await current().loadURL('https://creator.xiaohongshu.com/publish/publish?target=image')
  const ready = async request => {
    for (let i = 0; i < 20 && (await handle(request)).kind === 'waiting'; i++) {
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal((await handle(request)).kind,'ready')
  }
  await ready(probe)
  assert.equal((await inspect()).uploads,0)
  assert.equal((await handle(red)).kind,'handover')
  assert.equal((await handle(probe)).kind,'stale')
  const recovered = await inspect()
  assert.equal(recovered.uploads,1)
  assert.equal(recovered.text,body)
  assert.equal(recovered.posted,0)
  await current().destroy()
  console.log('PASS occupied field and login interruption')
  mode = 'login'
  const resumeDraft = { ...red, platform: 'douyin' }
  assert.equal((await handle(resumeDraft)).kind, 'manual')
  mode = 'empty'
  await current().loadURL('https://creator.douyin.com/creator-micro/home')
  await ready(dyProbe)
  assert.equal((await handle(resumeDraft)).kind, 'handover')
  assert.equal((await handle(dyProbe)).kind,'stale')
  assert.equal((await inspect()).posted,0)
  assert.equal((await inspect()).uploads, 1)
  await handle({ op:'dock-close', platform:'douyin', id:dock.id })
  assert.equal((await handle({ op:'focus', platform:'douyin' })).kind, 'manual')
  mode = 'jump'
  assert.equal((await handle(red)).kind, 'manual')
  mode = 'empty'
  await current().loadURL('https://creator.xiaohongshu.com/publish/publish')
  assert.equal((await handle(red)).kind, 'manual')
  const retry = await inspect()
  assert.equal(retry.text, '')
  assert.equal(retry.uploads, 0)
  assert.equal(retry.posted, 0)
  await current().destroy()
  console.log('PASS no writes after an ambiguous upload')
  for (const platform of ['bilibili', 'kuaishou', 'channels', 'wechat', 'tiktok', 'instagram', 'youtube']) {
    const files = ['instagram','wechat'].includes(platform) ? [png] : [movie]
    const request = { ...sample, platform, files }
    assert.equal((await handle({ ...request, version:0 })).kind, 'error')
    assert.equal((await handle({ ...request, op: 'dashboard' })).kind, 'opened')
    const observed = await inspect()
    assert.equal(observed.uploads, 0)
    assert.equal(observed.posted, 0)
    assert.equal(observed.text, '')
    assert.equal(observed.bridge, 'undefined')
    await current().destroy()
    assert.equal((await handle({ op: 'clear', platform, account: 'default', confirmed: true })).kind, 'cleared')
    const editors = { wechat:'https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit',
      instagram:'https://www.instagram.com/create/select/', youtube:'https://studio.youtube.com/channel/UCsample/videos/upload' }
    let outcome = await handle(request)
    if (editors[platform]) {
      assert.equal(outcome.kind,'manual')
      assert.equal((await inspect()).uploads,0)
      await current().loadURL(editors[platform])
      outcome = await handle(request)
    }
    assert.equal(outcome.kind,'handover',platform + ': ' + outcome.message)
    const after = await inspect()
    assert.equal(after.uploads,1)
    assert.equal(after.posted,0)
    if (['kuaishou','instagram','tiktok'].includes(platform)) assert.equal(after.text,title+'\n\n'+body)
    else {
      assert.equal(after.title,title)
      assert.equal(after.text,body)
    }
    assert.equal((await handle(request)).kind, 'manual')
    assert.deepEqual(await inspect(),after)
    engine.suspend()
    assert.equal(current().isVisible(),false)
    assert.equal((await handle({op:'focus',platform})).kind,'opened')
    assert.equal(current().isVisible(),true)
    await current().destroy()
  }
  console.log('PASS seven editor handoffs, scoped recovery, no submission and switch isolation')
  assert.equal((await handle({ op: 'station-guide', platform: 'douyin' })).kind, 'opened')
  assert.equal(current().webContents.getURL(), 'https://creator.douyin.com/doubridge/portal/guide')
  assert.equal((await handle({ op: 'clear', platform: 'douyin', account: 'default', confirmed: true })).kind, 'manual')
  assert.equal((await inspect()).posted, 0)
  assert.equal((await inspect()).uploads, 0)
  await current().destroy()
  const dashboard={op:'dashboard',platform:'red'}
  const projectId = crypto.randomUUID()
  const home=join(root,'MediaDesk Projects',projectId)
  mkdirSync(join(home, 'Partitions', 'mediadesk-creator-red'), { recursive: true })
  writeFileSync(join(home, 'project-name.txt'), '旧项目')
  const named=new StudioPlatforms(join(home,'Studio','Exports'),projectId)
  const old=session.fromPath(join(home,'Partitions','mediadesk-creator-red'))
  old.protocol.handle('https',request=>new Response(fixture('red',request.url),{headers:{'Content-Type':'text/html; charset=utf-8'}}))
  assert.notEqual(old,session.fromPartition('persist:mediadesk-creator-red'))
  assert.equal((await named.handle(owner,{...dashboard,dock})).kind,'opened')
  assert.equal(current().webContents.session,old)
  await current().webContents.executeJavaScript("localStorage.setItem('local-test','project')")
  await current().destroy()
  assert.equal((await handle(dashboard)).kind,'opened')
  assert.equal(current().webContents.session,session.fromPartition('persist:mediadesk-creator-red'))
  assert.equal(await current().webContents.executeJavaScript("localStorage.getItem('local-test')"),null)
  await current().destroy()
  assert.equal((await named.handle(owner,{...dashboard,dock})).kind,'opened')
  assert.equal(await current().webContents.executeJavaScript("localStorage.getItem('local-test')"),'project')
  await current().destroy()
  const fresh = new StudioPlatforms(join(root, 'projects', 'fresh', 'Studio', 'Exports'), crypto.randomUUID())
  assert.equal((await fresh.handle(owner, { ...dashboard, dock })).kind, 'opened')
  assert.equal(current().webContents.session,session.fromPartition('persist:mediadesk-creator-red'))
  fresh.suspend()
  assert.equal((await handle({ op: 'clear', platform: 'red', confirmed: true, account: 'default' })).kind, 'manual')
  await current().destroy()
  const shared = await named.handle(owner, { platform: 'red', op: 'account-share', name: '旧登录', expected: 'project', confirmed: true })
  assert.equal(shared.kind, 'accounts')
  assert.equal((await fresh.handle(owner, { platform: 'red', op: 'account-bind', account: shared.current, expected: 'default' })).current, shared.current)
  assert.equal((await fresh.handle(owner, { ...dashboard, dock })).kind, 'opened')
  assert.equal(current().webContents.session, old)
  assert.equal(await current().webContents.executeJavaScript("localStorage.getItem('local-test')"),'project')
  assert.equal((await named.handle(owner, { op: 'clear', platform: 'red', confirmed: true, account: shared.current })).kind, 'manual')
  await current().destroy()
  console.log('PASS old login retained, opt-in sharing, shared default for new projects, hidden views guard clearing')
  owner.destroy()
}

app.whenReady().then(run).then(() => app.exit(0), err => { console.error(err); app.exit(1) })
setTimeout(() => { console.error('fixture timeout'); app.exit(1) }, 45000).unref()
