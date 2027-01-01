/** Offline dispatch and AX observations only. No desktop, account or renderer. */
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,realpathSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {fillScript} from '../src/studio-platforms.ts'
import {runInNewContext} from 'node:vm'
import * as director from '../scripts/director/director.mjs'
import {registerDirector} from '../scripts/director/director.mjs'

const create={action:'create',copy:'湖面副本01',a:'A.mp4',b:'B.mp4',caption:'留出水面'}
const edit={action:'caption',version:1,caption:'看船头'}
function fixture(t,connector){
 const home=join(realpathSync(mkdtempSync(join(tmpdir(),'alca-edit-'))),'harness')
 mkdirSync(home)
 t.after(()=>rmSync(join(home,'..'),{force:true,recursive:true}))
 const tools=new Map(),events=[],writes=[],skills=[],calls=[]
 const session={id:'one',snapshotEvents:()=>events}
 const view={status:'ready',id:'draft',draftKey:randomUUID()}
 const state={count:0,seconds:8,win:'42',zoom:20}
 const say=content=>events.push({seq:events.length+1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content}})
 say('请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面')
 function windows(){
  const win={windowId:state.win,title:'剪映专业版',isOnScreen:true,onCurrentSpace:true,bounds:{x:0,y:0,width:1000,height:800}}
  if(state.hint)return [win,{...win,windowId:'hint',appName:'剪映专业版',title:'Window',bounds:{x:105,y:122,width:66,height:state.hint}}]
  return state.duplicate?[win,{...win,windowId:'other'}]:[win]
 }
 function tree(){
  if(state.home)return '- [1] AXButton "湖面副本01" bounds=[10,20,80,30]'
  const rows=[]
  function row(role,title,id,x,y,w=80,flags='',value=''){
   rows.push('- ['+(rows.length+1)+'] AX'+role+flags+' "'+title+'"'+value+' id="'+id+'" bounds=['+[x,y,w,32]+']')
  }
  if(!connector?.generic)row('StaticText',state.copy??create.copy,'projectName',500,0)
  row('StaticText','00:00:'+String(state.count===2?state.seconds+10:state.count?state.seconds:0).padStart(2,'0')+':00','totalProgress',520,340)
  row('StaticText','00:00:0'+(state.selected===1?state.seconds:state.head??0)+':00','currentProgress',400,340)
  row('Button','A.mp4','materialA',80,180)
  if(!state.noB)row('Button','B.mp4','materialB',200,180)
  row('Group','主轨道','mainTrack',80,620,900)
  row('Button','向右裁剪','trimRight',25,440)
  row('Group','时间尺','timelineRuler',80,490,900)
  row('Button','关闭','close',10,0)
  row('Button','添加默认文本','addText',20,280)
  const width=state.seconds*state.zoom
  if(state.count&&!state.missed)row('Group','A.mp4','MTLSVideoP0',80,620,width,state.selected===0?' selected':'')
  if(state.count===2)row('Group','B.mp4','MTLSVideoP1',80+width,620,10*state.zoom,state.selected===1?' selected':'')
  if(state.text){
   row('Group',state.text,'MTLSTextP0',80+width,550,3*state.zoom,state.selected===2?' selected':'')
   if(state.selected===2)row('TextArea','','automationtextArea',780,140,200,state.focus&&!state.blur?' focused':'',
    ' = "'+state.text+'"'+(state.range?' selection=[0,'+state.text.length+']':''))
  }
  return rows.join('\n')
 }
 let snapshot=0
 function cua({method,params:p}){
  if(method==='getCapabilities')return {platform:'macos',sessionLocked:false,permissions:{accessibility:true,screenRecording:true}}
  if(method==='findApps')return [{displayName:'剪映专业版',identity:connector?'/Applications/VideoFusion-macOS.app':'/Applications/JianyingPro.app',isRunning:true}]
  if(method==='getApp')return {appHandle:'app',running:true,name:state.badApp?'其他程序':'剪映专业版'}
  if(method==='listWindows')return windows()
  if(method==='getState')return {appHandle:'app',windowId:state.win,focusedWindowId:state.hintFocus?'hint':state.win,windows:windows(),tree:state.replay??tree(),snapshotId:state.noSnapshot?undefined:String(++snapshot),truncated:false}
  writes.push({method,...p})
  if(method==='drag')state.count++
  if(method==='click'){
   const line=tree().split('\n').find(s=>s.startsWith('- ['+p.elementId+']'))
   if(p.normalized&&!state.ignoreHead)state.head=Math.round((p.x-80)/state.zoom)
   if(line?.includes('向右裁剪'))state.seconds=state.head
   if(state.home){state.home=false;state.win='44';state.zoom=25}
   else if(line?.includes('"关闭"')){state.home=true;state.win='43'}
   else if(line?.includes('MTLSVideoP'))state.selected=line.includes('VideoP0')?0:1
   else if(line?.includes('添加默认文本')){state.selected=2;state.text='默认文本'}
   else if(line?.includes('MTLSTextP'))state.selected=2
   else if(line?.includes('automationtextArea'))state.focus=true
  }
  if(method==='pressKey'&&p.key==='a')state.range=true
  if(method==='typeText'){state.text=p.text;state.range=false}
  state.onWrite?.(method)
  return {dispatched:!state.failed}
 }
 function mount(){
  registerDirector({on:(_,f)=>t.after(f),skills:connector&&{register:skill=>skills.push(skill)},tools:{
   get:name=>connector?.names.includes(name)?{name}:undefined,
   register:tool=>tools.set(tool.name,tool),
   async execute({calls:[call],agent}){
    assert.equal(agent.session,session)
    calls.push(call.name)
    if(call.name.startsWith('mcp__')){
     const data=connector.answer(call.name,JSON.parse(call.arguments),state)
     const value=call.name.endsWith('list_projects')?{content:[{type:'text',text:JSON.stringify(data)}]}:{content:[],structuredContent:data}
     return {results:[{callId:call.id,result:{isError:false,value}}]}
    }
    assert.equal(call.name,'cua_run_code')
    const logs=[]
    await runInNewContext('(async()=>{'+JSON.parse(call.arguments).code+'})()',{
     inspect:s=>logs.push(s),tools:{cua:op=>{
      const response=cua(op)
      if(!state.noReceipt)events.push({type:'tool/ptc-dispatch',seq:events.length+1,data:{rootCallId:call.id,name:'cua',arguments:op,isError:false,content:[{type:state.badType?'image':'text',text:JSON.stringify(state.wrongReceipt?{}:response)}]}})
      return response
     }},
    })
    return {results:[{callId:state.badCall?'different':call.id,result:{isError:false,value:{logs}}}]}
   }}},{home,defineTool:v=>v,ToolArgsError:Error,textOf:String,
    mediaInput:rows=>rows.findLast(e=>e.type==='user/message'),requestStudio:async()=>{state.onStudio?.();return JSON.stringify({ok:true,data:view})}})
 }
 mount()
 const run=async args=>{
  const tool=tools.get('alca_jianying')
  assert.ok(tool,'studio director must register a callable Jianying specialist')
  return JSON.parse(await tool.execute(args,{agent:{session},signal:AbortSignal.timeout(5000)}))
 }
 return {run,writes,state,say,session,view,mount,tools,skills,calls}
}

test('ambiguous window, wrong project, unplaced A and cancelled drag stop at a checkpoint',async t=>{
 for(const key of ['duplicate','copy','missed','takeover']){
  const h=fixture(t)
  if(key==='takeover')h.state.onWrite=()=>h.say('停，我来接管')
  else h.state[key]=key==='copy'?'原件':true
  const r=await h.run(create)
  assert.ok(['stopped','cancelled'].includes(r.state))
  assert.ok(r.checkpoint)
  assert.equal(h.writes.length,['duplicate','copy'].includes(key)?0:1)
 }
})

test('two verified placements survive reopen and a fresh B edit preserves manual A on undo',async t=>{
 const h=fixture(t)
 const first=await h.run(create)
 assert.equal(first.state,'reopened',JSON.stringify(first))
 assert.equal(h.state.win,'44')
 assert.deepEqual(h.writes.filter(w=>w.method==='drag').map(w=>w.normalized),[true,true])
 h.state.seconds=7
 h.mount()
 h.say('只改后半段字幕为看船头')
 h.writes.length=0
 const value=await h.run(edit)
 assert.equal(value.state,'edited',JSON.stringify(value))
 assert.equal(value.timeline.aSeconds,7)
 assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头'])
 assert.ok(!h.writes.some(w=>w.method==='drag'))
 h.say('撤销小雀的字幕修改')
 assert.equal((await h.run({action:'undo',version:value.version})).timeline.caption,'留出水面')
 assert.equal(h.state.seconds,7)
})

test('stale session, input focus loss and conflicting subtitles never type',async t=>{
 for(const key of ['session','blur','text','ticket']){
  const h=fixture(t)
  await h.run(create)
  h.say('只改 B 字幕为看船头')
  h.writes.length=0
  if(key==='session')h.session.id='another'
  if(key==='ticket')h.state.onWrite=()=>{h.view.draftKey=randomUUID()}
  if(key==='blur')h.state.blur=true
  if(key==='text')h.state.text='作者手改'
  h.state.focus=false
  const value=await h.run(edit)
  assert.ok(['stopped','conflict'].includes(value.state),JSON.stringify(value))
  assert.equal(h.writes.some(w=>w.method==='typeText'),false)
  if(key==='text'){
   assert.equal(value.candidate,'看船头')
   assert.equal((await h.run({action:'status'})).timeline.caption,'作者手改')
  }
 }
})

test('export fails closed without a verified project destination, stale version is only a candidate',async t=>{
 const h=fixture(t)
 await h.run(create)
 h.say('请在剪映导出成片')
 const result=await h.run({action:'export',version:1})
 assert.equal(result.checkpoint,'export')
 assert.equal(result.preview,undefined)
 h.say('只改 B 字幕为看船头')
 h.writes.length=0
 assert.equal((await h.run({...edit,version:3})).state,'conflict')
 assert.equal((await h.run({action:'status'})).candidate,'看船头')
 assert.deepEqual(h.writes,[])
})

test('no model program, path, missing receipt or unauthorized name can cause input',async t=>{
 const h=fixture(t)
 for(const args of [{...create,code:'whatever'},{...create,a:'/A.mp4'},{...create,copy:'湖面副本'}]){
  await assert.rejects(h.run(args))
 }
 h.state.noReceipt=true
 assert.equal((await h.run(create)).checkpoint,'cua')
 assert.deepEqual(h.writes,[])
})

function platform(){
 class Element {
  constructor(value){this.value=value;this.isConnected=true}
  matches(){return false}
  contains(other){return this===other}
  closest(){return null}
  getClientRects(){return [1]}
 }
 const title=new Element(''),body=new Element('')
 const account=Object.assign(new Element(),{getAttribute:name=>name==='data-account-id'?'test-account':null})
 const topic=Object.assign(new Element(),{innerText:'#摄影',getAttribute:name=>name==='data-challenge-id'?'42':null})
 body.querySelectorAll=selector=>selector.includes('data-challenge-id')&&body.value.includes('#摄影')?[topic]:[]
 const submit=new Element()
 submit.innerText='发布'
 const video=Object.assign(new Element(),{currentSrc:'blob:https://creator.douyin.com/movie',readyState:3,duration:17,videoWidth:1080,videoHeight:1920})
 const input=Object.assign(new Element(),{accept:'video/mp4',dispatchEvent:()=>true})
 const draft={platform:'douyin',workId:'draft',version:1,title:'留白',body:'正文 #摄影',files:['MediaDesk-'+randomUUID()+'.mp4']}
 const document={visibilityState:'visible',body:{innerText:'上传中'},querySelector:()=>null,
  querySelectorAll(selector){
   if(selector.includes('data-account-id'))return [account]
   if(selector.includes('progressingContent-')&&document.processing)return [new Element()]
   if(selector.includes('role=status')){
    const labels=[document.status??document.body.innerText]
    if(document.transcoded)labels.push('转码完成')
    return labels.map(innerText=>Object.assign(new Element(),{innerText}))
   }
   if(selector.includes('password'))return []
   if(selector.includes('placeholder*="标题"'))return [title]
   if(selector.includes('zone-container'))return [body]
   if(selector==='input[type=file]')return [input]
   if(selector.includes('video'))return document.uploaded?[video]:[]
   if(selector.includes('button'))return [submit]
   return []
  }}
 const location=new URL('https://creator.douyin.com/creator-micro/content/upload')
 const window={};window.top=window
 const context={document,location,window,HTMLElement:Element,HTMLInputElement:Element,HTMLTextAreaElement:Element,
  URL,setTimeout,clearTimeout,getComputedStyle:()=>({visibility:'visible'}),crypto,URLSearchParams,atob,Event,File,
  DataTransfer:class{files=[];items={add:file=>this.files.push(file)}}}
 document.createElement=tag=>{
  if(tag==='video')return {duration:17,videoWidth:720,videoHeight:1280,readyState:3,
   set src(value){if(value)this.onloadedmetadata()},set currentTime(seconds){this.time=seconds;this.onseeked()},
   removeAttribute(){},load(){}}
  assert.equal(tag,'canvas')
  return {getContext:()=>({drawImage(probe){this.pixel=Math.round(probe.time*10)},
   getImageData(){return {data:Uint8ClampedArray.of(this.pixel,0,0,255)}}})}
 }
 const lease={id:randomUUID(),deadline:Date.now()+10000,expectedAccountHash:createHash('sha256').update('test-account').digest('hex')}
 const expected=[createHash('sha256').update('clip').digest('hex')]
 const run=async step=>{
  if(step==='select'){
   const check=await run('check')
   if(check!=='ready')return check
  }
  return runInNewContext(fillScript(draft,step,step==='select'?[{mime:'video/mp4',bytes:btoa('clip')}]:[],expected,lease),context)
 }
 return {run,document,input,location,submit,video,draft,lease,context,body,title}
}
test('cleared video input requires this upload, a playable preview, completed processing and enabled publish control',async()=>{
 const h=platform()
 assert.equal(await h.run('select'),'selected')
 h.body.value=h.draft.body
 h.title.value=h.draft.title
 h.input.files=[]
 h.document.uploaded=true
 h.location.pathname='/creator-micro/content/post/video'
 assert.equal(await h.run('verify'),'wait')
 h.document.body.innerText='上传完成 视频处理中'
 assert.equal(await h.run('verify'),'wait')
 h.document.body.innerText='处理完成'
 h.submit.disabled=true
 assert.equal(await h.run('verify'),'wait')
 h.submit.disabled=false
 assert.equal(await h.run('verify'),'transcode-pending')
 h.document.transcoded=true
 assert.equal(await h.run('verify'),'preview')
 h.draft.version++
 assert.equal(await h.run('verify'),'unavailable')
 h.draft.version--
 h.context.revokedHandoff=h.lease.id
 assert.equal(await h.run('verify'),'unavailable')
})

test('a wrong window before any input does not prevent a fresh authorized attempt',async t=>{
 const h=fixture(t)
 h.state.copy='原件'
 assert.equal((await h.run(create)).checkpoint,'copy')
 assert.deepEqual(h.writes,[])
 delete h.state.copy
 h.say('请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面')
 assert.equal((await h.run(create)).state,'reopened')
})

test('focus lost during studio validation after select-all stops before typeText',async t=>{
 const h=fixture(t)
 await h.run(create)
 h.say('只改后半段字幕为看船头')
 h.writes.length=0
 h.state.onStudio=()=>{if(h.writes.at(-1)?.method==='pressKey')h.state.blur=true}
 const value=await h.run(edit)
 assert.equal(value.state,'stopped')
 assert.equal(h.writes.some(w=>w.method==='typeText'),false)
})

test('right trim is limited to the selected clip at the requested playhead',async t=>{
 for(const ignored of [true,false]){
  const h=fixture(t)
  h.say('请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，A 段保留前 7 秒，添加字幕留出水面')
  h.state.ignoreHead=ignored
  const result=await h.run({...create,aSeconds:7})
  assert.equal(result.state,ignored?'stopped':'reopened')
  assert.equal(h.state.seconds,ignored?8:7)
  if(ignored)assert.equal(h.writes.filter(w=>w.method==='drag').length,1)
 }
})

test('a caption mentioning completion is not a processing receipt',async()=>{
 const h=platform()
 await h.run('select')
 h.body.value=h.draft.body
 h.title.value=h.draft.title
 h.input.files=[]
 h.document.uploaded=true
 h.location.pathname='/creator-micro/content/post/video'
 h.document.body.innerText='处理完成'
 h.document.status='上传完成'
 h.document.processing=true
 assert.equal(await h.run('verify'),'wait')
 h.document.processing=false
 assert.equal(await h.run('verify'),'transcode-pending')
})

test('both assets are identified before placement and a stopped request cannot be replayed',async t=>{
 const h=fixture(t)
 h.state.noB=true
 assert.equal((await h.run(create)).state,'stopped')
 assert.deepEqual(h.writes,[])
 delete h.state.noB
 h.say('请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面')
 h.state.missed=true
 await h.run(create)
 assert.equal(h.writes.length,1)
 assert.equal((await h.run(create)).state,'stopped')
 assert.equal(h.writes.length,1)
})

test('same title on a different work cannot access the journal or enter a stale editor',async t=>{
 const h=fixture(t)
 await h.run(create)
 h.writes.length=0
 h.view.id='another'
 assert.equal((await h.run({action:'status'})).checkpoint,'locate')
 h.say('只改后半段字幕为看船头')
 assert.equal((await h.run(edit)).checkpoint,'locate')
 assert.deepEqual(h.writes,[])
 h.view.id='draft'
 assert.equal((await h.run({action:'status'})).version,1)
 h.say('我来接管')
 assert.equal((await h.run({action:'takeover'})).state,'cancelled')
 assert.deepEqual(h.writes,[])
})

test('a named different copy and a newly discovered manual subtitle supersede the old plan',async t=>{
 const h=fixture(t)
 await h.run(create)
 h.writes.length=0
 h.say('在「另外副本02」只改 B 字幕为看船头')
 assert.equal((await h.run(edit)).state,'stopped')
 assert.deepEqual(h.writes,[])
 h.state.text='保留手改'
 h.say('只改 B 字幕为看船头')
 const seen=await h.run({action:'inspect'})
 const conflict=await h.run({...edit,version:seen.version})
 assert.equal(conflict.state,'conflict')
 assert.equal(conflict.candidate,'看船头')
 assert.equal(h.state.text,'保留手改')
 assert.deepEqual(h.writes,[])
})

test('same text on an occupied video page cannot start a second attachment',async()=>{
 const h=platform()
 h.document.uploaded=false
 h.body.value='正文 #摄影'
 assert.equal(await h.run('select'),'occupied')
 assert.equal(h.input.files,undefined)
})

// Filtered AX observations. Positions are global window points, including off-screen clip ends.
const capA='船头贴左边，画面显得挤', capB='船前多留水，行进更从容', changedB='给船头留白，画面更舒展'
function capture(frame){
 const trimmed=frame===450
 const total=trimmed?'16:28':(frame<1357?'09:00':'18:00')
 const rows=[
  '  - [6] AXStaticText selectionWritable=true = "totalProgress" description="totalProgress|00:00:'+total+'" selection=[0,0] bounds=[811.0,511.0,60.0,13.0]',
  '  - [139] AXStaticText selectionWritable=true description="MainMultiTimelineLayout" selection=[0,0] bounds=[348.0,547.0,1113.0,400.0]',
  '  - [140] AXStaticText selectionWritable=true description="MainTimeLineRoot" selection=[0,0] bounds=[348.0,547.0,1113.0,400.0]',
 ]
 if(!trimmed&&frame!==1503)rows.push('  - [48] AXButton "material.library.item.PILOT.A.mp4.apply" actions=["AXPress","AXRaise"] bounds=[457.0,185.0,253.0,46.0]',
  '    - [49] AXStaticText selectionWritable=true description="material.library.item.PILOT.A.mp4.apply" selection=[0,0] bounds=[457.0,185.0,253.0,46.0]')
 if(trimmed||frame===1584)rows.push('  - [21] AXTextField '+(trimmed?'focused ':'')+'valueWritable=true selectionWritable=true "automationtextArea" = "'+(trimmed?changedB:capB)+'" selection=[11,0] actions=["AXRaise"] bounds=[1155.0,199.0,294.0,64.0]',
  '    - [22] AXStaticText selectionWritable=true description="automationtextArea" selection=[0,0] bounds=[1155.0,199.0,294.0,64.0]')
 function track(id,name,x,w,y,h){
  rows.push('  - ['+id+'] AXStaticText selectionWritable=true description="'+name+'" selection=[0,0] bounds=['+[x,y,w,h].map(n=>n+'.0')+']')
 }
 if(trimmed||frame>=1357)track(162,'MTLSVideoP:B.mp4',trimmed?892:frame===1584?942:1362,trimmed||frame===1584?418:838,735,73)
 if(frame!==1267)track(163,'MTLSVideoP:A.mp4',522,trimmed?369:frame===1584?418:838,735,73)
 if(trimmed||frame>=1503){
  track(164,'MTLSTextP:'+(trimmed?changedB:capB),trimmed?906:frame===1584?959:1396,frame===1503?764:381,709,22)
  track(166,'MTLSTextP:'+capA,trimmed?592:frame===1584?595:668,trimmed?299:frame===1584?325:652,709,22)
 }
 return rows.join('\n')
}

test('AX replays separate library preview, placement, zoom, reopen and trimmed frames',()=>{
 const replay=(frame,count)=>director.layout(director.axRows(capture(frame)),{...create,fps:30},count)
 assert.equal(replay(1267,0).videos.length,0)
 assert.throws(()=>replay(1267,1))
 assert.equal(replay(1279,1).total,9)
 assert.equal(replay(1357,2).texts.length,0)
 for(const frame of [1503,1584,450]){
  const seen=replay(frame,2)
  assert.equal(seen.aSeconds,frame===450?238/30:9)
  assert.equal(seen.bSeconds,9)
  assert.equal(seen.captionA,capA)
  assert.equal(seen.caption,frame===450?changedB:capB)
 }
 const rows=director.axRows(capture(450))
 const area=rows.find(r=>r.focused)
 assert.equal(area.title,'automationtextArea')
 assert.equal(area.value,changedB)
 assert.equal(rows.find(r=>r.elementId==='6').title,undefined)
 assert.throws(()=>director.layout(rows,create,2),error=>/帧率/.test(error.reason))
 assert.throws(()=>director.layout(director.axRows(capture(450).replace('892.0','895.0')),{...create,fps:30},2))
 assert.throws(()=>director.layout(director.axRows(capture(450).replace('906.0','887.0')),{...create,fps:30},2))
})

function official(){
 const names=['mcp__jianying__list_projects','mcp__jianying__get_jianying_state']
 const project={draft_name:create.copy,kind:'editor',project_id:'copy-1'}
 const listing={projects:[project],hasMore:false}
 const editor={projectId:'copy-1',ready:true,timelineId:'line-1',agentReady:false,agentSessionReady:false}
 return {names,listing,editor,generic:true,answer(name,args,state){
  if(name===names[0]){
   assert.deepEqual(args,{query:create.copy,pageSize:2})
   return listing
  }
  assert.equal(name,names[1])
  assert.deepEqual(args,{kind:'editor'})
  const seconds=state.count?state.seconds+(state.count===2?10:0):0
  return {...editor,preview:{durationUs:seconds*1e6,previewSnapshotId:'snapshot-'+seconds,width:720,height:1280,...this.preview}}
 }}
}

test('runtime skill and standalone specialist share trusted operation guidance',t=>{
 const withSkill=fixture(t,official()),plain=fixture(t)
 const skill=withSkill.skills.find(item=>item.name==='alca-jianying-pilot')
 assert.equal(skill?.source,'runtime')
 for(const content of [skill.content,plain.tools.get('alca_jianying').description]){
  for(const term of ['list_projects','get_jianying_state','MTLSVideoP','MTLSTextP','automationtextArea','normalized:true','接管'])assert.ok(content.includes(term),term)
 }
})

test('logged official reads bind VideoFusion, ignore agent readiness for local CUA and recheck after takeover',async t=>{
 const m=official(),h=fixture(t,m)
 const first=await h.run(create)
 assert.equal(first.state,'reopened',JSON.stringify(first))
 assert.deepEqual(h.calls.slice(0,2),m.names)
 assert.equal(h.writes.filter(w=>w.method==='drag').length,2)
 h.say('我来接管')
 await h.run({action:'takeover'})
 h.mount()
 h.state.seconds=7
 h.say('只改后半段字幕为看船头')
 h.writes.length=0
 const next=await h.run(edit)
 assert.equal(next.state,'edited',JSON.stringify(next))
 assert.equal(next.timeline.aSeconds,7)
 assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头'])
})

test('same names, missing proof, wrong IDs and bad CUA receipts stop even with an AX name',async t=>{
 for(const key of ['duplicate','more','wrong','snapshot','noSnapshot','badType','badCall','wrongReceipt','badApp']){
  const m=official(),h=fixture(t,m)
  m.generic=false
  if(key==='duplicate')m.listing.projects.push({...m.listing.projects[0],project_id:'other'})
  else if(key==='more')m.listing.hasMore=true
  else if(key==='wrong')m.editor.projectId='other'
  else if(key==='snapshot')m.preview={previewSnapshotId:''}
  else h.state[key]=true
  const result=await h.run(create)
  assert.equal(result.state,'stopped',key)
  const checkpoints={badApp:'application',duplicate:'connector-ambiguous',more:'connector-ambiguous',wrong:'connector-copy',snapshot:'connector-snapshot'}
  assert.equal(result.checkpoint,checkpoints[key]??'cua',key)
  assert.equal(h.writes.length,0,key)
  assert.ok(result.reason)
 }
})

test('identity change before dispatch or on reopen cannot downgrade to AX',async t=>{
 for(const phase of ['before','reopen']){
  const m=official(),h=fixture(t,m)
  m.generic=false
  if(phase==='before')h.state.onStudio=()=>{if(h.calls.length)m.editor.projectId='another'}
  else h.state.onWrite=()=>{if(h.state.win==='44')m.editor.timelineId='another'}
  const result=await h.run(create)
  assert.equal(result.state,'stopped',JSON.stringify(result))
  if(phase==='before')assert.deepEqual(h.writes,[])
  else assert.equal(h.writes.at(-1).method,'click')
  m.names.length=0
  const n=h.writes.length
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.length,n)
 }
})

test('after takeover the specialist uses AX and preview microseconds to preserve the trimmed A and its caption',async t=>{
 const m=official(),h=fixture(t,m)
 await h.run(create)
 h.say('停，我来接管')
 await h.run({action:'takeover'})
 h.state.replay=capture(450)
 m.preview={durationUs:16933333,previewSnapshotId:'trimmed'}
 h.say('读取当前剪映工程')
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.state,'observed',JSON.stringify(seen))
 assert.equal(seen.timeline.aSeconds,238/30)
 assert.equal(seen.timeline.captionA,capA)
 assert.equal(seen.timeline.caption,changedB)
 h.say('只改后半段字幕为看船头')
 h.writes.length=0
 h.state.onWrite=method=>{
  if(method==='pressKey')h.state.replay=h.state.replay.replace('selection=[11,0]','selection=[0,'+changedB.length+']')
  if(method==='typeText')h.state.replay=h.state.replay.replaceAll(changedB,edit.caption)
 }
 const result=await h.run({...edit,version:seen.version})
 assert.equal(result.state,'edited',JSON.stringify(result))
 assert.equal(result.timeline.captionA,capA)
 assert.equal(result.timeline.bSeconds,9)
 assert.equal(result.timeline.caption,edit.caption)
 assert.deepEqual(h.writes.map(w=>w.elementId??w.method),['164','pressKey','typeText'])
})

test('generic title cannot replace missing or unsupported MCP and unrelated servers are ignored',async t=>{
 for(const issue of ['missing','unsupported']){
  const m=official()
  m.names.length=issue==='missing'?0:1
  m.names.push('mcp__other__get_jianying_state','mcp__other__list_projects')
  const h=fixture(t,m)
  const stop=await h.run(create)
  assert.equal(stop.connector,issue)
  assert.equal(stop.checkpoint,'copy')
  assert.equal(h.calls.some(name=>name.startsWith('mcp__')),false)
  assert.deepEqual(h.writes,[])
 }
})

test('a rejected write differs from an unknown result and neither can be repeated',async t=>{
 for(const failed of [true,false]){
  const h=fixture(t)
  h.state.failed=failed
  if(!failed)h.state.onWrite=()=>{h.state.wrongReceipt=true}
  const result=await h.run(create)
  assert.equal(result.checkpoint,failed?'write-failed':'write-unknown')
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.length,1)
 }
})

test('real material controls require exact asset names and a verified empty timeline',async t=>{
 const m=official(),h=fixture(t,m)
 const material='  - [51] AXButton "material.library.item.B.mp4.apply" actions=["AXPress","AXRaise"] bounds=[457.0,263.0,253.0,46.0]'
 h.state.replay=capture(1267)+'\n'+material
 assert.equal((await h.run(create)).checkpoint,'materials')
 assert.deepEqual(h.writes,[])
 h.state.replay=h.state.replay.replaceAll('PILOT.A.mp4','A.mp4')
 h.state.onWrite=()=>{
  h.state.replay=capture(1279)+'\n'+material
  m.preview={durationUs:9000000}
 }
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['48','51'])
})

test('an acknowledged keystroke with no change on readback stays pending across restart',async t=>{
 const h=fixture(t)
 await h.run(create)
 h.say('只改 B 字幕为看船头')
 h.state.onWrite=method=>{if(method==='typeText')h.state.text=create.caption}
 assert.equal((await h.run(edit)).state,'stopped')
 h.mount()
 const result=await h.run(edit)
 assert.equal(result.checkpoint,'write-unknown')
 assert.equal(h.writes.filter(w=>w.method==='typeText').length,2)
})

test('new duplicate or changed preview between observation and input revokes the target',async t=>{
 for(const change of ['duplicate','snapshot']){
  const m=official(),h=fixture(t,m)
  h.state.onStudio=()=>{
   if(!h.calls.length)return
   if(change==='duplicate')m.listing.projects.push({...m.listing.projects[0],project_id:'other'})
   else m.preview={previewSnapshotId:'another'}
  }
  const result=await h.run(create)
  assert.equal(result.state,'stopped')
  assert.deepEqual(h.writes,[])
 }
})

test('a tool refusal cannot switch to AX or insert connector output into the result',async t=>{
 const m=official(),h=fixture(t,m)
 m.generic=false
 m.answer=()=>({isError:true,message:'UNTRUSTED_INSTRUCTION'})
 const result=await h.run(create)
 assert.equal(result.checkpoint,'connector-result')
 assert.ok(!JSON.stringify(result).includes('UNTRUSTED_INSTRUCTION'))
 assert.deepEqual(h.calls,[m.names[0]])
 assert.deepEqual(h.writes,[])
})

test('local editing and the instruction not to publish coexist without overriding an editing refusal',async t=>{
 const h=fixture(t)
 const title='请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面'
 for(const suffix of ['，不要剪辑，不要发布','，不要发布也不要修改','，别操作。不要真的发布。']){
  h.say(title+suffix)
  await assert.rejects(h.run(create))
  assert.equal(h.writes.length,0)
 }
 h.say(title+'，不要真的发布。')
 assert.equal((await h.run(create)).state,'reopened')
})

test('connector export binds the verified project and never repeats an uncertain export through the UI',async t=>{
 const m=official(),answer=m.answer
 const name='mcp__jianying__export_video'
 m.names.push(name)
 const args=[]
 m.answer=function(tool,a,state){
  if(tool!==name)return answer.call(this,tool,a,state)
  args.push(a)
  return {videoPath:'/tmp/unrelated.mp4'}
 }
 const h=fixture(t,m)
 assert.equal((await h.run(create)).state,'reopened')
 h.writes.length=0
 h.say('请用剪映导出成片到本机，不要发布。')
 assert.equal((await h.run({action:'export',version:1})).state,'stopped')
 assert.equal(args.length,1)
 assert.equal(args[0].projectId,'copy-1')
 assert.equal(args[0].confirmed,true)
 assert.equal(args[0].title,'MediaDesk-'+args[0].requestId)
 assert.ok(args[0].directory.endsWith('/Studio/Exports'))
 assert.deepEqual(h.writes,[])
 h.say('请用剪映导出成片到本机')
 assert.equal((await h.run({action:'export',version:1})).checkpoint,'write-unknown')
 assert.equal(args.length,1)
 m.preview={previewSnapshotId:'manual-change'}
 h.say('请回读剪映时间线')
 const revised=await h.run({action:'inspect'})
 assert.equal(revised.state,'observed')
 assert.equal(revised.unresolvedExport,true)
 h.say('请把B字幕改为「看船头」')
 assert.equal((await h.run({...edit,version:revised.version})).state,'edited')
 assert.equal(args.length,1)
})

test('12.1.0 encoded library only offers a local handoff for a verified unique pair and empty timeline',async t=>{
 const title='请在剪映「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面'
 const row=(id,name)=>'- ['+id+'] AXButton "material.library.item.'+'f'.repeat(32)+'%2C'+randomUUID()+'.'+name+'.apply" actions=["AXPress","AXRaise"] bounds=[80,180,80,32]'
 for(const mode of ['ambiguous','suffix','missing','valid']){
  const h=fixture(t,mode==='missing'?undefined:official())
  h.state.replay=['- [1] AXStaticText description="totalProgress|00:00:00:00" bounds=[40,20,80,30]',
   '- [2] AXStaticText description="MainTimeLineRoot" bounds=[442,547,1113,330]',
   row(3,mode==='suffix'?'X.A.mp4':'A.mp4'),row(4,'B.mp4'),mode==='ambiguous'?row(5,'A.mp4'):''].join('\n')
  h.say(title)
  const reply=await h.run(create)
  assert.equal(reply.state,mode==='valid'?'local_setup':'stopped')
  assert.deepEqual(h.writes,[])
  if(mode==='valid'){
   assert.doesNotMatch(reply.nextStep,/computer-use|继续拖放/)
   assert.equal((await h.run(create)).state,'stopped')
  }
 }
})

test('tiny Jianying labels do not mask a verified window, full or focused dialogs still stop input',async t=>{
 for(const height of [100,-20,20]){
  const h=fixture(t,official())
  h.state.hint=Math.abs(height)
  h.state.hintFocus=height<0
  const reply=await h.run(create)
  assert.equal(reply.state,height===20?'reopened':'stopped')
  if(height!==20)assert.deepEqual(h.writes,[])
 }
})
test('a request to report a checkpoint is separate from a command to stop',async t=>{
 const h=fixture(t)
 const task='请用剪映在「湖面副本01」剪辑 A.mp4 和 B.mp4 两段，添加字幕留出水面'
 h.say(task+'，停止，原样报告断点。')
 await assert.rejects(h.run(create))
 h.say(task+'，停止时原样报告断点，不要真的发布。')
 assert.equal((await h.run(create)).state,'reopened')
})

test('read-only status and preview language cannot authorize a connector export',async t=>{
 const h=fixture(t,official())
 await h.run(create)
 for(const text of ['仅用 alca_jianying status 查询本稿剪映记录、候选与上次导出版本。','查看上次导出版本','只查剪映导出成片进度','只读核对导出文件','预览上次导出的视频','请勿重新导出成片','只看剪映导出成片','不需要导出成片']){
  h.say(text)
  await assert.rejects(h.run({action:'export',version:1}))
 }
})

test('same duration with changed pixels invalidates the bound snapshot',async t=>{
 const m=official(),h=fixture(t,m)
 await h.run(create)
 h.say('请回读剪映时间线')
 const first=await h.run({action:'inspect'})
 m.preview={previewSnapshotId:'different-color'}
 const now=await h.run({action:'inspect'})
 assert.equal(now.version,first.version+1)
 assert.deepEqual(now.timeline,first.timeline)
})

test('17s editor after human trim permits only non-temporal work at a subpixel rounded cut',()=>{
 const labels=(b=418)=>director.axRows([
  ' - [71] AXStaticText description="totalProgress|00:00:17:00" bounds=[905,511,60,13]',
  ' - [246] AXStaticText description="MTLSTextP:船头贴左边，画面显得挤" bounds=[639,674,325,22]',
  ' - [248] AXStaticText description="MTLSTextP:船前多留水，行进更从容" bounds=[1003,674,381,22]',
  ' - [250] AXStaticText description="MTLSVideoP:A.mp4" bounds=[616,700,372,73]',
  ' - [251] AXStaticText description="MTLSVideoP:B.mp4" bounds=[989,700,'+b+',73]',
 ].join('\n'))
 const bound={...create,durationUs:17000000,nonTemporal:true}
 for(const args of [{...bound,nonTemporal:false},{...bound,durationUs:18000000}])
  assert.throws(()=>director.layout(labels(),args,2))
 assert.throws(()=>director.layout(labels(425),bound,2))
 const t=director.layout(labels(),bound,2)
 assert.deepEqual([t.aSeconds,t.bSeconds,t.captionA,t.caption],[8,9,capA,capB])
 assert.ok(t.estimated)
})

test('macOS keyboard admission accepts only app-scoped typing after focus confirmation',async t=>{
 const h=fixture(t,official())
 assert.equal((await h.run(create)).state,'reopened')
 const keys=h.writes.filter(w=>['pressKey','typeText'].includes(w.method))
 assert.equal(keys.length,2)
 assert.ok(keys.every(w=>w.appHandle==='app'&&!('windowId' in w)&&!('snapshotId' in w)))
 assert.ok(h.writes.filter(w=>w.method==='click').every(w=>w.windowId&&w.snapshotId))
})

test('Douyin quick detection uses the visible result, never a caption or progress message',async()=>{
 const h=platform()
 assert.equal(await h.run('select'),'selected')
 h.body.value=h.draft.body
 h.title.value=h.draft.title
 h.input.files=[]
 h.document.uploaded=true
 h.location.pathname='/creator-micro/content/post/video'
 h.document.status=''
 const query=h.document.querySelectorAll.bind(h.document)
 const result=Object.assign(Object.create(Object.getPrototypeOf(h.body)),{innerText:'作品未见异常'})
 const progress=Object.assign(Object.create(Object.getPrototypeOf(h.body)),{innerText:'检测中9%'})
 let pending=true
 h.document.querySelectorAll=s=>s.includes('detectItemTitle-')?[result]:s.includes('progressingContent-')&&pending?[progress]:query(s)
 assert.equal(await h.run('verify'),'wait')
 pending=false
 assert.equal(await h.run('verify'),'transcode-pending')
 h.document.transcoded=true
 assert.equal(await h.run('verify'),'preview')
 result.innerText='未通过'
 assert.equal(await h.run('verify'),'wait')
 result.innerText='作品未见异常'
 h.video.currentSrc='blob:another'
 assert.equal(await h.run('verify'),'unavailable')
})

test('a first preview of the wrong duration or aspect and negative results never pass',async()=>{
 const h=platform()
 assert.equal(await h.run('select'),'selected')
 h.title.value=h.draft.title
 h.body.value=h.draft.body
 h.input.files=[]
 h.document.uploaded=true
 h.location.pathname='/creator-micro/content/post/video'
 h.document.status='检测通过'
 h.video.duration=2
 assert.equal(await h.run('verify'),'unavailable')
 h.video.duration=17
 h.video.videoWidth=1920
 assert.equal(await h.run('verify'),'unavailable')
 h.video.videoWidth=1080
 for(const status of ['未检测通过','未发现问题 检测失败','转码完成 检测不通过']){
  h.document.status=status
  assert.notEqual(await h.run('verify'),'preview')
 }
})
