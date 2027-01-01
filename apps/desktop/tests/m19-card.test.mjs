/** Drive the staged studio tool and the mounted editor with synthetic author turns and private media. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

const root = process.env.ALCA_TEST_ROOT ?? dirname(resolve(execFileSync('git',['rev-parse','--git-common-dir'],{encoding:'utf8'}).trim()))
const get = { area:'media',action:'get' }
const sentence = '确认删除当前临时稿中剩余的旧图，并重新排版替换为 8 张卡。'
const fresh = Array.from({length:8},(_,i)=>'新标题'+(i+1)+'｜新说明'+(i+1))
const full = '整组替换为8张知识卡：\n'+fresh.join('\n')
const files = Array.from({length:8},()=> 'MediaDesk-'+crypto.randomUUID()+'.png')

async function fixture(t,media=files) {
  const folder=mkdtempSync(join(tmpdir(),'alca-set-'))
  t.after(()=>rmSync(folder,{recursive:true,force:true}))
  mkdirSync(join(folder,'node_modules/@deepseek-ai'),{recursive:true})
  symlinkSync(join(root,'packages/core/tools'),join(folder,'node_modules/@deepseek-ai/dsh-tools'),'dir')
  const path=join(folder,'studio.mjs')
  copyFileSync(join(import.meta.dirname,'../scripts/mediadesk-studio.mjs'),path)
  const {apply}=await import(path)
  const sent=[], events=[{type:'turn/start',seq:1}]
  const session={id:'one',snapshotEvents:()=>events}
  const host=Object.assign(new EventEmitter(),{env:{MEDIADESK_PREVIEW_HOST:'1'},connected:true})
  const view={id:'work',channel:'小红书',source:'draft',sample:false,revision:'rev',status:'ready',media}
  host.send=({request})=>{
    const a=request.args
    sent.push(a)
    const data=a.action==='get'?view:{status:'applying',mediaId:a.mediaId}
    host.emit('message',{type:'mediadesk-studio:result',requestId:request.requestId,result:{ok:true,data}})
  }
  let tool
  const mock=t.mock.getter(globalThis,'process',()=>host)
  apply({on:(_,stop)=>t.after(stop),tools:{register:value=>{tool=value}}})
  mock.mock.restore()
  return {sent,view,events,
    say:(content,kind='user')=>events.push({type:'user/message',seq:events.length+1,time:Date.now(),data:{source:{kind},content}}),
    run:async args=>{
      const swap=t.mock.getter(globalThis,'process',()=>host)
      try{return JSON.parse(await tool.execute(args,{agent:{session},signal:new AbortController().signal}))}
      finally{swap.mock.restore()}
    }}
}

test('one author request yields one revision-bound set update, never individual deletions',async t=>{
  const {say,run,sent,view}=await fixture(t)
  say(sentence)
  const read=await run(get)
  assert.equal(read.textTarget,undefined)
  assert.equal(read.renumber?.action,'update')
  const action=read.renumber
  for(const change of [{instruction:'删除第一张'},{revision:'other'},{mediaId:files[1]},{id:'other'}]){
    await assert.rejects(run({...action,...change}))
  }
  await assert.rejects(run({area:'works',action:'update',id:'work',revision:'rev',cards:['擅改\n内容']}))
  await run(action)
  await assert.rejects(run(action))
  const after=files.map(()=> 'MediaDesk-'+crypto.randomUUID()+'.png')
  Object.assign(view,{media:after,revision:'new',renumbered:{revision:'rev',page:0,before:files,after}})
  assert.match((await run(get)).nextStep,/整组.*8 张.*撤销/)
  view.media=after.slice(1)
  assert.doesNotMatch((await run(get)).nextStep,/已核实/)
  assert.equal(sent.filter(x=>x.action!=='get').length,1)
})

test('missing pages, stale turns and refusals never grant partial writes',async t=>{
  const {say,run,sent}=await fixture(t,files.slice(2))
  say(sentence)
  const read=await run(get)
  assert.equal(read.renumber,undefined)
  assert.match(read.nextStep,/完整.*标题.*说明/)
  for(const message of ['先不要'+sentence,sentence+'？',full.split('\n').slice(0,-1).join('\n'),'可以']){
    say(message)
    assert.equal((await run(get)).renumber,undefined)
  }
  say(full)
  const {renumber}=await run(get)
  assert.ok(renumber)
  say('取消')
  await assert.rejects(run(renumber))
  assert.deepEqual(sent,sent.map(()=>get))
})

test('single-page renumber stays separate',async t=>{
  const {say,run}=await fixture(t)
  say('删除第二张，并重新编号')
  const {renumber}=await run(get)
  assert.equal(renumber.mediaId,files[1])
  await run(renumber)
})

// The browser renders real canvas PNGs. Only the private file store and the final journal write are in memory.
async function editor(t,original) {
  const req=createRequire(join(root,'apps/web/package.json'))
  const {chromium}=req('playwright')
  const {buildSync}=createRequire(req.resolve('tsx'))('esbuild')
  const bundle=buildSync({bundle:true,write:false,jsx:'automatic',loader:{'.jpg':'empty'},
    define:{'process.env.NODE_ENV':'"production"'},nodePaths:[join(root,'apps/web/node_modules')],
    stdin:{resolveDir:resolve('packages/client/ui-layout/src/client'),contents:`
      import {createElement,useState} from 'react'
      import {flushSync} from 'react-dom'
      import {createRoot} from 'react-dom/client'
      import {useRenumber} from './Renumber.tsx'
      import {renderCard} from './render-card.ts'
      import {rememberCard,cardDigest} from './card-edit.ts'
      const store=new Map()
      window.writes=[]
      window.mediaDeskMedia=async ({op,file,bytes})=>{
        if(op==='read')return {ok:true,bytes:store.get(file)}
        if(op!=='image'||window.failAt===++window.saved)return {ok:false}
        const name='MediaDesk-'+crypto.randomUUID()+'.png'
        store.set(name,bytes)
        return {ok:true,file:name}
      }
      window.saved=0
      window.start=async files=>{
        for(const [i,file] of files.entries()){
          const img=await renderCard('标题'+i+'\\n说明'+i,i,files.length)
          store.set(file,new Uint8Array(await img.arrayBuffer()))
          await rememberCard(img)
        }
        function Editor(){
          const [state,set]=useState({files,position:3,revision:'rev'})
          window.port=useRenumber({...state,id:'work',scope:'test',enabled:true,current:()=>!window.stale,
            write:(files,position)=>{writes.push(files);set({files,position,revision:crypto.randomUUID()})}})
          return port.controls
        }
        flushSync(()=>createRoot(document.body).render(createElement(Editor)))
      }
      window.printed=async ()=>Promise.all(writes.at(-1).map(async file=>{
        const bytes=store.get(file)
        const png=await createImageBitmap(new Blob([bytes]))
        const card=JSON.parse(localStorage.getItem(await cardDigest(bytes.buffer)))
        return [png.width,png.height,card.index,card.count,card.text]
      }))
    `}})
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const pageErrors=[]
  let failPage
  const pageFailed=new Promise((_,reject)=>{failPage=reject})
  pageFailed.catch(()=>{})
  page.on('pageerror',error=>{pageErrors.push(error);failPage(error)})
  const details=error=>{
    const message=error instanceof Error?error.stack??error.message:String(error)
    const pages=pageErrors.map(value=>value.stack??value.message??String(value)).join('\n')
    return new Error(`Card editor did not mount in real Chrome: ${message}${pages?'\nUncaught page errors:\n'+pages:''}`,{cause:error})
  }
  try{
    await page.route('https://editor.test/',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}))
    await page.goto('https://editor.test/')
    await page.addScriptTag({content:bundle.outputFiles[0].text})
    await page.evaluate(names=>window.start(names),original)
    await Promise.race([page.waitForFunction(()=>window.port),pageFailed])
  }catch(error){
    throw details(error)
  }
  return page
}

test('eight decoded cards replace once, undo restores the original names, failed writes keep the draft',async t=>{
  const page=await editor(t,files)
  const {say,run,sent}=await fixture(t)
  say(sentence)
  const {renumber}=await run(get)
  assert.ok(renumber)
  await run(renumber)
  const update=sent.at(-1)
  const apply=async failAt=>{
    const result=await page.evaluate(({update,failAt})=>{
      window.failAt=failAt
      return port.dispatch(update)
    },{update,failAt})
    assert.equal(result?.data?.status,'applying')
    await page.waitForFunction(()=>port.read().status!=='applying')
  }
  await apply(5)
  assert.deepEqual(await page.evaluate(()=>writes),[])
  assert.equal(await page.evaluate(()=>port.read().status),'error')
  await page.getByText('关闭',{exact:true}).click()
  await apply()
  assert.deepEqual(await page.evaluate(()=>printed()),files.map((_,i)=>[1080,1440,i,8,'标题'+i+'\n说明'+i]))
  await page.getByText('撤销重排',{exact:true}).click()
  await page.waitForFunction(()=>writes.length===2)
  assert.deepEqual(await page.evaluate(()=>writes[1]),files)
})

test('the author can supply all eight replacement cards when only six original pages remain',async t=>{
  const original=files.slice(2)
  const {say,run,sent}=await fixture(t,original)
  say(full)
  const {renumber}=await run(get)
  assert.ok(renumber)
  await run(renumber)
  const page=await editor(t,original)
  await page.evaluate(()=>localStorage.clear())
  assert.equal((await page.evaluate(a=>port.dispatch(a),sent.at(-1)))?.ok,true)
  await page.waitForFunction(()=>port.read().status!=='applying')
  assert.deepEqual(await page.evaluate(()=>printed()),fresh.map((line,i)=>[1080,1440,i,8,line.replace('｜','\n')]))
  assert.equal(await page.evaluate(()=>writes.length),1)
})

test('a current draft command never targets a saved work or a sample, and cannot cross turns',async t=>{
  const {say,run,view,events}=await fixture(t)
  say(sentence)
  view.source='work'
  assert.equal((await run(get)).renumber,undefined)
  view.source='draft'
  view.sample=true
  assert.equal((await run(get)).renumber,undefined)
  view.sample=false
  say('请把这8张知识卡重新排版并整组替换。')
  const {renumber}=await run(get)
  assert.ok(renumber)
  events.push({type:'turn/end',seq:events.length+1})
  await assert.rejects(run(renumber))
  say('请先别把这8张知识卡重新排版并整组替换。')
  await assert.rejects(run(renumber))
})

test('missing original text, cancellation and intervening edits leave no journal write',async t=>{
  const page=await editor(t,files)
  const {say,run,sent}=await fixture(t)
  say(sentence)
  await run((await run(get)).renumber)
  const action=sent.at(-1)
  await page.evaluate(()=>localStorage.clear())
  await page.evaluate(a=>port.dispatch(a),action)
  await page.waitForFunction(()=>port.read().status==='error')
  assert.match(await page.evaluate(()=>port.read().message),/完整新卡/)
  assert.equal(await page.evaluate(()=>window.saved),0)
  await page.getByText('关闭',{exact:true}).click()
  say(full)
  await run((await run(get)).renumber)
  const replace=sent.at(-1)
  await page.evaluate(a=>{
    const media=window.mediaDeskMedia
    window.mediaDeskMedia=async request=>{
      if(request.op==='image')await new Promise(resolve=>{window.resume=resolve})
      return media(request)
    }
    port.dispatch(a)
  },replace)
  await page.waitForFunction(()=>window.resume!==undefined)
  await page.getByText('取消重排',{exact:true}).click()
  await page.evaluate(()=>{window.resume();window.resume=undefined})
  assert.equal(await page.evaluate(()=>port.read().status),'error')
  await page.getByText('关闭',{exact:true}).click()
  await page.evaluate(a=>port.dispatch(a),replace)
  await page.waitForFunction(()=>window.resume!==undefined)
  await page.evaluate(()=>{window.stale=true;window.resume()})
  await page.waitForFunction(()=>port.read().status==='error')
  assert.deepEqual(await page.evaluate(()=>writes),[])
})

test('only a failed reprint permits retry from an error with a fresh complete author request',async t=>{
  const {say,run,view,sent}=await fixture(t)
  say(sentence)
  await run((await run(get)).renumber)
  view.status='error'
  view.message='无法核实全部原文'
  assert.match((await run(get)).nextStep,/失败原因/)
  say(full)
  assert.equal((await run(get)).renumber,undefined)
  view.renumberFailed=true
  const {renumber}=await run(get)
  assert.ok(renumber)
  await assert.rejects(run({...renumber,instruction:renumber.instruction+'\n擅自改写｜未授权内容'}))
  await run(renumber)
  assert.deepEqual(sent.at(-1).instruction.split('\n').slice(1),fresh)
})
