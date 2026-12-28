/** Explicit local macOS smoke test. Set M8_APP_DIR to the directory containing the built preview app. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { zstdCompressSync } from 'node:zlib'

const { chromium } = createRequire(new URL('../../web/package.json', import.meta.url))('playwright')
assert(process.env.M8_APP_DIR && process.platform === 'darwin')
const app = resolve(process.env.M8_APP_DIR, 'MediaDesk Preview.app/Contents/MacOS/MediaDesk Preview')
assert(existsSync(app))
const root = realpathSync(mkdtempSync(join(tmpdir(), 'm8-session-files-')))
const profile = join(root, 'profile'), cwd = join(root, 'old'), home = join(profile, 'harness')
const workspaceFile = join(home, 'storages', 'workspace.json')
const pages = Array.from({ length:8 }, (_,i) => 'cards/0' + String(i+1) + '.png')
console.log('Isolated files', root)

// An old workspace with a real, persisted v4 session header. No account or model involved.
const w = randomUUID(), env = randomUUID(), id = 'session-' + randomUUID()
const now = Date.now(), date = new Date(now).toISOString()
const history = join(home, 'sessions', '--' + cwd.slice(1).replaceAll('/','-') + '--', id)
for (const folder of [history, join(home,'storages'), join(cwd,'cards')]) mkdirSync(folder, {recursive:true})
writeFileSync(workspaceFile, JSON.stringify({
  unit:{name:'workspace',version:3},
  global:{initialized:true,workspaceIds:[w],archivedSessionIds:[],pinnedSessionIds:[],defaultWorkspaceId:w},
  tables:{
    workspaces:{[w]:{title:'old',defaultEnvironmentId:env,sessionIds:[id],createdAt:date,updatedAt:date}},
    environments:{[env]:{resources:[{kind:'dir',path:cwd}],createdAt:date,updatedAt:date}},
  },
}))
const header = {type:'session',version:4,id,createdAt:now,cwd,isSeeded:false,delegationDepth:0,agentPreset:'standard'}
writeFileSync(join(history,'session.v4.jsonl.zstd'),zstdCompressSync(Buffer.from(JSON.stringify(header)+'\n')))
execFileSync('python3',['-c',[
  'import zipfile, struct, zlib',
  'def field(n):return struct.pack(">I",n)',
  'def chunk(tag,d):return field(len(d))+tag+d+field(zlib.crc32(tag+d))',
  'def png(i):return bytes.fromhex("89504e470d0a1a0a")+chunk(b"IHDR",field(90)+field(120)+bytes([8,2,0,0,0]))+chunk(b"IDAT",zlib.compress((bytes([0])+bytes([i*22,90,160])*90)*120))+chunk(b"IEND",b"")',
  'with zipfile.ZipFile("旧图包.zip","w",zipfile.ZIP_DEFLATED) as album:',
  ' for i in range(8,-1,-1):',
  '  path="cards/%02d.png"%i if i else "总览.png"',
  '  with open(path,"wb") as f:f.write(png(i))',
  '  album.write(path)',
  ' album.writestr("标题.txt","测试标题")',
  ' album.writestr("正文.md","测试文案")',
].join('\n')],{cwd})
writeFileSync(join(cwd,'随笔.md'),'开头要留白')
const block = 'http://127.0.0.1:1'
const child = spawn(app,['--user-data-dir='+profile,'--remote-debugging-port=0','--lang=zh-CN',
  '--disable-background-networking','--disable-component-update','--disable-sync','--proxy-server='+block,
  '--proxy-bypass-list=127.0.0.1;localhost;[::1]','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'], {
  cwd:root,stdio:['ignore','ignore','pipe'],env:{PATH:process.env.PATH,HOME:root,TMPDIR:root,CFFIXED_USER_HOME:root,
    USER:'test',ZDOTDIR:root,DSH_HOME:home,DSH_AGENTS_HOME:join(root,'agents'),DSH_TELEMETRY_DISABLED:'1',
    HTTP_PROXY:block,HTTPS_PROXY:block,NO_PROXY:'127.0.0.1,localhost,::1',NODE_USE_ENV_PROXY:'1'},
})
let endpoint, browser, page
child.stderr.on('data',data=>{ endpoint ??= data.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1] })
async function until(read) {
  const deadline = Date.now()+30000
  while (child.exitCode===null && !child.signalCode && Date.now()<deadline) {
    const result = read()
    if (result) return result
    await wait(150)
  }
  throw Error('Isolated preview did not start')
}
const snap = async name => page.screenshot({path:join(root,name+'.png'),scale:'css'})
try {
  browser = await chromium.connectOverCDP(await until(()=>endpoint))
  page = await until(()=>browser.contexts()[0]?.pages().find(p=>p.url().startsWith('dsh-app://app/')))
  page.setDefaultTimeout(10000)
  const get = (name,role='button') => page.getByRole(role,{name,exact:true})
  if (process.env.M8_SOURCE === 'operations') {
    const errors = [], rejected = []
    page.on('pageerror', err => errors.push(err.message))
    page.on('response', r => {
      if (r.url().includes('/media-desk/')) {
        console.log('project route', r.status(), new URL(r.url()).pathname)
        if (!r.ok()) rejected.push(r.status())
      }
    })
    page.on('requestfailed', r => {
      if (r.url().includes('/media-desk/')) console.log('request failed',new URL(r.url()).pathname,r.failure())
    })
    await get('随笔.md').waitFor()
    await get('标题','textbox').fill('沙滩与光')
    await get('正文','textbox').fill('沿着海岸走了一公里。')
    await get('话题','textbox').fill('#海风')
    await snap('before-ops')
    assert.equal(await get('标题','textbox').inputValue(),'沙滩与光')
    assert.equal(await get('正文','textbox').inputValue(),'沿着海岸走了一公里。')
    await get('运营').click()
    const ops = get('内容运营','region')
    const byName = name => ops.getByRole('button',{name,exact:true})
    await ops.getByText('全部账号',{exact:true}).first().click()
    await byName('收为灵感').click()
    const card = ops.getByRole('button',{name:/沙滩与光/}).first()
    await card.waitFor()
    await byName('记下灵感').click()
    const note = ops.getByRole('region',{name:'记下一个灵感'})
    for (const width of [1440,1280]) {
      await page.setViewportSize({width,height:width===1440?900:820})
      await note.waitFor()
      await snap('note-'+width)
      for (const name of ['金句','链接','图片/视频','笔记']) {
        const tab = note.getByRole('tab',{name,exact:true})
        await tab.click({timeout:3000})
        assert.equal(await tab.getAttribute('aria-selected'),'true')
      }
      const nav = await ops.getByRole('navigation',{name:'工作台导航'}).boundingBox()
      const heading = await note.getByRole('heading').boundingBox()
      assert(nav && heading && nav.y+nav.height<=heading.y,'The navigation must sit above note entry')
    }
    const captured = ops.getByRole('textbox',{name:'想法',exact:true})
    await captured.fill('这条灵感需要取消')
    assert.equal(await ops.getByRole('dialog').count(),0)
    await byName('取消').click()
    assert.equal(await ops.getByText('这条灵感需要取消').count(),0)
    await snap('operations')
    await card.click()
    await byName('带回创作').waitFor()
    await snap('operations-post')
    assert.equal(await ops.getByRole('dialog').count(),0)
    const manuscript = ops.getByRole('textbox',{name:'文章正文',exact:true})
    assert.equal(await manuscript.inputValue(),'沿着海岸走了一公里。')
    await manuscript.fill('潮水退去，沙滩上留下一道弧线。')
    await byName('查看排版').click()
    await manuscript.fill('潮水退去，沙滩上留下一道弧线。黄昏了。')
    await get('返回创作').click()
    assert.equal(await get('正文','textbox').inputValue(),'沿着海岸走了一公里。')
    await get('运营').click()
    assert.equal(await manuscript.inputValue(),'潮水退去，沙滩上留下一道弧线。黄昏了。')
    await byName('保存正文').click()
    await byName('带回创作').click()
    assert.equal(await get('标题','textbox').inputValue(),'沙滩与光')
    assert.equal(await get('正文','textbox').inputValue(),'潮水退去，沙滩上留下一道弧线。黄昏了。')
    assert.equal(await get('话题','textbox').inputValue(),'#海风')
    await snap('roundtrip')
    await get('取消').click()
    assert.equal(await get('正文','textbox').inputValue(),'沿着海岸走了一公里。')
    assert.deepEqual(errors,[])
    assert.deepEqual(rejected,[])
    console.log('PASS round trip')
  } else {
  const tree = get('会话文件','region'), preview = get('文件预览','region')
  const first = get('随笔.md')
  await first.click()
  const text = preview.getByRole('textbox',{name:'文件内容'})
  assert.equal(await text.inputValue(),'开头要留白')
  await text.fill('第一缕光照向山顶。')
  await page.keyboard.press('Escape')
  await first.click()
  assert.equal(await text.inputValue(),'第一缕光照向山顶。')
  await get('保存副本').click()
  await preview.getByText('在访达显示').waitFor()
  const dir = join(profile,'Studio','Exports')
  const copiesOfText = readdirSync(dir).filter(name=>name.endsWith('.md'))
  assert.equal(copiesOfText.length,1)
  assert.equal(readFileSync(join(dir,copiesOfText[0]),'utf8'),'第一缕光照向山顶。')
  assert.equal(readFileSync(join(cwd,'随笔.md'),'utf8'),'开头要留白')
  await snap('inline-copy')
  await get('返回作品').click()
  await get('引用资料').click()
  const refs = get('引用资料','region')
  await refs.getByRole('button',{name:new RegExp(copiesOfText[0])}).click()
  assert.equal(await page.getByRole('dialog').count(),0)
  assert.equal(await text.inputValue(),'第一缕光照向山顶。')
  await text.fill('这次修改仅作为引用。')
  await get('返回目录').click()
  await refs.getByRole('button',{name:new RegExp(copiesOfText[0])}).click()
  assert.equal(await text.inputValue(),'这次修改仅作为引用。')
  await snap('reference')
  await get('引用到草稿').click()
  await preview.waitFor({state:'hidden'})
  await page.getByText(/这次修改仅作为引用/).first().waitFor()
  assert.equal(readFileSync(join(dir,copiesOfText[0]),'utf8'),'第一缕光照向山顶。')
  await get('新写一篇').click()
  await get('标题','textbox').fill('测试稿')
  await get('正文','textbox').fill('保留这份正文')
  await get('会话文件').click()
  await tree.getByTitle(cwd).waitFor()
  await get('cards').waitFor()
  // A blank session may have been replaced at startup. Use only this synthetic workspace's active row.
  const sessionId = JSON.parse(readFileSync(workspaceFile,'utf8')).tables.workspaces[w].sessionIds[0]
  const link = (path,owner=sessionId) => page.evaluate(detail =>
    window.dispatchEvent(new CustomEvent('mediadesk:preview-file',{detail})), {sessionId:owner,cwd,path})
  await link(pages[0],'other')
  assert.equal(await preview.count(),0)
  await link(join(root,'outside.png'))
  await preview.getByRole('alert').waitFor()
  await link(join(cwd,pages[0]))
  await preview.getByLabel('图片预览').waitFor()
  await snap('absolute')
  await link('旧图包.zip')
  await preview.getByText('正文.md',{exact:true}).click()
  await preview.getByText('测试文案',{exact:true}).waitFor()
  assert.deepEqual(await preview.getByRole('checkbox',{checked:true}).evaluateAll(es=>es.map(e=>e.getAttribute('aria-label'))),pages.map(p=>'选择 '+p))
  await snap('legacy')
  await get('加入当前作品').click()
  const review = get('核对配图','region')
  await review.getByRole('button',{name:'取消'}).click()
  assert.equal(await get('标题','textbox').inputValue(),'测试稿')
  await get('会话文件').click()
  const overview = get('选择 总览.png','checkbox')
  await overview.check()
  await overview.uncheck()
  await get('cards').click()
  for (const path of pages.toReversed()) await get('选择 '+path,'checkbox').check()
  await get('01.png').click()
  await preview.getByLabel('图片预览').waitFor()
  await get('返回目录').click()
  assert.equal(await tree.getByRole('checkbox',{checked:true}).count(),8)
  await snap('selection')
  await tree.getByRole('searchbox').fill('05.png')
  await get('cards/05.png').waitFor()
  await get('加入当前作品').click()
  const confirm = review.getByText('确认加入 · 8 张',{exact:true})
  await confirm.waitFor()
  assert.deepEqual(await review.getByRole('img').evaluateAll(es=>es.map(e=>e.alt)),pages)
  await snap('approval')
  await confirm.click()
  await review.waitFor({state:'detached'})
  assert.equal(await get('正文','textbox').inputValue(),'保留这份正文')
  const output = join(profile,'Studio','Exports')
  const copies = readdirSync(output).filter(name=>name.endsWith('.png')).map(name=>readFileSync(join(output,name)))
  assert.equal(copies.length,8)
  for (const path of pages) assert(copies.some(copy=>copy.equals(readFileSync(join(cwd,path)))))
  await snap('draft')
  console.log('PASS: old workspace, denied links, legacy file, 8 distinct pages in order, draft retained')
  }
} catch (error) {
  if (page) await snap('failure').catch(()=>{})
  throw error
} finally {
  await browser?.close().catch(()=>{})
  if (!child.signalCode && child.exitCode===null) child.kill('SIGTERM')
  for (let i=0;i<20 && child.exitCode===null && !child.signalCode;i++) await wait(150)
  if (!child.signalCode && child.exitCode===null) child.kill('SIGKILL')
}
