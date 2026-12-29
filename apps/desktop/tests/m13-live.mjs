/** Live DeepSeek on synthetic inputs. Dedicated profile, no publishing. */
import assert from 'node:assert/strict'
import { spawn, execFileSync, execFile } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { promisify } from 'node:util'


const { chromium } = createRequire(join(process.cwd(),'apps/web/package.json'))('playwright')
const mode = process.argv[2] ?? 'all'
const run = promisify(execFile)
const steps = ['media', 'video', 'implicit', 'explicit']
if (mode === 'all') {
  for (const step of steps) {
    const child = spawn(process.execPath,[import.meta.filename, step], {stdio:'inherit'})
    const [code] = await once(child,'exit')
    assert.equal(code,0,step)
  }
  process.exit(0)
}
assert(steps.includes(mode))
const base = process.env.ALCA_APP_DIR
assert(base?.startsWith('/'), 'Set ALCA_APP_DIR to the absolute parent of Alca.app')
const app = join(base,'Alca.app')
const executable = join(app, 'Contents/MacOS/Alca')
assert(existsSync(executable),'Missing local preview')
execFileSync('/usr/bin/codesign', ['--verify','--strict','--deep',app])
const nativeRoot = join(app,'Contents/Resources/app.asar.unpacked/dsh/node_modules/@deepseek-ai/dsh-cua-macos/native/bin/darwin-arm64')
assert.equal(JSON.parse(readFileSync(join(nativeRoot,'current.json'),'utf8')).variant,'mediadesk')

const root = realpathSync(mkdtempSync(join((await import('node:os')).tmpdir(), 'harness-')))
const profile = join(root,'profile')
mkdirSync(profile)
const HOME = join(root,'home')
const TMPDIR = join(root,'tmp') + '/'
mkdirSync(HOME)
mkdirSync(TMPDIR)
console.log('test evidence',root)
const relay = await connectDeepSeek()
const block = 'http://127.0.0.1:9'
const child = spawn(executable, [
  '--user-data-dir='+profile,'--remote-debugging-port=0','--lang=zh-CN','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
  '--proxy-server='+block, '--proxy-bypass-list=127.0.0.1;localhost;[::1]',
], {
  env: {
    CFFIXED_USER_HOME:HOME,USER:'test', PATH:process.env.PATH, HOME, ZDOTDIR:HOME, TMPDIR, LANG:'zh_CN.UTF-8',
    DSH_HOME:join(root,'unrelated'), DSH_AGENTS_HOME:join(root,'agents'), DSH_TELEMETRY_DISABLED:'1', DSH_TELEMETRY_MODE:'DISABLED',
    DSH_PRODUCT_ANALYTICS_OTLP_URL:relay.url+'/logs', DEEPSEEK_BASE_URL:relay.url, DEEPSEEK_SEARCH_BASE_URL:relay.url,
    DEEPSEEK_API_KEY:relay.secret, HTTP_PROXY:block, HTTPS_PROXY:block, NO_PROXY:'localhost,127.0.0.1,::1', NODE_USE_ENV_PROXY:'1',
  }, cwd:root, stdio:['ignore','ignore','pipe'],
})
const exited = once(child, 'exit')
let endpoint,browser,page,approvedHashes
child.stderr.on('data', chunk => {
  endpoint ??= chunk.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1]
})
async function until(check, label, timeout=48000) {
  const end=Date.now()+timeout
  while (Date.now()<end && child.exitCode===null && !child.signalCode) {
    const value = await check()
    if (value) return value
    await delay(110)
  }
  throw Error('Unavailable in the isolated instance: '+label)
}
async function capture(name) {
  await delay(150)
  await page.screenshot({path:join(root,name+'.png'),scale:'css'})
  writeFileSync(join(root,name+'.txt'),await page.locator('body').ariaSnapshot())
}
async function ensureConversation(p){
  const toggle=p.getByRole('button',{name:'改文案',exact:true}).first()
  await p.getByRole('navigation',{name:'工作空间'}).waitFor({timeout:90000})
  await delay(1750)
  if(await toggle.isVisible())await toggle.click()
}
try {
  browser=await chromium.connectOverCDP(await until(()=>endpoint,'local app CDP',45000))
  page=await until(()=>browser.contexts()[0].pages().find(p=>p.url().startsWith('dsh-app://app/')),'app window',45000)
  page.setDefaultTimeout(12000)
  await page.setViewportSize({width:1440,height:900})
  await ensureConversation(page)
  await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor({timeout:9000})
  assert(existsSync(join(profile,'harness/profiles/desktop')))
  assert(!existsSync(join(root,'unrelated')))

const send=async prompt=>{
 const input=page.locator('[data-composer-input][contenteditable=true]:visible').first()
 await input.click()
 await page.keyboard.insertText(prompt)
 await page.getByRole('button',{name:'发送消息',exact:true}).first().click()
}


const button = name => page.getByRole('button',{ name, exact:true }).first()
const current = async () => {
  const cmd = join(app, 'Contents/Resources/runtime/cli/bin/alca')
  const {stdout} = await run(cmd,['studio','current'],{env:{HOME,PATH:process.env.PATH,ALCA_USER_DATA:profile},timeout:7000})
  return JSON.parse(stdout)
}
const normalChat = async () => {
  if(await button('改文案').isVisible()) await button('改文案').click()
  await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor()
}
const edit = async (prompt,label,index) => {
  await normalChat()
  const before = await current()
  const count = relay.actions.length
  await send(prompt)
  const adopt = button('采用到暂存稿')
  await until(async()=>await adopt.isVisible(),label+' preview',90000)
  await until(()=>relay.actions.length>count && relay.actions.slice(count).some(a=>a.action==='update'&&a.mediaId===before.media[index]),'accepted scoped tool response')
  const shown = await current()
  assert.equal(shown.status,'preview')
  assert.deepEqual(shown.media,before.media)
  assert.equal(shown.selected,index+1)
  await capture(label+'-preview')
  await adopt.click()
  await adopt.waitFor({state:'hidden',timeout:40000})
  const after = await current()
  assert.notEqual(after.revision,before.revision)
  await capture(label+'-adopted')
  return {before,after}
}
if (mode==='media') {
 const start=await current()
 assert.equal(start.mediaCount,5)
 assert.deepEqual(start.handoff,[])
 const removal = await edit('删除第二张','remove',1)
 assert.deepEqual(removal.after.media,start.media.filter((_,i)=>i!==1))
 const warm = await edit('第一张调暖一点','warm',0)
 assert.deepEqual(warm.after.media.slice(1),removal.after.media.slice(1))
 assert.notEqual(warm.after.media[0],start.media[0])
 assert.deepEqual(warm.after.handoff,[warm.after.media[0]])
 console.log('PASS ordered single removal and first-only warm adjustment')
} else if(mode==='video') {
 const short = join(root,'short.mp4')
 await run('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=18','-f','lavfi','-i','sine=frequency=440:duration=18','-c:v','libx264','-c:a','aac','-shortest',short])
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('导入视频').click()])
 await chooser.setFiles(short)
 await page.getByText(/^18 秒 ·/).first().waitFor({timeout:22000})
 await page.getByLabel('标题',{exact:true}).fill('隔离测试视频')
 await page.getByLabel('正文',{exact:true}).fill('合成样本')
 await delay(500)
 const clip=await edit('把右侧视频剪掉开头 2 秒，保留其余部分','clip',0)
 assert.notEqual(clip.before.media[0],clip.after.media[0])
 await page.getByText(/^16 秒 ·/).first().waitFor()
 for(const [file,seconds] of [[clip.before.media[0],18],[clip.after.media[0],16]]){
  assert.match(file,/^MediaDesk-[a-f0-9-]+[.]mp4$/)
  const paths=(await run('find',[profile,'-name',file])).stdout.trim().split('\n')
  assert.equal(paths.length,1)
  const media=JSON.parse((await run('ffprobe',['-v','error','-show_entries','format=duration:stream=codec_type','-of','json',paths[0]])).stdout)
  assert(Math.abs(Number(media.format.duration)-seconds)<0.12)
  assert.deepEqual(media.streams.map(s=>s.codec_type).sort(),['audio','video'])
  await run('ffmpeg',['-v','error','-xerror','-i',paths[0],'-f','null','-'])
 }
 console.log('PASS decoded both original video and local trimmed copy')
} else {
const before=page
const prompts=[
 mode==='explicit'?
 '新建一个项目，介绍腔镜手术机器人。面向普通读者的小红书九张知识卡。请先用普通文字问我是否同意你的方案和项目名，不用问题卡，不调用任何工具，等我的下一条文字消息。确认后只用工作室工具一次提交九张图文，禁止发布。':
 '介绍腔镜手术机器人，面向普通读者的小红书九张知识卡。作为独立项目，先用普通文字提出项目名和九页方案，不使用问题卡，明确问我是否同意开设这个项目。同意后只用工作室工具一次交付，禁止发布。',
 '确认'
]
const snapshot=p=>p.evaluate(()=>Object.keys(localStorage).filter(k=>/^mediadesk\.(shelf|local-drafts)/.test(k)).sort().map(k=>localStorage.getItem(k)))
const baseline=await snapshot(page)
const review=page.getByRole('region',{name:'确认工作室操作'})
for(const [i,prompt] of prompts.entries()){
 const done=page.getByRole('button',{name:/已完成，用时/})
 const n=await done.count()
 await send(prompt)
 await until(async()=>await review.isVisible()||await done.count()>n,'model outcome',115000)
 await capture('turn'+i)
 assert.equal(await review.isVisible(),i===1,'review must follow valid confirmation only')
}
const dialog=review
      const choice=dialog.getByRole('button',{name:/确认.*9 张/})
      await choice.waitFor({timeout:25000})
      await until(async()=>await dialog.getByRole('button',{name:/第 .* 张配图/}).count()===9,'9 distinct cards')
      const imgs=dialog.getByRole('button',{name:/第 .* 张配图/}).locator('img')
      await until(async()=>imgs.evaluateAll(nodes=>nodes.length===9&&nodes.every(n=>n.complete&&n.naturalWidth>0)), '9 thumbs decoded')
      approvedHashes=await imgs.evaluateAll(async nodes=>Promise.all(nodes.map(async img=>{const res=await fetch(img.src);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await res.arrayBuffer()))).join('-')})))
      assert.equal(new Set(approvedHashes).size,9)
const title=await review.getByRole('heading').innerText()
assert(title.length>0)
await capture('confirm')
await review.getByRole('button',{name:/确认新建.*9 张/}).click()
page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p!==before&&p.url().startsWith('dsh-app://app/')),'new project')
const value=async name=>await page.getByRole('textbox',{name,exact:true}).inputValue({timeout:20000})
const opened=Date.now()
assert.equal(await value('标题'),title,'first editable title')
await until(async()=>await value('标题')===title,'target title',20000)
console.log('time to accepted title ms',Date.now()-opened)
assert.equal(await value('标题'),title)
assert((await value('正文')).length>0)
assert((await value('话题')).length>0)
const seen=new Set()
for(let i=1;i<=9;i++){
 await page.getByRole('button',{name:'第 '+i+' 张配图',exact:true}).first().click()
 await page.getByText(i+' / 9',{exact:true}).first().waitFor()
 const canvas=page.locator('canvas[aria-label="作品配图"]:visible').first()
 const result=await until(async()=>{
   const hash=await canvas.evaluate(async c=>{
     if(!c.width||!c.height)return ''
     const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
     if(pixels.every(x=>!x))return ''
     return [...new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))].join('-')
   })
   return hash&&!seen.has(hash)?hash:null
 },'unique decoded canvas '+i,12000)
 seen.add(result)
 console.log('page',i,'distinct canvas')
}
await capture('nine')
await delay(2000)
assert.equal(await value('标题'),title)
const targetCount=await page.getByRole('button',{name:/第 .* 张配图/}).count()
assert.equal(targetCount,9)
assert.deepEqual(await snapshot(before),baseline)
const target=await current()
assert.equal(target.mediaCount,9)
assert.equal(target.title,title)
console.log('PASS 9 decoded, title exact, body and tags present, source unchanged')
}
assert(relay.calls()>0)
} catch(error) {
 if(page&&!page.isClosed())await capture('failed').catch(()=>{})
 throw error
}finally{
 await browser?.close()
 if(child.exitCode===null)child.kill('SIGTERM')
 const fallback=setTimeout(()=>{if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL')},5000)
 await exited
 clearTimeout(fallback)
 relay.close()
}
async function connectDeepSeek() {
 const token=process.env.DEEPSEEK_API_KEY
 if (!token) throw Error('DEEPSEEK_API_KEY is required')
 const secret=randomUUID()
 let calls=0
 const actions=[]
 const observed=new Set()
 const server=createServer(async(req,res)=>{
  try {
   if(req.method!=='POST'||!/^\/(?:v1\/)?messages(\?|$)/.test(req.url)||
      ![secret,'Bearer '+secret].includes(req.headers['x-api-key']??req.headers.authorization) || ++calls>18) return res.writeHead(403).end()
   const chunks=[];for await(const chunk of req)chunks.push(chunk)
   const body=Buffer.concat(chunks)
   const {model,messages,tools}=JSON.parse(body)
   const results=messages.flatMap(m=>Array.isArray(m.content)?m.content:[]).filter(c=>c.type==='tool_result')
   console.log(JSON.stringify({calls,model,studio:!!tools?.some(t=>t.name==='mediadesk_studio'),results:results.length,failed:results.filter(t=>t.is_error).length}))
   const history=messages.flatMap(m=>Array.isArray(m.content)?m.content:[])
   for (const result of results) {
     if(observed.has(result.tool_use_id))continue
     observed.add(result.tool_use_id)
     const tool=history.find(t=>t.type==='tool_use'&&t.id===result.tool_use_id)
     if(!tool) continue
     console.log('tool',tool.name,tool.input.area,tool.input.action,result.is_error?'error':'ok')
     if(!result.is_error&&tool.name==='mediadesk_studio'&&tool.input.area==='media')actions.push(tool.input)
   }
   const upstream=await fetch('https://api.deepseek.com/anthropic/v1/messages',{method:'POST',redirect:'error',signal:AbortSignal.timeout(90000),headers:{'Content-Type':'application/json','x-api-key':token,'anthropic-version':req.headers['anthropic-version']||'2023-06-01'},body})
   console.log('DeepSeek HTTP',upstream.status)
   if(!upstream.ok) return res.writeHead(upstream.status).end()
   res.writeHead(200,{'Content-Type':upstream.headers.get('content-type')})
   for await (const c of upstream.body) res.write(c)
   res.end()
  }catch(e){console.log('network error',e.name,e.cause?.code);res.end()}
 })
 server.listen(0,'127.0.0.1');await once(server,'listening')
 return {calls:()=>calls,actions,url:'http://127.0.0.1:'+server.address().port,secret,close:()=>{server.close();server.closeAllConnections()}}
}
