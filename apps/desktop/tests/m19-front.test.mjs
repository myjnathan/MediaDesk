import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'

const load=createRequire(resolve(process.env.ALCA_TEST_ROOT || '.', 'apps/web/package.json'))
const {chromium}=load('playwright')
const ts=load('typescript')
const source=readFileSync('packages/client/ui-layout/src/client/Studio.tsx','utf8')
const code=source.slice(source.indexOf("if (toolArgs.action === 'motion')"),source.indexOf('if(previewMotion)'))
const deliver=ts.transpileModule('function deliver(toolArgs){'+code+'}',{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText
test('the real motion handler appends once, preserves selection and handles storage failure', async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage()
  await page.route('https://studio.test/',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}))
  await page.goto('https://studio.test/')
  await page.addScriptTag({content:`
   const ticket='t',visibleId='original',canStage=true,work={id:'base'},current={version:3},active='抖音'
   const cache={current:{entries:[{id:visibleId,title:'手改稿'}],active:visibleId,revision:'r0'}}
   const randomUUID=()=>crypto.randomUUID(), canResumeNote=n=>!!n.media?.length
   let shown,full=false
   function offer(m){shown=m}
   function setMeter(){}
   function motionScope(){return cache.current.revision}
   function track(entries,active){
    if(full)return false
    cache.current={entries,active,revision:randomUUID()}
    localStorage.saved=JSON.stringify(cache.current)
    return true
   }
   const msg={action:'motion',id:visibleId,revision:ticket,title:'新片',mediaId:'MediaDesk-'+randomUUID()+'.mp4',auto:true,job:randomUUID()}
   `+deliver})
  assert.equal(await page.evaluate(()=>deliver({...msg,revision:'past'}).ok),false)
  assert.equal(await page.evaluate(()=>deliver({...msg,auto:false,sample:1}).ok),true)
  assert.equal(await page.evaluate(()=>localStorage.length),0)
  assert.equal(await page.evaluate(()=>deliver(msg).ok),true)
  const original=await page.evaluate(()=>JSON.parse(localStorage.saved||'{}'))
  assert.equal(original.active,'original')
  assert.deepEqual(original.entries[0],{id:'original',title:'手改稿'})
  assert.equal(original.entries.length,2)
  assert.equal(original.entries[1].kind,'fresh')
  assert.equal(original.entries[1].base,'base')
  assert.equal(original.entries[1].channel,'抖音')
  assert.deepEqual(original.entries[1].media,[await page.evaluate(()=>msg.mediaId)])
  assert.equal(await page.evaluate(()=>shown.scope),original.revision)
  await page.evaluate(()=>{deliver(msg);deliver({...msg,auto:false})})
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.saved)),original)
  assert.equal(await page.evaluate(()=>{full=true;return deliver({...msg,mediaId:'MediaDesk-'+randomUUID()+'.mp4'}).ok}),false)
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.saved)),original)
 }finally{await browser.close()}
})
