/** Explicit Electron fixture. All creator sessions replace HTTPS before any windows load. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, nativeImage, session } from 'electron'
import { StudioPlatforms } from '../lib/types/studio-platform-windows.js'

const root = mkdtempSync(join(tmpdir(), 'creator-platforms-offline-'))
app.setPath('userData', root)
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND')
app.commandLine.appendSwitch('disable-background-networking')
app.on('window-all-closed', () => {})
const body = '雨后的云，还有 <b>光</b>\n#测试'
const title = '这一秒的风'
const file = 'MediaDesk-11111111-1111-4111-8111-111111111111'
const png = file + '.png', movie = file + '.mp4'
const sample = { op: 'compose', version: 3, workId: 'work-1', reviewed: true, title, body }
let mode = 'empty'
function fixture(platform, url) {
  const field = platform === 'x' ? '<div data-testid="tweetTextarea_0" contenteditable="true"></div>'
    : '<input placeholder="请输入标题"><div class="' + (platform === 'red' ? 'tiptap' : 'zone-container') + '" contenteditable="true"></div>'
  const init = platform === 'x' ? "field.innerText = new URL(location.href).searchParams.get('text') || ''"
    : mode === 'occupied' ? "field.innerText = '官网原有草稿'" : ''
  if (mode === 'jump' && url.includes('/unavailable')) return '请重新登录'
  const intercept = mode === 'cancel' ? "field.onbeforeinput = e => e.preventDefault();"
    : mode === 'filled' ? "field.onbeforeinput = () => { field.innerText = '自动恢复的文字' };"
      : mode === 'embedded' ? "field.innerHTML = '<p><img alt=existing></p>';" : ''
  const handler = mode === 'short' ? 'e=>{uploads++; const dt=new DataTransfer(); for (const file of [...e.target.files].slice(0,-1)) dt.items.add(file); e.target.files=dt.files}'
    : mode === 'jump' ? '()=>{uploads++;location.replace("/unavailable")}' : '()=>uploads++'
  if (mode === 'login' && !url.includes('/login')) return '<script>location.replace("/login")</script>'
  if (mode === 'login') return '登录'
  return '<!doctype html><meta charset=utf-8><body><h2>Offline creator fixture</h2><input type=file multiple accept="image/*,video/*">'
    + field + '<button onclick="posted++">发布</button><script>let posted=0,uploads=0; const field=document.querySelector("[contenteditable]");'
    + 'document.querySelector("[type=file]").onchange=' + handler + ';' + init + ';' + intercept + '</script>'
}

async function run() {
  const engine = new StudioPlatforms(root)
  for (const platform of ['red', 'x', 'douyin', 'bilibili', 'kuaishou', 'channels', 'wechat', 'tiktok', 'instagram', 'youtube']) {
    const profile = session.fromPartition('persist:mediadesk-creator-' + platform)
    profile.protocol.handle('https', request => new Response(fixture(platform, request.url), { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))
    assert(profile.protocol.isProtocolHandled('https'))
  }
  const owner = new BrowserWindow({ show: false })
  const handle = req => engine.handle(owner, req)
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  writeFileSync(join(root, png), image)
  execFileSync('/opt/homebrew/bin/ffmpeg', ['-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=size=128x72:rate=15',
    '-t', '0.5', '-c:v', 'libx264', join(root, movie)])
  const current = () => BrowserWindow.getAllWindows().find(w => w !== owner)
  const inspect = () => current().webContents.executeJavaScript("({title: document.querySelector('[placeholder]')?.value, text: field.innerText, posted, uploads, sizes: [...document.querySelector('input[type=file]').files].map(f=>f.size), bridge: typeof window.mediaDeskMedia, runtime: typeof window.require})")
  for (const [platform, files] of [['red', [png]], ['douyin', [movie]], ['x', []]]) {
    const req = { ...sample, platform, files }
    const status = await handle(req)
    assert.equal(status.kind, 'handover', platform + ': ' + status.message)
    const actual = await inspect()
    assert.equal(actual.posted, 0)
    assert.equal(actual.bridge, 'undefined')
    assert.equal(actual.runtime, 'undefined')
    assert.equal(actual.text, body)
    if (platform !== 'x') assert.equal(actual.title, title)
    assert.equal(actual.uploads, files.length)
    assert.deepEqual(actual.sizes, files.map(name => readFileSync(join(root, name)).length))
    assert.equal((await handle(req)).kind, 'manual')
    assert.equal((await handle({ ...req, version: 4 })).kind, 'manual')
    assert.deepEqual(await inspect(), actual)
    assert.equal((await handle({ op: 'clear', platform })).kind, 'manual')
    current().destroy()
    assert.equal((await handle({ op: 'clear', platform })).kind, 'cleared')
    console.log('PASS', platform, 'preparation, duplicate suppression, no post, isolated session')
  }
  const eight = Array.from({length:8}, (_,i) => {
    const name = file.slice(0,-1) + String(i) + '.png'
    const bytes = nativeImage.createFromBitmap(Buffer.from([0,0,10+i,255]),{width:1,height:1}).toPNG()
    writeFileSync(join(root,name),bytes)
    return name
  })
  const full = {...sample, platform:'red', files:eight }
  const handover = await handle(full)
  assert.equal(handover.kind,'handover')
  const good = await inspect()
  assert.equal(good.text,body)
  assert.equal(good.title,title)
  assert.equal(good.posted,0)
  assert.equal(good.uploads,1)
  const pixels = await current().webContents.executeJavaScript("Promise.all([...document.querySelector('input[type=file]').files].map(async f=>Array.from(new Uint8Array(await f.arrayBuffer()))))")
  assert.deepEqual(pixels,eight.map(f=>Array.from(readFileSync(join(root,f)))))
  current().destroy()
  mode = 'short'
  const incomplete = await handle(full)
  const short = await inspect()
  assert.equal(short.text,body)
  assert.equal(short.sizes.length,7)
  assert.equal(short.posted,0)
  assert.equal(incomplete.kind,'manual')
  assert.equal((await handle(full)).kind,'manual')
  assert.deepEqual(await inspect(),short)
  current().destroy()
  console.log('PASS eight ordered PNGs and title/body/tags, missing eighth file requires manual check despite matching text')
  mode = 'occupied'
  const red = { ...sample, files: [png], platform: 'red' }
  assert.equal((await handle(red)).kind, 'manual')
  const actual = await inspect()
  assert.equal(actual.text, '官网原有草稿')
  assert.equal(actual.uploads, 0)
  assert.equal(actual.posted, 0)
  current().destroy()
  for (mode of ['cancel', 'filled', 'embedded']) {
    assert.equal((await handle(red)).kind, 'manual')
    const outcome = await inspect()
    assert.equal(outcome.posted, 0)
    if (mode === 'filled') assert.equal(outcome.text, '自动恢复的文字')
    else assert.equal(outcome.text.trim(), '')
    if (mode === 'embedded') assert.equal(outcome.uploads, 0)
    current().destroy()
  }
  console.log('PASS cancelled input, restored draft on beforeinput and embedded media')
  mode = 'login'
  assert.equal((await handle(red)).kind, 'manual')
  current().destroy()
  console.log('PASS occupied field and login interruption')
  mode = 'jump'
  assert.equal((await handle(red)).kind, 'manual')
  mode = 'empty'
  await current().loadURL('https://creator.xiaohongshu.com/publish/publish')
  assert.equal((await handle(red)).kind, 'manual')
  const retry = await inspect()
  assert.equal(retry.text, '')
  assert.equal(retry.uploads, 0)
  assert.equal(retry.posted, 0)
  current().destroy()
  console.log('PASS no writes after an ambiguous upload')
  for (const platform of ['bilibili', 'kuaishou', 'channels', 'wechat', 'tiktok', 'instagram', 'youtube']) {
    const request = { ...sample, platform, files: [png] }
    assert.equal((await handle(request)).kind, 'error')
    assert.equal((await handle({ ...request, op: 'dashboard' })).kind, 'opened')
    const observed = await inspect()
    assert.equal(observed.uploads, 0)
    assert.equal(observed.posted, 0)
    assert.equal(observed.text, '')
    assert.equal(observed.bridge, 'undefined')
    current().destroy()
    assert.equal((await handle({ op: 'clear', platform })).kind, 'cleared')
  }
  console.log('PASS seven isolated dashboard-only platforms')
  assert.equal((await handle({ op: 'station-guide', platform: 'douyin' })).kind, 'opened')
  assert.equal(current().webContents.getURL(), 'https://creator.douyin.com/doubridge/portal/guide')
  assert.equal((await handle({ op: 'clear', platform: 'douyin' })).kind, 'manual')
  assert.equal((await inspect()).posted, 0)
  assert.equal((await inspect()).uploads, 0)
  current().destroy()
  const dashboard={op:'dashboard',platform:'red'}
  const home=join(root,'projects','test-project')
  const named=new StudioPlatforms(join(home,'Studio','Exports'),'test-project')
  const old=session.fromPath(join(home,'Partitions','mediadesk-creator-red'))
  old.protocol.handle('https',request=>new Response(fixture('red',request.url),{headers:{'Content-Type':'text/html; charset=utf-8'}}))
  assert.notEqual(old,session.fromPartition('persist:mediadesk-creator-red'))
  assert.equal((await named.handle(owner,dashboard)).kind,'opened')
  assert.equal(current().webContents.session,old)
  await current().webContents.executeJavaScript("localStorage.setItem('local-test','project')")
  current().destroy()
  assert.equal((await handle(dashboard)).kind,'opened')
  assert.equal(current().webContents.session,session.fromPartition('persist:mediadesk-creator-red'))
  assert.equal(await current().webContents.executeJavaScript("localStorage.getItem('local-test')"),null)
  current().destroy()
  assert.equal((await named.handle(owner,dashboard)).kind,'opened')
  assert.equal(await current().webContents.executeJavaScript("localStorage.getItem('local-test')"),'project')
  current().destroy()
  console.log('PASS named workspace retains old profile path, no default dashboard leakage')
  owner.destroy()
}

app.whenReady().then(run).then(() => app.exit(0), err => { console.error(err); app.exit(1) })
setTimeout(() => { console.error('fixture timeout'); app.exit(1) }, 45000).unref()
