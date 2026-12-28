/** Synthetic, loopback-only production build scenario. Run from repository root with M8_APP_DIR. */
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { realpathSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { appendFileSync, readdirSync } from 'node:fs'
import { relative, isAbsolute } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
const { chromium } = createRequire(join(process.cwd(),'apps/web/package.json'))('playwright')
const base = process.env.M8_APP_DIR
assert(base?.startsWith('/'), 'Set M8_APP_DIR to the absolute parent of MediaDesk Preview.app')
const app = join(base,'MediaDesk Preview.app')
const executable = join(app, 'Contents/MacOS/MediaDesk Preview')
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
const mock = await provider(root)
console.log('loopback-only',mock.url)
const block = 'http://127.0.0.1:9'
const child = spawn(executable, [
  '--user-data-dir='+profile,'--remote-debugging-port=0','--lang=zh-CN','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
  '--proxy-server='+block, '--proxy-bypass-list=127.0.0.1;localhost;[::1]',
], {
  env: {
    USER:'test', PATH:process.env.PATH, HOME, ZDOTDIR:HOME, TMPDIR, LANG:'zh_CN.UTF-8',
    DSH_HOME:join(root,'unrelated'), DSH_AGENTS_HOME:join(root,'agents'), DSH_TELEMETRY_DISABLED:'1', DSH_TELEMETRY_MODE:'DISABLED',
    DSH_PRODUCT_ANALYTICS_OTLP_URL:mock.url+'/logs', DEEPSEEK_BASE_URL:mock.url, DEEPSEEK_SEARCH_BASE_URL:mock.url,
    DEEPSEEK_API_KEY:'keyless-local-test', HTTP_PROXY:block, HTTPS_PROXY:block, NO_PROXY:'localhost,127.0.0.1,::1', NODE_USE_ENV_PROXY:'1',
  }, cwd:root, stdio:['ignore','ignore','pipe'],
})
const exited = once(child, 'exit')
let endpoint,browser,page,approvedHashes
child.stderr.on('data', chunk => {
  endpoint ??= chunk.toString().match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[a-z\d-]+)/)?.[1]
})
async function until(check, label, timeout=13000) {
  const end=Date.now()+timeout
  while (Date.now()<end && child.exitCode===null && !child.signalCode) {
    if (mock.state.error) throw mock.state.error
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
async function saved(title) {
  return page.evaluate(title=>{
    for (const key of ['mediadesk.shelf.v4','mediadesk.shelf.v3','mediadesk.shelf.v2','mediadesk.shelf.v1']) {
      const saved=localStorage.getItem(key)
      if (saved) return JSON.parse(saved).works.filter(w=>w.revisions.some(r=>r.title===title)).length
    }
    return 0
  },title)
}
async function interact(key,prompt,args,accept,title=args.title,tool,links) {
  const phase = mock.start(key,prompt,args,tool,links)
  const input = page.locator('[data-composer-input][contenteditable=true]:visible').first()
  await input.click()
  await page.keyboard.insertText(prompt)
  await page.getByRole('button',{name:'发送消息',exact:true}).first().click()
  await until(()=>phase.issued,'local mock received '+key)
  if (accept!==undefined) {
    const dialog = page.getByRole('region',{name:'确认工作室操作'}).filter({hasText:title}).first()
    await until(async()=> {
      if (phase.result) throw Error('No approval presented, tool returned '+JSON.stringify(phase.result))
      return await dialog.isVisible()
    },'inline approval '+key)
    assert.equal(await page.locator('dialog[open], [aria-modal=true]').count(),0)
    assert.equal(await page.getByRole('region',{name:'创作',exact:true}).locator('[data-studio-review]').count(),1)
    if(args.images || args.cards){
      const choice=dialog.getByRole('button',{name:/确认.*8 张/})
      await until(async()=>{
        const error=dialog.locator('[role=alert]')
        if(await error.count()) throw Error(await error.first().innerText())
        return await choice.isVisible()
      },'read authorized images')
      assert.equal(await dialog.getByRole('button',{name:/第 .* 张配图/}).count(),8)
      assert((await dialog.innerText()).includes('小红书 · 图文'))
      await verifyAlbum(dialog)
      await dialog.getByRole('button',{name:'下一张',exact:true}).click()
      await dialog.getByText('2 / 8',{exact:true}).waitFor()
      await dialog.getByRole('button',{name:'上一张',exact:true}).click()
      assert(!(await dialog.innerText()).includes('cards/'))
      if (args.cards) {
        approvedHashes=await dialog.getByRole('button',{name:/第 .* 张配图/}).locator('img').evaluateAll(async nodes=>
          Promise.all(nodes.map(async node=>{
            const bytes=await (await fetch(node.src)).arrayBuffer()
            const digest=await crypto.subtle.digest('SHA-256',bytes)
            return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
          })))
        assert.equal(new Set(approvedHashes).size,8)
      }
    }
    await capture(key+'-approval')
    if (args.area==='works' && args.action==='create') assert.equal(await saved(args.title),0,'must never commit before confirmation')
    const choice=dialog.getByRole('button',{name:accept ? /允许|同意|批准|确认/ : /拒绝|不同意|取消/}).first()
    await choice.click()
    if(accept) await until(async()=>{
      const error=dialog.locator('[role=alert]')
      if(await error.count()) throw Error(await error.first().innerText())
      return !await dialog.isVisible()
    },'commit images')
  }
  const result=await until(()=>phase.result,'tool result '+key)
  if (args.area==='projects' && accept) {
    assert.equal(result.failed,false,result.text)
    return result
  }
  await page.getByText(phase.marker,{exact:false}).first().waitFor()
  await capture(key+'-after')
  if (accept!==undefined) {
    assert.equal(result.failed,!accept)
    if (args.area==='works' && args.action==='create') assert.equal(await saved(args.title),accept?1:0)
  }
  return result
}
try {
  browser=await chromium.connectOverCDP(await until(()=>endpoint,'local app CDP',45000))
  page=await until(()=>browser.contexts()[0].pages().find(p=>p.url().startsWith('dsh-app://app/')),'app window',45000)
  page.setDefaultTimeout(12000)
  await page.setViewportSize({width:1440,height:900})
  await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor({timeout:42000})
  assert(existsSync(join(profile,'harness/profiles/desktop')))
  assert(!existsSync(join(root,'unrelated')))
  await capture('home')
  if (process.env.M8_SOURCE==='project') {
    const args={area:'projects',action:'create',projectName:'腔镜手术机器人',channel:'小红书',
      title:'手术室里谁在操作？',body:'我们从读者关心的问题讲起。',tags:'#科普'}
    const before=page
    const source=async()=>Promise.all(['标题','正文','话题'].map(name=>before.getByRole('textbox',{name,exact:true}).inputValue()))
    const original=await source()
    const early=await interact('early','新建一个项目，介绍腔镜手术机器人',args)
    assert.equal(early.failed,true)
    assert.match(early.text,/先和作者沟通/)
    await interact('decline','给普通读者，小红书，聚焦谁在操作。',args,false)
    assert.equal(browser.contexts().flatMap(c=>c.pages()).filter(p=>p.url().startsWith('dsh-app://app/')).length,1)
    const result=await interact('approve','确认按这个选题创建并带入第一版文案。',args,true)
    assert.match(result.text,/文案已在右侧暂存/)
    page=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>p!==before&&p.url().startsWith('dsh-app://app/')),'new project')
    await page.getByRole('textbox',{name:'正文',exact:true}).waitFor({timeout:10000})
    for(const [name,key] of [['标题','title'],['正文','body'],['话题','tags']]) {
      assert.equal(await page.getByRole('textbox',{name,exact:true}).inputValue(),args[key])
    }
    await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor()
    await capture('native-project')
    await page.getByRole('button',{name:'我的工作室',exact:true}).click()
    await before.getByText('已收到工作室回执 approve',{exact:false}).first().waitFor()
    assert.deepEqual(await source(),original)
    console.log('PASS first turn refused, brief, decline, new project approval, exact editable seed, source intact')
  } else {
  const cwd=projectFolder(profile)
  assert(!existsSync(join(cwd,'cards')))
  const images=Array.from({length:8},(_,i)=>'cards/0'+String(i+1)+'.png')
  const cards = process.env.M8_SOURCE==='cards' ? [
    '清晨蓝\n早起半小时，看看天空第一抹蓝。',
    '树叶绿\n避开正午的强光，找一片透着光的叶子。',
    '果肉橙\n切开一只橙子，拍下果粒透亮的样子。',
    '墙面白\n给画面留一点空白，主角更容易被看见。',
    '晚霞粉\n等太阳落下，留意云边最后一圈暖色。',
    '灯下黄\n靠近窗户，看看街灯在玻璃上的倒影。',
    '夜幕紫\n蓝调时刻试着降低一点曝光，保留云的颜色。',
    '收集你的颜色\n按时间排好照片，做一本自己的色彩日记。',
  ] : undefined
  const title=cards?'一天里值得收藏的八种色彩':'晴天里的八张彩卡'
  const args={area:'works',action:'create',channel:'小红书',title,body:'每天记录一个颜色。',tags:'#日常 #色彩',...(cards ? {cards} : {images})}
  const control=name=>page.getByRole('button',{name,exact:true}).first()
  await control('X 英文').click()
  assert.equal(await control('X 英文').getAttribute('aria-pressed'),'true')
  const folder=join(profile,'Studio','Exports')
  const exportsCount=()=>existsSync(folder)?readdirSync(folder).filter(f=>f.endsWith('.png')).length:0
  if (!cards) {
    // The loopback model writes a deterministic image brief. A local fixture supplies the PNG bytes.
    // This checks handoff of generated assets separately from the quality of any image model.
    const existing=process.env.M8_SOURCE==='existing'
    const brief=images.map((name,i)=>({name,colorIndex:i}))
    if (!existing) {
      const generated=await interact('brief','请先列出八张色卡的顺序和配色。',{
        file_path:'./palette.json',content:JSON.stringify(brief),
      },undefined,undefined,'write')
      assert(!generated.failed,generated.text)
      assert.deepEqual(JSON.parse(readFileSync(join(cwd,'palette.json'),'utf8')),brief)
    }
    mkdirSync(join(cwd,'cards'))
    for(const {name,colorIndex} of brief) writeFileSync(join(cwd,name),png(colorIndex),{flag:'wx'})
    if (existing) {
      const seen=await interact('picture','请核对项目里已有的第一张配图。',{file_path:'./'+images[0]},undefined,undefined,'read_image')
      assert(!seen.failed,seen.text)
    }
    for(const [i,path] of images.entries()) assert.deepEqual(readFileSync(join(cwd,path)),png(i))
  }
  assert.equal(exportsCount(),0)
  const rejected=await interact('reject','请先提议一篇八张彩卡的小红书稿，我先检查。',args,false)
  assert.equal(rejected.failed,true)
  assert.equal(exportsCount(),0)
  assert.equal(await control('X 英文').getAttribute('aria-pressed'),'true')
  await control('作品').click()
  const created=await interact('accept','请把这八张彩卡按顺序附到同一篇作品。',args,true)
  const content=JSON.parse(created.text).data
  assert.equal(content.mediaCount,8)
  assert.equal(content.media.length,8)
  assert.equal(content.title,title)
  assert.equal(content.body,args.body)
  assert.equal(content.tags,args.tags)
  assert.equal(content.version,1)
  const pane=page.getByRole('region',{name:'创作'})
  await until(async()=>await pane.getByRole('textbox',{name:'标题',exact:true}).inputValue() === title,'directly editable title')
  assert.equal(await control('小红书').getAttribute('aria-pressed'),'true')
  assert.equal(await pane.getByRole('button',{name:/第 .* 张配图/}).count(),8)
  await verifyAlbum(pane)
  await control('下一张').click()
  await pane.getByText('2 / 8',{exact:true}).waitFor()
  await page.keyboard.press('ArrowRight')
  await pane.getByText('3 / 8',{exact:true}).waitFor()
  await control('第 8 张配图').click()
  await pane.getByText('8 / 8',{exact:true}).waitFor()
  await control('放大看图').click()
  await control('显示配文').click()
  assert.equal(await control('编辑文案').count(),0)
  const body=page.getByRole('textbox',{name:'正文',exact:true}).first()
  assert.equal(await body.inputValue(),args.body)
  await body.fill(args.body+' 调整。')
  await capture('edit-direct')
  await pane.getByRole('button',{name:'取消',exact:true}).first().click()
  assert.equal(exportsCount(),8)
  for(const [i,id] of content.media.entries()) {
    assert.match(id,/^MediaDesk-[0-9a-f-]{36}\.png$/)
    const bytes=readFileSync(join(folder,id))
    if (cards) {
      assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
      assert.equal(bytes.readUInt32BE(16),1080)
      assert.equal(bytes.readUInt32BE(20),1440)
      assert.equal(createHash('sha256').update(bytes).digest('hex'),approvedHashes[i])
    } else {
      assert.deepEqual(bytes,png(i))
      assert.deepEqual(readFileSync(join(cwd,images[i])),png(i))
    }
  }
  await page.reload()
  await page.locator('[data-composer-input][contenteditable=true]:visible').first().waitFor({timeout:40000})
  const read=await interact('read','请读回刚才那篇稿子的文字和附件顺序。',{area:'works',action:'get',id:content.id})
  assert.deepEqual(JSON.parse(read.text).data,content)
  await page.getByRole('button',{name:'发布准备',exact:true}).first().click()
  const section=page.getByRole('region',{name:'发布准备'})
  await section.getByText(/已选 8 \/ 8 份素材|8 份素材/).first().waitFor()
  assert.equal(await section.locator('input[type=checkbox]:checked').count(),8)
  await until(()=>section.locator('label img').evaluateAll(nodes=>nodes.length===8&&nodes.every(node=>node.complete&&node.naturalWidth>0)),
    'eight readable publish thumbnails')
  await capture('verified-publish')
  console.log('PASS loopback model, cancellation, one version with ordered PNG bytes, reload, read-back and 8/8 preflight')
  if (cards) {
    assert(!existsSync(join(cwd,'cards')))
    await section.getByRole('button',{name:'审阅成品',exact:true}).click()
    await control('标为已审阅').click()
    await control('发布准备').click()
    await until(()=>control('打开并填稿').isEnabled(),'native images ready for author handoff')
    await capture('native-reviewed')
    console.log('PASS no pre-existing image files, native 1080x1440 PNGs match eight distinct approved thumbnails in order')
  } else {
    await manualChecks(cwd,images,folder)
    await updateExistingWork(args,folder)
  }
  }
  assert.equal(mock.state.telemetry,0)
} catch (error) {
  if (page && !page.isClosed()) {
    await capture('failure')
    const cancel=page.locator('[data-studio-review]').getByRole('button',{name:'取消',exact:true}).first()
    if (await cancel.isVisible()) await cancel.click({timeout:1500}).catch(()=>{})
  }
  throw error
} finally {
  try { await browser?.close() } finally {
    if (child.exitCode===null && !child.signalCode) child.kill('SIGTERM')
    const fallback=setTimeout(()=>{ if(child.exitCode===null&&!child.signalCode) child.kill('SIGKILL') },5000)
    await exited
    clearTimeout(fallback)
    mock.close()
  }
}

async function verifyAlbum(scope) {
  const group=scope.getByRole('region',{name:'图文配图'})
  await until(async()=> {
    const error=group.getByRole('alert')
    if(await error.count()) throw Error(await error.first().innerText())
    return await group.locator('img').evaluateAll(nodes=>nodes.length===9&&nodes.every(node=>node.complete&&node.naturalWidth>0))
  },'all photo and thumbnail previews')
  const report=await group.evaluate(album=>{
    const screen=album.querySelector('img[alt=作品配图]').getBoundingClientRect()
    const counters=[...album.querySelectorAll('small')].map(node=>{
      const style=getComputedStyle(node)
      return {text:node.textContent,color:style.color,background:style.backgroundColor}
    })
    const thumbs=[...album.querySelectorAll('button[aria-pressed]')]
    const strip=thumbs[0].parentElement
    const arrows=[...album.querySelectorAll('button[aria-label=上一张],button[aria-label=下一张]')]
    const first=thumbs[0].getBoundingClientRect()
    const last=thumbs.at(-1).getBoundingClientRect()
    const frame=strip.getBoundingClientRect()
    const visible=first.left>=frame.left-1&&last.right<=frame.right+1&&strip.scrollWidth<=strip.clientWidth+1
    const outside=arrows.length===2&&arrows.every(button=>button.getBoundingClientRect().top>=screen.bottom)
    return {width:screen.width,height:screen.height,counters,visible,outside}
  })
  assert(report.width>170&&report.height>200,JSON.stringify(report))
  assert.equal(report.counters.length,9)
  assert(report.visible&&report.outside,JSON.stringify(report))
  for(const counter of report.counters) {
    const light=css=>{
      const [r,g,b,a=1]=css.match(/[\d.]+/g).map(Number)
      return [r,g,b].reduce((n,v,i)=>{
        const value=(v*a+255*(1-a))/255
        return n+[0.2126,0.7152,0.0722][i]*(value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4)
      },0)
    }
    const levels=[light(counter.color),light(counter.background)].sort((a,b)=>a-b)
    assert((levels[1]+0.05)/(levels[0]+0.05)>4.5,JSON.stringify(counter))
  }
}

function projectFolder(profile) {
  const snapshot=JSON.parse(readFileSync(join(profile,'harness/storages/workspace.json'),'utf8'))
  const workspace=snapshot.tables.workspaces[snapshot.global.defaultWorkspaceId]
  const path=snapshot.tables.environments[workspace.defaultEnvironmentId].resources[0].path
  const suffix=relative(join(profile,'Studio'),path)
  assert(!isAbsolute(suffix) && !suffix.startsWith('..'),'First-use conversation was created outside this isolated project')
  return path
}

function stream(response, model, payload) {
  const tool = typeof payload !== 'string'
  const events = [
    { type: 'message_start', message: { id: randomUUID(), role:'assistant',model, type:'message', content:[],usage: { input_tokens: 5, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: tool ? { type: 'tool_use', id: payload.id, name:payload.name, input: {} } : { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: tool ? { type:'input_json_delta',partial_json: JSON.stringify(payload.args) } : { type:'text_delta',text:payload } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: tool ? 'tool_use' : 'end_turn', stop_sequence:null }, usage: { output_tokens: 8 } },
    { type: 'message_stop' },
  ]
  response.writeHead(200, { 'content-type':'text/event-stream', 'cache-control':'no-store' })
  response.end(events.map(entry => 'event: '+entry.type+'\ndata: '+JSON.stringify(entry)+'\n\n').join(''))
}

async function provider(root) {
  const log = event => {
    appendFileSync(join(root, 'provider.ndjson'),JSON.stringify(event)+'\n')
    console.log('mock',event)
  }
  const state = { phase: undefined, telemetry: 0, error: undefined }
  const server = createServer(async (request,response) => {
    try {
      if (request.url === '/logs') {
        state.telemetry++
        request.resume()
        return response.writeHead(204).end()
      }
      if (request.method !== 'POST' || !/^\/(?:[\w.-]+\/)*messages(?:\?|$)/.test(request.url)) {
        log({kind:'unexpected-route',path:request.url.split('?')[0].slice(0,70)})
        request.resume()
        return response.writeHead(404).end()
      }
      let body = ''
      request.setEncoding('utf8')
      for await (const part of request) {
        body += part
        if (body.length > 5242880) throw Error('Unexpectedly large request')
      }
      const { model, messages, tools } = JSON.parse(body)
      const phase = state.phase
      if (!tools?.length || !phase) {
        log({kind:'auxiliary',model})
        return stream(response, model,'离线创作测试')
      }
      const visible = tools.some(entry => entry.name === 'mediadesk_studio') && tools.some(entry => entry.name === phase.name)
      const blocks = messages.flatMap(row => Array.isArray(row.content)?row.content:[])
      const result = blocks.find(entry => entry.type === 'tool_result' && entry.tool_use_id === phase.id)
      if (!visible) {
        state.error = new Error('No mediadesk_studio declaration on the actual model request')
        log({kind:'missing',model,tools:tools.map(t=>t.name)})
        return stream(response, model,'本会话未启用工作室工具。')
      }
      if (result) {
        phase.result = { failed: result.is_error===true, text: typeof result.content==='string' ? result.content :
          result.content.filter(part=>part.type==='text').map(part=>part.text).join('\n') }
        log({kind:'result',id:phase.id,failed:phase.result.failed,text:phase.result.text.slice(0,300)})
        if (phase.gate) await phase.gate
        return stream(response,model,phase.marker + (phase.links || ''))
      }
      if (phase.issued || !body.includes(phase.prompt)) {
        log({kind:'unexpected-turn',id:phase.id,toolResultCount:blocks.filter(entry=>entry.type==='tool_result').length})
        return stream(response,model,'没有新的操作。')
      }
      phase.issued = true
      log({kind:'tool',id:phase.id,args:phase.args,model,visible})
      return stream(response,model,phase)
    } catch (error) {
      state.error = error
      if (!response.writableEnded) response.writeHead(500).end()
    }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url = 'http://127.0.0.1:'+server.address().port
  return { state, url, start: (key,prompt,args,name='mediadesk_studio',links='') => {
    const phase = { id:'call_muse_'+key, prompt, args,name,links, marker:'已收到工作室回执 '+key, issued:false }
    state.phase = phase
    return phase
  }, close: () => { server.closeAllConnections(); server.close() } }
}

function png(i) {
  const number=n=>{ const b=Buffer.alloc(4); b.writeUInt32BE(n); return b }
  const chunk=(tag,payload)=>{
    const data=Buffer.concat([Buffer.from(tag),payload])
    return Buffer.concat([number(payload.length),data,number(crc32(data))])
  }
  const w=180,h=240
  const pixels=Buffer.alloc(h*(1+w*3))
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const dot=(x-w/2)**2+(y-h/2)**2 < 50**2
    pixels.set(dot?[70+20*i,196-11*i,98+12*i]:[239-i*10,239-i,251],y*(w*3+1)+1+x*3)
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR',Buffer.concat([number(w),number(h),Buffer.from([8,2,0,0,0])])),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])
}

async function manualChecks(cwd,images,folder) {
  const fileCount=()=>readdirSync(folder).filter(f=>f.endsWith('.png')).length
  const button=name=>page.getByRole('button',{name,exact:true}).first()
  const text=name=>page.getByRole('textbox',{name,exact:true}).first()
  const chosen=page.getByRole('region',{name:'核对配图'})
  const confirm=chosen.getByRole('button',{name:/确认加入/})
  const cancel=chosen.getByRole('button',{name:'取消'})
  const select=async(name,files)=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),button(name).click()])
    assert(picker.isMultiple())
    await picker.setFiles(files)
    await chosen.waitFor()
    assert.equal(await page.locator('dialog[open],[aria-modal=true]').count(),0)
  }
  const archive=join(cwd,'八图.zip')
  writeFileSync(join(cwd,'overview.png'),png(9))
  writeFileSync(join(cwd,'note.txt'),'图文说明')
  execFileSync('/usr/bin/zip',['-q',archive,'overview.png','note.txt',...images.slice().reverse()],{cwd})
  const broken=join(cwd,'broken.png')
  writeFileSync(broken,'broken image',{flag:'wx'})
  const count=fileCount()
  const title='手选生成的八张配图'
  await button('返回文案').click()
  await button('＋ 新建').click()
  await text('标题').fill(title)
  await text('正文').fill('暂存正文保留')
  await text('话题').fill('#今日')
  const files=images.map(f=>join(cwd,f)).reverse()
  await select('添加配图',files)
  await chosen.getByText(/本次选中 8 张/).waitFor()
  await cancel.click()
  assert.equal(fileCount(),count)
  await select('添加配图',[...files,broken])
  await confirm.click()
  await chosen.getByRole('alert').filter({hasText:/无法解码/}).waitFor()
  await capture('invalid-image')
  assert.equal(fileCount(),count)
  await cancel.click()
  await select('添加配图',files)
  await capture('manual-images')
  await confirm.click()
  await chosen.waitFor({state:'hidden'})
  assert.equal(fileCount(),count+8)
  assert.equal(await saved(title),0)
  await page.reload()
  await text('标题').waitFor({timeout:30000})
  assert.equal(await text('标题').inputValue(),title)
  assert.equal(await text('正文').inputValue(),'暂存正文保留')
  assert.equal(await text('话题').inputValue(),'#今日')
  const journal=await page.evaluate(()=>JSON.parse(localStorage.getItem('mediadesk.local-drafts.v1')))
  const note=journal.entries.find(n=>n.id===journal.active)
  assert.equal(note.media.length,8)
  for(const [i,id] of note.media.entries()) assert.deepEqual(readFileSync(join(folder,id)),png(i))
  await capture('manual-resumed')
  await button('保存版本').click()
  assert.equal(await saved(title),1)
  await select('添加配图',[files[0]])
  await confirm.click()
  await chosen.getByRole('alert').filter({hasText:/重复/}).waitFor()
  await cancel.click()
  assert.equal(fileCount(),count+8)
  await button('发布准备').click()
  await button('审阅成品').click()
  await button('标为已审阅').click()
  await button('发布准备').click()
  await until(()=>button('打开并填稿').isEnabled(),'8 PNG ready without uploading')
  await capture('manual-reviewed')
  await button('返回文案').click()
  await button('＋ 新建').click()
  await text('标题').fill('资料页 ZIP')
  await text('正文').fill('文字不受附件影响')
  await button('导入素材').click()
  await select('＋ 选择素材',archive)
  await chosen.getByText(/本次选中 8 张/).waitFor()
  assert.equal(await chosen.getByRole('checkbox').count(),9)
  assert.equal(await chosen.getByRole('checkbox',{checked:true}).count(),8)
  await capture('manual-archive')
  await confirm.click()
  await chosen.waitFor({state:'hidden'})
  await button('保存版本').click()
  assert.equal(await saved('资料页 ZIP'),1)
  assert.equal(fileCount(),count+16)
  await capture('manual-archive-saved')
  console.log('PASS real file picker, cancellation, corrupt and duplicate prevention, draft recovery, save, audit, publish readiness and ZIP')
}

async function updateExistingWork(args,folder){
  const input={...args,title:'需要补图的手记'}
  delete input.images
  const work=JSON.parse((await interact('initial-copy','请先建一个文字作品，稍后补图。',input,true)).text).data
  assert.equal(work.mediaCount,0)
  const changes={area:'works',action:'update',id:work.id,revision:work.revision,images:args.images}
  const zipped=await interact('unsupported','尝试旧版压缩包时请明确拒绝。',{...changes,images:['八图.zip']})
  assert.equal(zipped.failed,true)
  assert.match(zipped.text,/压缩包/)
  await interact('decline-append','请把这八张图片依序加入现有作品，我先看一眼。',changes,false,input.title)
  const updated=await interact('append','我已核实内容，请再次提议为同一作品添加八张图。',changes,true,input.title)
  const next=JSON.parse(updated.text).data
  assert.equal(next.id,work.id)
  assert.equal(await saved(input.title),1)
  assert.equal(next.version,2)
  assert.equal(next.title,input.title)
  assert.equal(next.body,input.body)
  assert.equal(next.tags,input.tags)
  assert.equal(next.mediaCount,8)
  for(const [i,id] of next.media.entries()) assert.deepEqual(readFileSync(join(folder,id)),png(i))
  const invalid=await interact('unsafe','模拟错误来源。',{...changes,revision:next.revision,images:['../private.png']})
  assert.equal(invalid.failed,true)
  const restored=await interact('again','确认补图后保存的作品版本和顺序。',{area:'works',action:'get',id:work.id})
  assert.deepEqual(JSON.parse(restored.text).data,next)
  console.log('PASS update one existing text-only work directly, decline and retry, reject ZIP and invalid source')
}
