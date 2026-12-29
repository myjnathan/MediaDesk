/** Live DeepSeek on synthetic inputs. Dedicated profile, no publishing. */
import assert from 'node:assert/strict'
import { spawn, execFileSync, execFile } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { promisify } from 'node:util'


const { chromium } = createRequire(join(process.cwd(),'apps/web/package.json'))('playwright')
const mode = process.argv[2] ?? 'all'
const run = promisify(execFile)
const steps = ['write-card','revision', 'media', 'import', 'video', 'implicit', 'explicit', 'card']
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

if(!process.env.DEEPSEEK_API_KEY)throw Error('DEEPSEEK_API_KEY is required')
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
function launch() { return spawn(executable, [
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
}
let child = launch()
let exited = once(child, 'exit')
let endpoint,browser,page,approvedHashes
function observe(chunk) {
  endpoint ??= chunk.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1]
}
child.stderr.on('data',observe)
async function stop() {
 await browser?.close()
 if(child.exitCode===null)child.kill('SIGTERM')
 const fallback=setTimeout(()=>{if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL')},8000)
 await exited
 clearTimeout(fallback)
}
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
  await p.getByRole('navigation',{name:'工作空间'}).waitFor({timeout:90000})
  await p.locator('canvas[aria-label="作品配图"]:visible').first().waitFor({timeout:60000})
  assert.equal(await p.getByRole('button',{name:'改文案',exact:true}).isVisible(),false,'sample must open in chat')
  await p.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor({timeout:30000})
  assert(await p.getByRole('button',{name:'发送消息',exact:true}).first().isVisible(),'normal composer must be available')
}
try {
  browser=await chromium.connectOverCDP(await until(()=>endpoint,'local app CDP',85000))
  page=await until(()=>browser.contexts()[0].pages().find(p=>p.url().startsWith('dsh-app://app/')),'app window',85000)
  page.setDefaultTimeout(35000)
  await page.setViewportSize({width:1440,height:900})
  await ensureConversation(page)
  assert(existsSync(join(profile,'harness/profiles/desktop')))
  assert(!existsSync(join(root,'unrelated')))

const normalChat=async()=>{
 const input=page.locator('[data-composer-input][contenteditable=true]:visible').first()
 await until(async()=>{
   assert.equal(await button('改文案').isVisible(),false,'media must not take over the composer')
   if(!await input.isVisible() || !await button('发送消息').isVisible())return false
   return input.click({timeout:2000}).then(()=>true,()=>false)
 },'normal composer',60000)
 assert(await input.evaluate(el=>el.contains(document.activeElement)),'normal composer must hold focus')
}
const send=async prompt=>{
 await normalChat()
 await page.keyboard.insertText(prompt)
 await page.getByRole('button',{name:'发送消息',exact:true}).first().click()
}


const button = name => page.getByRole('button',{ name, exact:true }).first()
const current = async () => {
  const cmd = join(app, 'Contents/Resources/runtime/cli/bin/alca')
  const {stdout} = await run(cmd,['studio','current'],{env:{HOME,PATH:process.env.PATH,ALCA_USER_DATA:profile},timeout:7000})
  return JSON.parse(stdout)
}
const fileFor = async name => {
  assert.match(name,/^MediaDesk-[a-f0-9-]+[.](mp4|png)$/)
  const paths=(await run('find',[profile,'-name',name])).stdout.trim().split('\n')
  assert.equal(paths.length,1)
  return paths[0]
}
const hashes = async names => Promise.all(names.map(async name =>
  Array.from(createHash('sha256').update(readFileSync(await fileFor(name))).digest()).join('-')))
const restart = async target => {
  await stop()
  endpoint=undefined
  child=launch()
  exited=once(child,'exit')
  child.stderr.on('data',observe)
  browser=await chromium.connectOverCDP(await until(()=>endpoint,'restarted CDP',85000))
  const restored=await until(async()=>{
    const active=await current().catch(()=>null)
    if(active?.title!==target.title || active.mediaCount!==target.mediaCount)return false
    for(const p of browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url().startsWith('dsh-app://app/'))){
      if(await p.getByRole('textbox',{name:'标题',exact:true}).first().inputValue({timeout:600}).catch(()=>'')===target.title){
        page=p
        return active
      }
    }
  },'editor after restart',105000)
  assert.deepEqual(restored.media,target.media)
  assert.equal(restored.id,target.id)
  if(mode==='implicit'){
    await page.locator('canvas[aria-label="作品配图"]:visible').first().waitFor({timeout:40000})
    assert.equal(restored.selected,target.selected)
    const selected=button('第 '+target.selected+' 张配图')
    await until(async()=>selected.evaluate(el=>{
      const rect=el.getBoundingClientRect()
      const parent=el.parentElement.getBoundingClientRect()
      return el.getAttribute('aria-pressed')==='true' && rect.width>0 &&
        rect.left>=parent.left-1 && rect.right<=parent.right+1
    }),'restored thumbnail fully visible',8000)
  }
  if(mode==='video'){
    await page.getByText(/^16 秒 ·/).first().waitFor()
    assert.equal(await page.getByRole('spinbutton',{name:'入点'}).inputValue(),'2')
    assert.equal(await page.getByRole('spinbutton',{name:'出点'}).inputValue(),'18')
    await button('播放短片').click({trial:true,timeout:60000})
  }
  await page.getByText(/^正在加载设置/).first().waitFor({state:'hidden',timeout:60000})
  await capture('restart')
  console.log('PASS same editor, media identities and order after restart')
}
const edit = async (prompt,label,index) => {
  const before = await current()
  const count = relay.actions.length
  await send(prompt)
  const action = await until(() => relay.actions.slice(count).find(a => a.area==='media' && a.action==='update'),
    label+' scoped tool response',90000)
  assert.equal(action.id,before.id)
  assert.equal(action.mediaId,before.media[index])
  assert.equal(action.receipt.status,'applying')
  assert.equal(action.receipt.mediaId,before.media[index])
  const after = await until(async () => {
    const item = await current().catch(()=>undefined)
    if (item?.status==='error') throw Error(item.message || label+' failed')
    return item?.status==='ready' && item.revision!==before.revision &&
      item.source==='draft' && item.media[index]!==before.media[index] && item
  },label+' automatic local edit',90000)
  assert.notEqual(after.revision,before.revision)
  assert.equal(after.channel,before.channel)
  assert.equal(after.title,before.title)
  assert.equal(await button('采用到暂存稿').isVisible(),false)
  await page.getByRole('button',{name:/撤销|撤回/}).first().waitFor({state:'visible'})
  await capture(label+'-adopted')
  return {before,after}
}
if (mode==='media'||mode==='import') {
 const imported=mode==='import'
 if(imported){
   await button('＋ 新建').click()
   await page.getByLabel('标题',{exact:true}).fill('五张图片的导入回归')
   await page.getByLabel('正文',{exact:true}).fill('素材测试')
   const images=await page.evaluate(()=>Array.from({length:5},(_,i)=>{
     const canvas=document.createElement('canvas')
     canvas.width=360;canvas.height=480
     const ctx=canvas.getContext('2d')
     ctx.fillStyle='rgb('+(80+i*20)+',120,140)'
     ctx.fillRect(0,0,360,480)
     ctx.font='48px sans-serif'
     ctx.fillStyle='white'
     ctx.fillText(String(i+1),125,220)
     return canvas.toDataURL().split(',')[1]
   }))
   const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button('添加配图').click()])
   await chooser.setFiles(images.map((data,i)=>({name:(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')})))
   await button('确认加入 · 5 张').click()
   await page.getByText('1 / 5',{exact:true}).first().waitFor()
   await capture('import')
 }
 const pixel=async()=>page.locator('canvas[aria-label="作品配图"]:visible').first().evaluate(c=>{
   const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
   let sum=0
   for(let i=0;i<data.length;i+=64)sum+=data[i]-data[i+2]
   return sum/Math.ceil(data.length/64)
 })
 await button(imported ? '第 1 张配图' : '第 1 页').click()
 const originalColor=await pixel()
 const start=await current()
 assert.equal(start.mediaCount,5)
 assert.deepEqual(start.handoff,imported ? start.media : [])
 const originals=imported ? await hashes(start.media) : []
 const removal = await edit('删除第二张','remove',1)
 assert.deepEqual(removal.after.media,start.media.filter((_,i)=>i!==1))
 const warm = await edit('第一张调暖一点','warm',0)
 assert.deepEqual(warm.after.media.slice(1),removal.after.media.slice(1))
 assert.notEqual(warm.after.media[0],start.media[0])
 assert.deepEqual(warm.after.handoff,imported ? warm.after.media : [warm.after.media[0]])
 await until(async()=>await pixel()>originalColor+2,'first image color shift',12000)
 if(imported){
   assert.deepEqual(await hashes(start.media),originals)
   const prior=warm.after
   assert.equal(prior.source,'draft')
   const sessions=page.getByRole('region',{name:'最近对话'}).getByRole('button')
   await sessions.first().waitFor()
   assert.equal(await sessions.count(),1)
   const recent=sessions.last()
   await button('新建对话').click()
   const other=await until(()=>current().then(t=>t.revision!==prior.revision&&t.sample&&t,()=>false),'new session sample')
   assert.equal(other.mediaCount,5)
   await recent.click()
   const back=await until(()=>current().then(t=>t.id===prior.id&&t.source==='draft'&&t,()=>false),'session draft')
   assert.notEqual(back.revision,prior.revision)
   assert.deepEqual(back.media,prior.media)
   assert.equal(back.selected,prior.selected)
   assert.equal(back.title,prior.title)
   await page.getByText('1 / 4',{exact:true}).first().waitFor()
   await capture('session-back')
   console.log('PASS restored temporary draft and selection after switching conversations')
 }
 console.log('verified pixel shift and intact originals',mode)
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
 await restart(clip.after)
 console.log('PASS decoded both original video and local trimmed copy')
} else {
const before=page
const revision=mode==='revision'
const pages=revision?8:9
const prompts=revision?[
 '新建一个小红书项目「海边摄影」，做九张知识卡，主题依次是封面、快门、构图、曝光、光线、镜头、色彩、天气、总结。首版和改版每页卡片都须逐字保留对应主题原词，首版第二张含「快门」，第三张含「构图」。先用文字提案，明确问是否同意新建这个项目并写入首稿。确认后用工作室工具一次提交图文和话题，不使用问题卡，不发布。后续我若要求更改未确认稿，请先按新页数重新提案，问我是否同意新建这个项目并写入新版首稿，等我回复后用同一项目名提交新版本。',
 '同意',
 '删除第二张图片，其他的编号也修改一下啊。改版每张卡片仍须逐字保留原主题词，原第三张移到第二张后要含「构图」。',
 '写入',
]:[
 mode==='card'?
 '请用 ask_user_question 提问一次，单选问题为「是否同意新建项目？」选项为「同意」和「取消」。我同意后请用工作室工具创建项目「九张图聊摄影」，一次提交小红书九张摄影构图知识卡和标题、正文、话题。不要发布。':
 mode==='write-card'?
 '请用 ask_user_question 提问一次，单选问题为「是否同意新建项目并写入图文首稿？」选项为「同意，立即写入」和「暂不写入」。我同意后请用工作室工具创建项目「九张图聊摄影」，一次提交小红书九张摄影构图知识卡和标题、正文、话题。不要发布。':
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
 if(mode.endsWith('card')&&i===1){
   await page.getByText(mode==='card'?/^同意(?:（推荐）)?$/:/^同意，立即写入(?:（推荐）)?$/).first().click()
   await button('提交').click()
 }else await send(prompt)
 if(mode.endsWith('card')&&i===0)await button('提交').waitFor({timeout:90000})
 else await until(async()=>await done.count()>n,'model returns control before author approval',90000)
 await capture('turn'+i)
 assert.equal(await review.isVisible(),i>0,'review must follow valid confirmation only')
 if(i===1||i===3){
   const expected=i===1?9:8
   const submissions=relay.actions.filter(a=>a.area==='projects'&&a.action==='create')
   assert.equal(submissions.length,i===1?1:2)
   assert.equal(submissions.at(-1).cards.length,expected)
   assert.equal(relay.ready.at(-1),expected,'tool returned pending, not created')
   assert.equal(browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url().startsWith('dsh-app://app/')).length,1)
   assert.deepEqual(await snapshot(page),baseline)
   if(i===3) {
     assert.equal(submissions[0].projectName,submissions[1].projectName)
     assert.match(submissions[0].cards[1],/快门/)
     assert.match(submissions[1].cards[1],/构图/)
   }
 }
 if(i===2)assert.equal(relay.ready.length,1,'edit alone cannot resubmit')

}
const dialog=review
      const choice=dialog.getByRole('button',{name:'确认新建 · '+pages+' 张',exact:true})
      await choice.waitFor({timeout:25000})
      await until(async()=>await dialog.getByRole('button',{name:/第 .* 张配图/}).count()===pages,'distinct cards')
      const imgs=dialog.getByRole('button',{name:/第 .* 张配图/}).locator('img')
      await until(async()=>imgs.evaluateAll((nodes,count)=>nodes.length===count&&nodes.every(n=>n.complete&&n.naturalWidth>0),pages), 'thumbs decoded')
      approvedHashes=await imgs.evaluateAll(async nodes=>Promise.all(nodes.map(async img=>{const res=await fetch(img.src);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await res.arrayBuffer()))).join('-')})))
      assert.equal(new Set(approvedHashes).size,pages)
const title=await review.getByRole('heading').innerText()
const projectName=(await review.locator('header').innerText()).match(/新建项目「(.+)」/)?.[1]
assert(projectName)
assert(title.length>0)
const expectedBody=await review.locator('article p').first().textContent()
const expectedTags=await review.locator('article strong').last().textContent()
await capture('confirm')
await choice.click()
page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p!==before&&p.url().startsWith('dsh-app://app/')),'new project')
const value=async name=>await page.getByRole('textbox',{name,exact:true}).inputValue({timeout:95000})
const opened=Date.now()
assert.equal(await value('标题'),title,'first editable title')
await until(async()=>await value('标题')===title,'target title',20000)
console.log('time to accepted title ms',Date.now()-opened)
assert.equal(await value('标题'),title)
assert((await value('正文')).length>0)
assert((await value('话题')).length>0)
const seen=new Set()
for(let i=1;i<=pages;i++){
 await page.getByRole('button',{name:'第 '+i+' 张配图',exact:true}).first().click()
 await page.getByText(i+' / '+pages,{exact:true}).first().waitFor()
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
 const frame=await canvas.boundingBox()
 assert(frame,'the selected page must be visible')
 for (const control of [button('上一张'),button('下一张'),page.getByText(i+' / '+pages,{exact:true}).first()]) {
   const box=await control.boundingBox()
   assert(box && box.y >= frame.y+frame.height,'page controls must sit below the artwork')
 }
 seen.add(result)
 console.log('page',i,'distinct canvas')
}
await capture(revision?'eight':'nine')
await delay(2000)
assert.equal(await value('标题'),title)
const targetCount=await page.getByRole('button',{name:/第 .* 张配图/}).count()
assert.equal(targetCount,pages)
assert.deepEqual(await snapshot(before),baseline)
const target=await current()
assert.equal(target.mediaCount,pages)
assert.equal(target.title,title)
assert.equal(await value('正文'),expectedBody)
assert.equal(await value('话题'),expectedTags)
assert.deepEqual(await hashes(target.media),approvedHashes,'ordered files match approved images')
await until(()=>relay.actions.some(a=>a.area==='projects'&&a.action==='create'),'positive project receipt')
assert.equal(relay.actions.filter(a=>a.area==='projects'&&a.action==='create').length,revision?2:1)
if(mode==='implicit') {
 await button('我的工作室').click()
 await until(async()=>await current().then(c=>c.sample&&c.mediaCount===5,()=>false),'back to sample',50000)
 await before.getByRole('button',{name:projectName,exact:true}).first().click()
 const returned=await until(async()=>await current().then(c=>c.id===target.id&&c,()=>false),'restore active project',50000)
 assert.equal(await value('标题'),returned.title)
 assert.deepEqual(returned.media,target.media)
 assert.equal(returned.selected,target.selected)
 assert.notEqual(returned.revision,target.revision)
 console.log('PASS roundtrip project target, selection, ordered media and fresh revision')
 await restart(target)
 assert.equal(await value('正文'),expectedBody)
 assert.equal(await value('话题'),expectedTags)
 assert.deepEqual(await hashes(target.media),approvedHashes)
 const removal=await edit('删除第二张','remove-nine',1)
 assert.deepEqual(removal.after.media,target.media.filter((_,i)=>i!==1))
 assert.deepEqual(await hashes(target.media),approvedHashes)
 console.log('PASS 9 to 8 with all 9 originals intact')
}
console.log('PASS '+pages+' decoded, title exact, body and tags present, source unchanged')
}
assert(relay.calls()>0)
assert.equal(relay.externalTools.length,0,'unexpected tools')
console.log('PASS real DeepSeek run',mode,relay.calls(),'requests')
} catch(error) {
 if(page&&!page.isClosed())await capture('failed').catch(()=>{})
 throw error
}finally{
 await stop()
 relay.close()
}
async function connectDeepSeek() {
 const token=process.env.DEEPSEEK_API_KEY
 if (!token) throw Error('DEEPSEEK_API_KEY is required')
 const secret=randomUUID()
 let calls=0
 const actions=[]
 const ready=[]
 const externalTools=[]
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
     if(!['mediadesk_studio','ask_user_question','todo_write','todowrite'].includes(tool.name))externalTools.push(tool.name)
     console.log('tool',tool.name,tool.input.area,tool.input.action,result.is_error?'error':'ok')
     if(!result.is_error&&tool.name==='mediadesk_studio'){
       const raw=Array.isArray(result.content)?result.content.map(c=>c.text).join(''):result.content
       if(tool.input.area==='media' && tool.input.action==='update'){
         actions.push({...tool.input,receipt:JSON.parse(raw).data})
       } else actions.push(tool.input)
       if(tool.input.area==='projects'){
         if(raw.includes('awaiting_author') && raw.includes('确认新建'))ready.push(tool.input.cards.length)
       }
     }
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
 return {calls:()=>calls,actions,ready,externalTools,url:'http://127.0.0.1:'+server.address().port,secret,close:()=>{server.close();server.closeAllConnections()}}
}
