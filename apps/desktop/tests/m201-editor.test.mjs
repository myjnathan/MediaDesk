/** Offline replay of the editor and export tool receipts. */
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,realpathSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {registerDirector} from '../scripts/director/director.mjs'

const create={action:'create',copy:'湖面副本01',a:'A.mp4',b:'B.mp4',caption:'为小船留白'}
const list='mcp__jianying__list_projects',observe='mcp__jianying__get_jianying_state',render='mcp__jianying__export_video'
const exportArgs={action:'export',version:1}
function editor(t){
 const dir=realpathSync(mkdtempSync(join(tmpdir(),'alca-editor-')))
 const home=join(dir,'harness')
 mkdirSync(home)
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const events=[],session={id:'session',snapshotEvents:()=>events}
 const view={id:'draft',draftKey:randomUUID(),status:'ready'}
 const h={view,session,events,writes:[],calls:[],exports:[],offers:[],count:0,a:9,b:9,projectId:'project',caption:create.caption}
 const names=['A.mp4','B.mp4','Lake.srt']
 const tiles=names.map(name=>'material.library.item.'+'f'.repeat(32)+'%2C'+randomUUID()+'.'+name+'.apply')
 h.say=content=>events.push({seq:events.length+1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content}})
 h.say('请用剪映在「湖面副本01」剪辑「A.mp4」、「B.mp4」，添加字幕「Lake.srt」')
 const duration=()=>h.count===0?0:h.a+(h.count>=2?h.b:0)
 function tree(){
  if(h.home)return '- [50] AXButton "湖面副本01" bounds=[10,20,80,30]'
  const rows=[
   '- [1] AXStaticText description="totalProgress|00:00:'+String(duration()).padStart(2,'0')+':00"',
   '- [2] AXStaticText description="MainTimeLineRoot" bounds=[0,400,1000,300]',
   '- [3] AXButton "关闭" id="closeProject" bounds=[10,10,30,30]',
   ...tiles.map((title,i)=>'- ['+(10+i)+'] AXButton "'+title+'" actions=["AXPress","AXRaise"] bounds=[80,'+(100+i*60)+',120,40]'),
  ]
  const track=(id,label,x,y,w)=>rows.push('- ['+id+'] AXStaticText'+(h.selected===id?' selected':'')+
   ' description="'+label+'" bounds=['+[x,y,w,25]+']')
  const cut=100+h.a*40
  if(h.count>=1)track(21,'MTLSVideoP:A.mp4',100,600,h.a*40)
  if(h.count>=2)track(22,'MTLSVideoP:B.mp4',cut,600,h.b*40)
  if(h.count===3){
   track(23,'MTLSTextP:画面太挤',120,550,240)
   track(24,'MTLSTextP:'+h.caption,cut+20,550,240)
   if([23,24].includes(h.selected)){
    const value=h.selected===23?'画面太挤':h.caption
    rows.push('- [30] AXTextField focused valueWritable=true "automationtextArea" = "'+value+'" selection=[0,'+(h.range?value.length:0)+']')
   }
  }
  return rows.join('\n')
 }
 let snapshot=0,tool
 function cua({method,params}){
  const windows=h.windows??[{windowId:'win',title:'剪映专业版',isOnScreen:true,onCurrentSpace:true,bounds:{x:0,y:0,width:h.width??1000,height:800}}]
  if(method==='getCapabilities')return h.capabilities??{platform:'macos',sessionLocked:false,permissions:{accessibility:true,screenRecording:true}}
  if(method==='findApps')return [{displayName:'剪映专业版',identity:'/Applications/VideoFusion-macOS.app',isRunning:true}]
  if(method==='getApp')return {appHandle:'app',running:true,name:'剪映专业版'}
  if(method==='listWindows')return windows
  if(method==='getState')return {windows,...h.windowState,appHandle:'app',windowId:h.primary??'win',focusedWindowId:h.blur?'other':h.focus??h.primary??'win',
   tree:h.transform?.(tree())??tree(),truncated:false,snapshotId:String(++snapshot)}
  h.writes.push({method,...params})
  const id=Number(params.elementId)
  if(method==='performAction'&&params.action==='AXPress'&&id===3&&params.snapshotId===String(snapshot))h.home=true
  if(method==='performAction'&&params.action==='AXPress'&&params.snapshotId===String(snapshot)&&id===10+h.count)h.count++
  if(method==='click'){
   if(id===3)h.home=true
   if(id===50){h.home=false;h.reopened=true}
   h.selected=id
  }
  if(method==='pressKey')h.range=true
  if(method==='typeText'){h.caption=params.text;h.range=false}
  h.afterInput?.()
  return h.receipt??{dispatched:true}
 }
 h.mount=()=>registerDirector({on:(_,dispose)=>t.after(dispose),skills:{register:item=>{if(item.name==='alca-jianying-pilot')h.pilot=item.content}},tools:{
  register:item=>{if(item.name==='alca_jianying')tool=item},
  get:name=>!h.offline&&[list,observe,render].includes(name)?{name}:undefined,
  async execute({calls:[call]}){
   h.calls.push(call.name)
   const args=JSON.parse(call.arguments)
   let value
   if(call.name==='cua_run_code'){
    const logs=[]
    await runInNewContext('(async()=>{'+args.code+'})()',{
     inspect:s=>logs.push(s),tools:{cua:operation=>{
      const result=cua(operation)
      events.push({type:'tool/ptc-dispatch',seq:events.length+1,data:{rootCallId:call.id,name:'cua',arguments:operation,
       isError:false,content:[{type:'text',text:JSON.stringify(result)}]}})
      return result
     }},
    })
    value={logs}
   }else{
    let data
    if(call.name===list)data={projects:h.projects??[{draft_name:create.copy,kind:'editor',project_id:'project'}],hasMore:false}
    if(call.name===observe){
     h.onObserve?.()
     data={ready:true,projectId:h.projectId,timelineId:h.timelineId??'timeline',
      preview:{durationUs:h.durationUs??duration()*1e6,previewSnapshotId:h.snapshot??'video-'+h.count}}
    }
    if(call.name===render){
     h.exports.push(args)
     data=h.onExport(args)
    }
    value={structuredContent:data}
   }
   return {results:[{callId:call.id,result:{isError:false,value}}]}
  },
 }},{home,defineTool:v=>v,ToolArgsError:Error,textOf:String,mediaInput:rows=>rows.findLast(e=>e.type==='user/message'),
  requestStudio:async(sid,args)=>{
   if(args.action==='get')return JSON.stringify({ok:true,data:view})
   h.offers.push({sid,...args})
   if(h.rejectOffer)throw new Error("delivery timeout")
   return JSON.stringify({ok:true,data:{status:'offered'}})
  }})
 h.mount()
 h.run=async args=>JSON.parse(await tool.execute(args,{agent:{session},signal:AbortSignal.timeout(8000)}))
 return h
}

function separateTabs(t){
 const h=editor(t)
 h.tab='text'
 h.transform=tree=>{
  if(h.home)return tree
  const text=h.tab==='text'
  const rows=tree.split('\n').filter(line=>!line.includes('.apply"')||!text&&!line.includes('Lake.srt'))
  rows.push('- [40] AXStaticText description="root_素材" bounds=[50,50,60,30]',
   '- ['+(text?41:42)+'] AXStaticText description="root_文本" bounds=[120,50,60,30]')
  if(text)rows.push('- [43] AXStaticText = "LVCollectionExtendView:本地字幕" bounds=[20,100,60,40]',
   '- [44] AXStaticText description="EffectItemView:Lake.srt" bounds=[100,100,120,80]',
   '- [45] AXStaticText description="Lake.srt_resInfo_"',
   '- [46] AXStaticText description="Lake.srt_resInfo_"',
   '- [47] AXStaticText = "OnlineEffectItemViewTitle:Lake.srt" bounds=[100,160,120,20]')
  if(h.track)rows.push('- [48] AXGroup id="subtitleTrack" bounds='+h.track)
  return h.mutate?.(rows.join('\n'))??rows.join('\n')
 }
 h.afterInput=()=>{
  const w=h.writes.at(-1)
  if(w.method==='click'&&w.elementId==='40')h.tab='media'
  if(w.method==='click'&&w.elementId==='42')h.tab='text'
  if(w.method==='drag'&&h.track&&h.count===2&&!h.uncertain)h.count++
  h.interrupt?.(w)
 }
 return h
}

test('separate tabs preserve both clips when only MainTimeLineRoot is visible',async t=>{
 const h=separateTabs(t)
 const stopped=await h.run(create)
 assert.equal(stopped.state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['40','10','11','42'])
 assert.deepEqual(stopped.placement,{aSeconds:9,bSeconds:9})
 assert.match(stopped.reason,/字幕轨/u)
 assert.match(stopped.nextStep,/保留.*A、B/u)
})

test('separate tabs use the local SRT and A start only on an explicit subtitle track',async t=>{
 const h=separateTabs(t)
 h.tab='media'
 h.track='[80,540,800,40]'
 const result=await h.run(create)
 assert.equal(result.state,'reopened',JSON.stringify(result))
 assert.deepEqual(h.writes.slice(0,5).map(w=>w.elementId),['42','40','10','11','42'])
 const drags=h.writes.filter(w=>w.method==='drag')
 assert.equal(drags.length,1)
 const [drag]=drags
 assert.deepEqual(drag,{method:'drag',appHandle:'app',windowId:'win',snapshotId:drag.snapshotId,
  normalized:true,fromX:160,fromY:175,toX:100,toY:700})
 assert.deepEqual(result.timeline,{aSeconds:9,bSeconds:9,captionA:'画面太挤',caption:create.caption})
})

test('separate tabs reject ambiguous, hidden or mismatched evidence before input',async t=>{
 for(const mutate of [
  s=>s+'\n- [49] AXStaticText description="root_素材" bounds=[20,40,30,20]',
  s=>s.replace('[41]','[40]'),s=>s.replace('[50,50,60,30]','[-90,50,60,30]'),
  s=>s.replace('本地字幕','在线字幕'),s=>s.replace('Title:Lake.srt','Title:Lake.srt.bak'),
  s=>s+'\n- [49] AXStaticText description="EffectItemView:Lake.srt" bounds=[200,200,120,80]',
  s=>s.replace('[44] AXStaticText','[44] AXStaticText hidden'),
  s=>s+'\n- [49] AXStaticText description="EffectItemView:Other.srt" bounds=[100,100,120,80]',
 ]){
  const h=separateTabs(t)
  h.mutate=mutate
  assert.equal((await h.run(create)).state,'stopped')
  assert.deepEqual(h.writes,[],String(mutate))
 }
})

test('separate tabs recheck ownership and visibility between inputs',async t=>{
 for(const change of [
  h=>{h.blur=true},h=>{h.timelineId='other'},h=>{h.projectId='other'},h=>{h.snapshot='other'},
  h=>{h.say('我来接管')},h=>{h.view.draftKey=randomUUID()},
 ]){
  const h=separateTabs(t)
  h.interrupt=()=>change(h)
  assert.ok(['stopped','cancelled'].includes((await h.run(create)).state))
  assert.deepEqual(h.writes.map(w=>w.elementId),['40'])
 }
 const h=separateTabs(t)
 h.mutate=s=>h.count===1?s.replace('root_文本','unknown'):s
 assert.equal((await h.run(create)).state,'stopped')
 assert.equal(h.count,1)
})

test('separate tabs refuse unsafe lanes, replacement titles and missing captions',async t=>{
 for(const track of ['[80,600,800,40]','[80,300,800,40]','[101,540,800,40]','[80,544.1,800,0.2]']){
  const h=separateTabs(t)
  h.track=track
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.some(w=>w.method==='drag'),false)
 }
 for(const field of ['OnlineEffectItemViewTitle','MTLSTextP:画面太挤','MTLSVideoP:A.mp4']){
  const h=separateTabs(t)
  h.track='[80,540,800,40]'
  h.mutate=s=>h.count>=2?s.replace(field,'unknown'):s
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.filter(w=>w.method==='drag').length,Number(field.startsWith('MTLSTextP')))
  assert.ok(!h.home)
 }
})

test('separate tabs resume only missing subtitles and never repeat an uncertain drag',async t=>{
 const h=separateTabs(t)
 assert.equal((await h.run(create)).state,'stopped')
 h.mount()
 h.say('核对剪映时间线')
 assert.equal((await h.run({action:'inspect'})).state,'observed')
 assert.equal(h.writes.length,4)
 h.track='[80,540,800,40]'
 h.uncertain=true
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 h.mount()
 h.say('核对剪映时间线')
 assert.equal((await h.run({action:'inspect'})).state,'stopped')
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 assert.deepEqual(h.writes.filter(w=>w.method==='performAction').map(w=>w.elementId),['10','11'])
 assert.equal(h.writes.filter(w=>w.method==='drag').length,1)
})

test('12.1 presses only the named materials and verifies both editable subtitles after reopening',async t=>{
 const h=editor(t)
 const result=await h.run(create)
 assert.deepEqual(h.calls.slice(0,2),[list,observe])
 assert.deepEqual(h.writes.slice(0,3).map(w=>[w.method,w.action,w.elementId]),['10','11','12'].map(id=>['performAction','AXPress',id]))
 assert.ok(h.writes.every(w=>w.elementId&&w.snapshotId&&w.windowId==='win'&&!('x' in w)))
 assert.equal(result.state,'reopened',JSON.stringify(result))
 assert.ok(h.reopened)
 assert.deepEqual(result.timeline,{aSeconds:9,bSeconds:9,captionA:'画面太挤',caption:create.caption})
 h.say('我来接管')
 await h.run({action:'takeover'})
 h.mount()
 h.a=8
 h.writes.length=0
 h.say('只改 B 字幕为看船头')
 const next=await h.run({action:'caption',caption:'看船头',version:1})
 assert.deepEqual(next.timeline,{aSeconds:8,bSeconds:9,captionA:'画面太挤',caption:'看船头'})
 assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头'])
})

test('invalid or ambiguous sibling controls stop before the first press',async t=>{
 for(const transform of [
  s=>s.replace('.A.mp4.apply','.X.A.mp4.apply'),s=>s.replace('.B.mp4.apply','.Bxmp4.apply'),
  s=>s.replace('.Lake.srt.apply','.Lake.srt.bak.apply'),s=>s.replace('[11] AXButton','[11] AXButton disabled'),
  s=>s.replace('AXPress','AXPick'),s=>s.replace('[11]','[10]'),
  s=>s+'\n'+s.split('\n')[4].replace('[11]','[44]'),
 ]){
  const h=editor(t)
  h.transform=transform
  assert.equal((await h.run(create)).state,'stopped',String(transform))
  assert.deepEqual(h.writes,[])
 }
})

test('stale inputs, focus, project, timing or track evidence stop without repeating the press',async t=>{
 for(const interrupt of [
  h=>{h.blur=true},h=>{h.projectId='different'},h=>{h.durationUs=0},h=>{h.say('我来接管')},
  h=>{h.transform=s=>s.replace('MTLSVideoP:A.mp4','MTLSVideoP:X.mp4')},
  h=>{h.transform=s=>s.replace('.B.mp4.apply','.Other.mp4.apply')},
  h=>{h.transform=s=>s.replace('.Lake.srt.apply','.Other.srt.apply')},
 ]){
  const h=editor(t)
  h.afterInput=()=>interrupt(h)
  assert.ok(['stopped','cancelled'].includes((await h.run(create)).state))
  h.say('请用剪映在「湖面副本01」剪辑「A.mp4」、「B.mp4」，添加字幕「Lake.srt」')
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.length,1,String(interrupt))
 }
})

test('a missing or changed subtitle never counts as an editable project',async t=>{
 const h=editor(t)
 h.transform=s=>s.replace('MTLSTextP:画面太挤','unknown')
 assert.equal((await h.run(create)).state,'stopped')
 assert.equal(h.writes.length,3)
})

async function existingEdit(t){
 const h=editor(t)
 h.say('请用剪映在「湖面副本01」剪辑「A.mp4」、「B.mp4」，添加字幕')
 await h.run(create)
 h.count=3
 h.say('核对剪映时间线')
 assert.equal((await h.run({action:'inspect'})).version,1)
 h.writes.length=0
 h.say('导出成片')
 return h
}
function complete(args){
 execFileSync('/opt/homebrew/bin/ffmpeg',['-v','error','-f','lavfi','-i','color=s=32x32:r=2:d=18',
  '-c:v','libx264','-n',join(args.directory,args.title+'.mp4')])
}
const media={skip:!['ffmpeg','ffprobe'].every(bin=>existsSync('/opt/homebrew/bin/'+bin))}

test('running export is observed without a second submission and delivered once',media,async t=>{
 const h=await existingEdit(t)
 let observations=0
 h.onExport=args=>{
  h.onObserve=()=>{if(++observations===2)complete(args)}
  return {status:'running',heartbeat:{arguments:args}}
 }
 const result=await h.run(exportArgs)
 assert.equal(h.exports.length,1)
 assert.equal(result.delivery,'offered',JSON.stringify(result))
 assert.equal(result.preview.id,h.exports[0].requestId)
 assert.equal(h.offers[0].job,result.preview.id)
 assert.equal(h.offers[0].auto,true)
 assert.ok(observations>=3)
 h.mount()
 h.say('核对剪映时间线')
 await h.run({action:'inspect'})
 h.say('导出成片')
 await h.run(exportArgs)
 assert.equal(h.offers.length,1)
 assert.equal(h.exports.length,1)
 assert.deepEqual(h.writes,[])
})

test('uncertain export has bounded reads and restart can recover only the original file',media,async t=>{
 const h=await existingEdit(t)
 let reads=0
 h.onExport=()=>{
  h.onObserve=()=>reads++
  throw new Error('timeout')
 }
 const result=await h.run(exportArgs)
 assert.equal(result.state,'stopped')
 assert.ok(reads>0&&reads<=10,String(reads))
 assert.equal(result.pendingExport,h.exports[0].requestId)
 assert.equal(h.offers.length,0)
 complete(h.exports[0])
 h.mount()
 h.say('回读剪映工程')
 const recovered=await h.run({action:'inspect'})
 assert.equal(recovered.delivery,'offered',JSON.stringify(recovered))
 assert.equal(h.offers.length,1)
 assert.equal(h.exports.length,1)
})

test('changed revision or takeover during readback cannot deliver to a newer draft',async t=>{
 for(const interrupt of [h=>{h.view.draftKey=randomUUID()},h=>h.say('我来接管'),h=>{h.snapshot='manual'}]){
  const h=await existingEdit(t)
  let observed=false
  h.onExport=args=>{
   h.onObserve=()=>{observed=true;interrupt(h)}
   return {status:'running',heartbeat:{arguments:args}}
  }
  const result=await h.run(exportArgs)
  assert.ok(observed)
  assert.ok(['stopped','cancelled'].includes(result.state))
  assert.equal(h.exports.length,1)
  assert.deepEqual(h.offers,[])
  assert.deepEqual(h.writes,[])
 }
})

test('quoted names and an explicit subtitle file need no model-generated caption',async t=>{
 const h=editor(t)
 h.say('请用剪映在「湖面副本01」剪辑 `A.mp4`、`B.mp4` 和 `Lake.srt`')
 const {caption,...pair}=create
 await assert.rejects(h.run({...pair,srt:'Lake2.srt'}))
 assert.equal(h.writes.length,0)
 const result=await h.run({...pair,srt:'Lake.srt'})
 assert.equal(result.timeline?.caption,caption,JSON.stringify(result))
})

test('replaced button identity and invisible A stop before B, preserving verified progress only',async t=>{
 for(const hidden of [true,false]){
  const h=editor(t)
  h.afterInput=()=>{
   h.transform=s=>hidden?s.replace('[100,600,360,25]','[100,960,360,25]'):
    s.replace(/%2C[\da-f-]+\.B\.mp4/u,'%2C'+randomUUID()+'.B.mp4')
  }
  const stopped=await h.run(create)
  assert.equal(stopped.state,'stopped')
  assert.equal(h.writes.length,1)
  h.mount()
  const saved=await h.run({action:'status'})
  assert.equal(saved.placement?.aSeconds,hidden?undefined:9)
 }
})

test('lost delivery receipt cannot submit the same verified movie a second time',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  complete(args)
  return {status:'completed',videoPath:join(args.directory,args.title+'.mp4')}
 }
 h.rejectOffer=true
 assert.equal((await h.run(exportArgs)).state,'stopped')
 h.mount()
 assert.equal((await h.run(exportArgs)).state,'stopped')
 assert.equal(h.offers.length,1)
 assert.equal(h.exports.length,1)
})

test('a newer manual timeline releases the pending export without adopting its late file',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  complete(args)
  h.a=8
  h.snapshot='trimmed'
  return {status:'accepted',requestId:args.requestId,projectId:args.projectId}
 }
 assert.equal((await h.run(exportArgs)).state,'stopped')
 h.mount()
 h.say('回读剪映时间线')
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.unresolvedExport,true)
 assert.equal(seen.timeline.aSeconds,8)
 assert.equal(seen.preview,undefined)
 assert.deepEqual(h.offers,[])
 assert.equal(h.exports.length,1)
})

test('a different draft revision cannot adopt a late export or block a new caption',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  complete(args)
  h.view.draftKey=randomUUID()
  throw new Error('timeout')
 }
 assert.equal((await h.run(exportArgs)).state,'stopped')
 h.mount()
 h.say('回读剪映时间线')
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.unresolvedExport,true)
 assert.equal(seen.preview,undefined)
 h.say('只改 B 字幕为看船头')
 const next=await h.run({action:'caption',version:seen.version,caption:'看船头'})
 assert.equal(next.state,'edited')
 assert.deepEqual(h.offers,[])
 assert.equal(h.exports.length,1)
})

test('SRT sibling overlap after placing A cannot authorize B',async t=>{
 const h=editor(t)
 h.afterInput=()=>{h.transform=s=>s.replace('[80,220,120,40]','[80,160,120,40]')}
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.equal(h.writes.length,1)
})

test('distinct encoded video controls need no guessed drop target for an explicit B-only brief',async t=>{
 const h=editor(t)
 h.say('请用剪映在「湖面副本01」剪辑「A.mp4」、「B.mp4」，B 字幕为「为小船留白」')
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.deepEqual(h.writes.filter(w=>w.method==='performAction').map(w=>w.elementId),['10','11'])
 assert.deepEqual(result.placement,{aSeconds:9,bSeconds:9})
 assert.ok(!h.writes.some(w=>w.method==='drag'||w.x!==undefined))
})

test('a changed sibling after the SRT press prevents closing the project',async t=>{
 const h=editor(t)
 h.afterInput=()=>{
  if(h.count===3)h.transform=s=>s.replace('.B.mp4.apply','.B-old.mp4.apply')
 }
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['10','11','12'])
 assert.deepEqual(result.placement,{aSeconds:9,bSeconds:9,captionA:'画面太挤',caption:create.caption})
})

test('a track inside an oversized timeline but outside the window is not visible proof',async t=>{
 const h=editor(t)
 h.transform=s=>s.replace('[0,400,1000,300]','[0,400,1000,900]').replace('[100,600,360,25]','[100,900,360,25]')
 assert.equal((await h.run(create)).state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['10'])
})

test('a still-growing export is observed until the original destination decodes',media,async t=>{
 const h=await existingEdit(t)
 let reads=0
 h.onExport=args=>{
  const path=join(args.directory,args.title+'.mp4')
  writeFileSync(path,'incomplete',{flag:'wx'})
  h.onObserve=()=>{
   if(++reads===2){
    const title=args.title+'-finished'
    complete({...args,title})
    renameSync(join(args.directory,title+'.mp4'),path)
   }
  }
  throw new Error('lost response')
 }
 const result=await h.run(exportArgs)
 assert.equal(result.delivery,'offered',JSON.stringify(result))
 assert.equal(h.exports.length,1)
 assert.equal(h.offers.length,1)
 assert.equal(h.offers[0].job,h.exports[0].requestId)
 assert.ok(reads<=10)
})

test('takeover disowns a late movie even when the timeline is unchanged',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  h.say('停，我来接管')
  return {status:'accepted',requestId:args.requestId,projectId:args.projectId}
 }
 assert.equal((await h.run(exportArgs)).state,'cancelled')
 assert.equal((await h.run({action:'takeover'})).state,'cancelled')
 complete(h.exports[0])
 h.mount()
 h.say('核对剪映时间线')
 const result=await h.run({action:'inspect'})
 assert.equal(result.unresolvedExport,true)
 assert.equal(result.preview,undefined)
 assert.deepEqual(h.offers,[])
 assert.equal(h.exports.length,1)
})

test('a contradictory export receipt cannot be promoted by a later inspect',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  complete(args)
  return {status:'completed',requestId:randomUUID(),projectId:args.projectId,videoPath:join(args.directory,args.title+'.mp4')}
 }
 assert.equal((await h.run(exportArgs)).state,'stopped')
 h.mount()
 h.say('回读剪映时间线')
 const result=await h.run({action:'inspect'})
 assert.equal(result.unresolvedExport,true)
 assert.equal(result.preview,undefined)
 assert.deepEqual(h.offers,[])
 h.say('导出成片')
 assert.equal((await h.run(exportArgs)).state,'stopped')
 assert.equal(h.exports.length,1)
})

test('a takeover message alone cancels the old delivery across restart',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=()=>{
  h.onObserve=()=>{
   h.onObserve=undefined
   h.say('停，我来接管')
  }
  return {status:'accepted'}
 }
 assert.equal((await h.run(exportArgs)).state,'cancelled')
 complete(h.exports[0])
 h.mount()
 h.say('回读剪映时间线')
 const result=await h.run({action:'inspect'})
 assert.equal(result.unresolvedExport,true)
 assert.equal(result.preview,undefined)
 assert.deepEqual(h.offers,[])
 assert.equal(h.exports.length,1)
})

test('a manual change to B reports the difference and leaves both captions untouched',async t=>{
 const h=await existingEdit(t)
 h.caption='手动保留船头'
 h.say('只改 B 字幕为看船头')
 const result=await h.run({action:'caption',version:1,caption:'看船头'})
 assert.equal(result.state,'conflict')
 assert.equal(result.candidate,'看船头')
 assert.deepEqual(result.differences,{caption:{before:create.caption,after:h.caption}})
 assert.equal(result.timeline.captionA,'画面太挤')
 assert.deepEqual(h.writes,[])
})

test('show sends only the verified current cut to its original Studio revision',media,async t=>{
 const h=await existingEdit(t)
 h.onExport=args=>{
  complete(args)
  return {status:'completed',videoPath:join(args.directory,args.title+'.mp4')}
 }
 const movie=await h.run(exportArgs)
 assert.equal(movie.delivery,'offered')
 const show={action:'show',version:1}
 h.say('预览剪映成片')
 assert.equal((await h.run(show)).delivery,'offered')
 assert.equal(h.offers.length,2)
 h.say('只改 B 字幕为看船头')
 assert.equal((await h.run({action:'caption',version:1,caption:'看船头'})).version,2)
 h.mount()
 h.say('查看剪映第一版')
 const old=await h.run(show)
 assert.equal(h.offers.length,2)
 assert.equal(old.state,'conflict')
 assert.equal(old.preview.id,movie.preview.id)
 assert.equal((await h.run({...show,version:2})).state,'stopped')
 assert.equal(h.offers.length,2)
})

test('manual show cannot retarget a movie after Studio edits or bypass uncertain delivery',media,async t=>{
 for(const uncertain of [false,true]){
  const h=await existingEdit(t)
  h.rejectOffer=uncertain
  h.onExport=args=>{
   complete(args)
   return {status:'completed',videoPath:join(args.directory,args.title+'.mp4')}
  }
  await h.run(exportArgs)
  h.rejectOffer=false
  if(!uncertain)h.view.draftKey=randomUUID()
  h.mount()
  h.say('预览剪映成片')
  const result=await h.run({action:'show',version:1})
  assert.equal(h.offers.length,1)
  assert.equal(result.state,'stopped')
  assert.ok(result.preview.id)
 }
})

const continuation='请用剪映在「湖面副本01」继续剪辑「A.mp4」、「B.mp4」，添加字幕「Lake.srt」'
async function interruptedEdit(t,count){
 const h=editor(t)
 h.afterInput=()=>{
  if(h.count===count)h.say('停，我来接管')
 }
 assert.equal((await h.run(create)).state,'cancelled')
 h.afterInput=undefined
 await h.run({action:'takeover'})
 h.mount()
 h.say('核对剪映时间线')
 return h
}

test('inspection after takeover verifies A or A+B and a fresh continuation adds only missing materials',async t=>{
 for(const count of [1,2]){
  const h=await interruptedEdit(t,count)
  const seen=await h.run({action:'inspect'})
  assert.equal(seen.state,'observed',JSON.stringify(seen))
  assert.equal(seen.version,0)
  assert.equal(seen.timeline,undefined)
  assert.deepEqual(seen.placement,count===1?{aSeconds:9}:{aSeconds:9,bSeconds:9})
  assert.match(seen.nextStep,/继续剪辑/u)
  h.mount()
  h.say(continuation.replace('继续',''))
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.length,count)
  h.say(continuation)
  const result=await h.run(create)
  assert.equal(result.state,'reopened',JSON.stringify(result))
  assert.deepEqual(result.timeline,{aSeconds:9,bSeconds:9,captionA:'画面太挤',caption:create.caption})
  assert.deepEqual(h.writes.filter(w=>w.method==='performAction').map(w=>w.elementId),['10','11','12'])
 }
})

test('continuation rejects changed bindings, clip layout or materials before writing',async t=>{
 for(const change of [
  h=>{h.projectId='other'},h=>{h.timelineId='other'},h=>{h.snapshot='other'},
  h=>{h.view.draftKey=randomUUID()},h=>{h.a=8},h=>{h.blur=true},
  h=>{h.transform=s=>s.replace('MTLSVideoP:A.mp4','MTLSVideoP:X.mp4')},
  h=>{h.transform=s=>s.replace(/%2C[\da-f-]+\.A\.mp4/u,'%2C'+randomUUID()+'.A.mp4')},
  h=>{h.transform=s=>s.replace('[460,600,360,25]','[480,600,360,25]')},
 ]){
  const h=await interruptedEdit(t,2)
  assert.equal((await h.run({action:'inspect'})).state,'observed')
  change(h)
  h.say(continuation)
  assert.equal((await h.run(create)).state,'stopped',String(change))
  assert.equal(h.writes.length,2)
 }
})

test('an unconfirmed B press stays blocked until manual completion is read back',async t=>{
 const h=await interruptedEdit(t,2)
 h.count=1
 const result=await h.run({action:'inspect'})
 assert.equal(result.state,'stopped')
 assert.match(result.nextStep,/保留.*A.*手动.*B.*字幕.*inspect/u)
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 h.count=3
 h.a=8
 h.caption='手动调整'
 h.say('核对剪映时间线')
 const manual=await h.run({action:'inspect'})
 assert.equal(manual.state,'observed')
 assert.deepEqual(manual.timeline,{aSeconds:8,bSeconds:9,captionA:'画面太挤',caption:h.caption})
 assert.equal(h.writes.length,2)
})

test('inspection cannot rebind a replacement material or trust a different timeline',async t=>{
 for(const change of [
  h=>{h.timelineId='other'},
  h=>{h.transform=s=>s.replace(/%2C[\da-f-]+\.Lake.srt/u,'%2C'+randomUUID()+'.Lake.srt')},
 ]){
  const h=await interruptedEdit(t,1)
  change(h)
  assert.equal((await h.run({action:'inspect'})).state,'stopped')
  h.say(continuation)
  assert.equal((await h.run(create)).state,'stopped')
  assert.equal(h.writes.length,1)
 }
})

test('takeover during the next preflight keeps the last verified press as the checkpoint',async t=>{
 const h=editor(t)
 let reads=0
 h.onObserve=()=>{
  if(h.count===1&&++reads===3)h.say('停，我来接管')
 }
 const stopped=await h.run(create)
 assert.equal(stopped.state,'cancelled')
 assert.deepEqual(stopped.placement,{aSeconds:9})
 assert.equal(h.writes.length,1)
 h.mount()
 h.say('核对剪映时间线')
 const inspected=await h.run({action:'inspect'})
 assert.equal(inspected.state,'observed',JSON.stringify(inspected))
 assert.deepEqual(inspected.placement,{aSeconds:9})
 assert.equal(h.writes.length,1)
})

test('a continuation needs a separate readback and the original named sources',async t=>{
 const h=await interruptedEdit(t,1)
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 assert.equal((await h.run({action:'inspect'})).state,'observed')
 assert.equal((await h.run(create)).state,'stopped')
 h.say(continuation.replace('B.mp4','C.mp4'))
 assert.equal((await h.run({...create,b:'C.mp4'})).state,'stopped')
 h.say(continuation.replace('Lake.srt','Other.srt'))
 assert.equal((await h.run({...create,srt:'Other.srt'})).state,'stopped')
 assert.equal(h.writes.length,1)
})

test('an uncertain SRT press cannot be repeated even when both videos remain intact',async t=>{
 const h=await interruptedEdit(t,3)
 h.count=2
 const result=await h.run({action:'inspect'})
 assert.equal(result.state,'stopped')
 assert.match(result.nextStep,/手动.*字幕.*inspect/u)
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['10','11','12'])
})

test('verified panel navigation alone does not consume the empty copy',async t=>{
 const h=separateTabs(t)
 h.tab='media'
 h.mutate=s=>h.tab==='text'?s.replace('Title:Lake.srt','Title:Other.srt'):s
 const before=await h.run(create)
 assert.equal(before.state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['42'])
 assert.doesNotMatch(before.nextStep||'',/保留 A/u)
 h.mutate=undefined
 h.mount()
 h.say('请用剪映在「湖面副本01」剪辑「A.mp4」、「B.mp4」，添加字幕「Lake.srt」')
 const after=await h.run(create)
 assert.deepEqual(after.placement,{aSeconds:9,bSeconds:9})
 assert.deepEqual(h.writes.map(w=>w.elementId),['42','40','10','11','42'])
})

test('empty after a dispatched A is not a placed clip, even across inspection and restart',async t=>{
 const h=separateTabs(t)
 h.interrupt=w=>{if(w.method==='performAction')h.count=0}
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.doesNotMatch(result.nextStep,/保留 A/u)
 const writes=h.writes.length
 h.mount()
 h.say('现在只读核对剪映「湖面副本01」的时间线。禁止操作时间线、重投及发布。')
 const inspected=await h.run({action:'inspect'})
 assert.equal(inspected.state,'stopped')
 assert.equal(inspected.checkpoint,'empty-after-input')
 assert.match(inspected.reason,/空时间线/u)
 assert.equal(inspected.placement,undefined)
 h.say(continuation)
 assert.equal((await h.run(create)).state,'stopped')
 assert.equal(h.writes.length,writes)
 h.say('只读核对剪映，但禁止读取工程信息。')
 await assert.rejects(h.run({action:'inspect'}))
 h.say('只读核对剪映，禁止操作时间线。')
 await assert.rejects(h.run(create))
 assert.equal(h.writes.length,writes)
})

test('inspect validates echoed identifiers against the bound job without retargeting',async t=>{
 const h=separateTabs(t)
 h.interrupt=w=>{if(w.method==='performAction')h.count=0}
 await h.run(create)
 h.say('只读核对剪映「湖面副本01」的时间线。禁止操作时间线、重投及发布。')
 const query={action:'inspect',copy:create.copy,a:create.a,b:create.b,srt:'Lake.srt',version:0}
 const count=h.writes.length
 assert.equal((await h.run(query)).checkpoint,'empty-after-input')
 const calls=h.calls.length
 for(const patch of [{a:'Z.mp4'},{copy:'其他副本'},{version:2},{version:'0'},{srt:'other.srt'}]){
  const result=await h.run({...query,...patch})
  assert.equal(result.checkpoint,'inspect-target')
  assert.equal(result.state,'stopped')
 }
 assert.equal(h.calls.length,calls)
 assert.equal(h.writes.length,count)
 await assert.rejects(h.run({...query,caption:'改一下'}))
})

async function emptyPress(t){
 const h=separateTabs(t)
 h.interrupt=w=>{if(w.elementId==='10')h.count=0}
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 h.say('只读核对剪映时间线')
 const empty=await h.run({action:'inspect'})
 assert.equal(empty.checkpoint,'empty-after-input')
 h.mount()
 h.interrupt=undefined
 h.count=3
 return {h,empty}
}

test('external placement after verified zero is read twice without input and permits a fresh B edit',async t=>{
 const {h,empty}=await emptyPress(t)
 assert.match(empty.nextStep,/Alca.*USER_ACTIVE/u)
 let reads=0
 h.mutate=s=>{reads++;return s}
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.state,'observed',JSON.stringify(seen))
 assert.equal(seen.placementSource,'external')
 assert.equal(seen.reopened,false)
 assert.equal(seen.version,1)
 assert.ok(reads>=2)
 assert.deepEqual(h.writes.map(w=>w.elementId),['40','10'])
 assert.deepEqual(seen.timeline,{aSeconds:9,bSeconds:9,captionA:'画面太挤',caption:create.caption})
 h.mount()
 h.say('只改 B 字幕为看船头')
 assert.equal((await h.run({action:'caption',version:1,caption:'看船头'})).state,'edited')
 assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头'])
})

test('external placement rejects changed evidence, unrelated tracks and partial handbacks',async t=>{
 const {h}=await emptyPress(t)
 const revision=h.view.draftKey
 for(const change of [
  ()=>{h.view.draftKey=randomUUID()},()=>{h.timelineId='other'},()=>{h.projectId='other'},
  ()=>{h.count=1},()=>{h.count=2},()=>{h.caption='其他字幕'},
  ()=>{h.mutate=s=>s.replace('画面太挤',create.caption)},
  ()=>{h.mutate=s=>s.replace('[23] AXStaticText','[23] AXStaticText hidden')},
  ()=>{h.mutate=s=>s.replace('[120,550,240,25]','[120,550,341,25]').replace('[480,550','[459,550')},
  ()=>{h.snapshot='video-0'},
  ()=>{h.mutate=s=>s+'\n- [60] AXStaticText description="MTLSAudioP:extra" bounds=[100,640,120,20]'},
  ()=>{let n=0;h.mutate=s=>++n===1?s:s.replace('画面太挤','新版')},
  ()=>{let n=0;h.onObserve=()=>{if(++n===2)h.snapshot='changed'}},
  ()=>{h.mutate=s=>s.replace('A.mp4.apply','other.mp4.apply')},
 ]){
  Object.assign(h,{count:3,caption:create.caption,projectId:'project',timelineId:'timeline',mutate:undefined,
   snapshot:undefined,onObserve:undefined})
  h.view.draftKey=revision
  change()
  const result=await h.run({action:'inspect'})
  assert.equal(result.state,'stopped',String(change))
  assert.equal(result.version,0)
  assert.equal(result.timeline,undefined)
 }
 assert.deepEqual(h.writes.map(w=>w.elementId),['40','10'])
})

test('verified zero at dispatch can hand back an SRT without supplied wording, then rejects unrelated tracks',async t=>{
 const h=separateTabs(t)
 h.interrupt=w=>{if(w.elementId==='10')h.count=0}
 const {a,b,copy}=create
 const stopped=await h.run({action:'create',a,b,copy,srt:'Lake.srt'})
 assert.equal(stopped.checkpoint,'empty-after-input')
 assert.match(stopped.nextStep,/0 秒.*Alca.*视觉.*USER_ACTIVE.*inspect/u)
 h.mount()
 h.count=3
 h.caption='手动字幕'
 h.say('只读核对剪映时间线')
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.placementSource,'external')
 assert.equal(seen.timeline.caption,h.caption)
 h.mutate=s=>s+'\n- [60] AXStaticText description="MTLSAudioP:extra" bounds=[100,640,120,20]'
 h.say('只改 B 字幕为看船头')
 assert.equal((await h.run({action:'caption',version:1,caption:'看船头'})).state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['40','10'])
})

test('delayed AX or MCP after material input settles without replay',async t=>{
 for(const lag of ['AX','MCP']){
  const h=editor(t)
  let reads=0
  if(lag==='MCP')h.onObserve=()=>{h.durationUs=h.count===1&&++reads===1?0:undefined}
  else h.transform=s=>h.count===1&&++reads===1?s.replace(/.*MTLSVideoP:A.mp4.*/u,''):s
  const result=await h.run(create)
  assert.equal(result.state,'reopened',JSON.stringify(result))
  assert.deepEqual(h.writes.filter(w=>w.method==='performAction').map(w=>w.elementId),['10','11','12'])
 }
})

test('USER_ACTIVE after A never permits a fallback or automatic retry',async t=>{
 const h=separateTabs(t)
 h.interrupt=w=>{if(w.elementId==='10'){h.receipt={dispatched:false,code:'USER_ACTIVE'};h.count=0}}
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 h.say('只读核对剪映时间线')
 await h.run({action:'inspect'})
 h.count=3
 assert.equal((await h.run({action:'inspect'})).state,'stopped')
 assert.deepEqual(h.writes.map(w=>w.elementId),['40','10'])
})

const nativeClose='- [3] AXButton subrole=AXCloseButton actions=["AXPress"] bounds=[14,12,12,14]'
test('native window close uses only the focused bound window and verifies both captions on reopen',async t=>{
 const h=editor(t)
 h.transform=s=>s.replace(/.*closeProject.*/u,nativeClose)
 const result=await h.run(create)
 assert.equal(result.state,'reopened',JSON.stringify(result))
 assert.equal(h.reopened,true)
 assert.deepEqual(h.writes.slice(3,5).map(w=>[w.method,w.elementId]),[['performAction','3'],['click','50']])
})

test('native close refuses duplicate, hidden, unpressable or changed controls',async t=>{
 for(const control of [nativeClose+'\n'+nativeClose.replace('[3]','[60]'),nativeClose+' hidden',
  nativeClose.replace('AXPress','AXRaise'),nativeClose.replace('14,12','-14,12'),
  nativeClose.replace('AXCloseButton','AXZoomButton')]){
  const h=editor(t)
  h.transform=s=>s.replace(/.*closeProject.*/u,control)
  assert.equal((await h.run(create)).state,'stopped')
  assert.deepEqual(h.writes.map(w=>w.elementId),['10','11','12'])
 }
})

const reconnect={action:'inspect',copy:'湖面副本甲',a:'A.mp4',b:'B.mp4',srt:'Lake.srt'}
const command='请在剪映只读接回「湖面副本甲」工程，片段「A.mp4」和「B.mp4」，字幕文件「Lake.srt」，前段字幕「留白」，后段字幕「构图」。'
function placedCopy(t){
 const h=separateTabs(t)
 h.width=1600
 h.count=3
 h.caption='构图'
 h.projects=[{draft_name:reconnect.copy,kind:'editor',project_id:'project'}]
 h.mutate=s=>'- [70] AXWindow subrole=AXStandardWindow focused\n'+s
  .replace('[0,400,1000,300]','[560,500,1040,300]')
  .replace('[100,600,360,25]','[616,700,441,73]')
  .replace('[460,600,360,25]','[1058,700,441,73]')
  .replace('画面太挤','留白')
  .replace('[120,550,240,25]','[690,674,343,22]\n- [71] AXStaticText = "MTLSText:留白" bounds=[712,678,40,14]')
  .replace('[480,550,240,25]','[1073,674,402,22]\n- [72] AXStaticText = "MTLSText:构图" bounds=[1095,678,40,14]')
 h.say(command)
 return h
}

const lakeA='船头贴左边，画面显得挤',lakeB='船前多留水，行进更从容'
function reopenedLake(t){
 const h=separateTabs(t)
 h.count=3
 h.projects=[{draft_name:reconnect.copy,kind:'editor',project_id:'project'}]
 h.primary='13556'
 const common={appName:'剪映专业版',isOnScreen:true,onCurrentSpace:true}
 h.windows=[
  {...common,windowId:'13598',title:'',bounds:{x:10,y:32,width:162,height:20}},
  {...common,windowId:h.primary,title:'剪映专业版',bounds:{x:95,y:118,width:1469,height:768}},
 ]
 h.root='- [70] AXWindow subrole=AXStandardWindow focused "剪映专业版" bounds=[95.0,118.0,1469.0,768.0]'
 h.mutate=s=>[h.root,...s.split('\n').filter(line=>!/MTLS|MainTimeLineRoot/u.test(line)).map(line=>
  line.replace(/bounds=\[(\d+),(\d+),/u,(_,x,y)=>`bounds=[${Number(x)+95},${Number(y)+118},`)),
  '- [61] AXStaticText selectionWritable=true description="MainTimeLineRoot" selection=[0,0] bounds=[442.0,547.0,1113.0,330.0]',
  '- [89] AXStaticText selectionWritable=true description="MTLSTextP:船头贴左边，画面显得挤" selection=[0,0] bounds=[686.0,674.0,325.0,22.0]',
  '- [90] AXStaticText selectionWritable=true = "MTLSText:船头贴左边，画面显得挤" selection=[0,0] bounds=[708.0,678.0,110.0,14.0]',
  '- [91] AXStaticText selectionWritable=true description="MTLSTextP:船前多留水，行进更从容" selection=[0,0] bounds=[1050.0,674.0,381.0,22.0]',
  '- [92] AXStaticText selectionWritable=true = "MTLSText:船前多留水，行进更从容" selection=[0,0] bounds=[1072.0,678.0,110.0,14.0]',
  '- [93] AXStaticText selectionWritable=true description="MTLSVideoP:A.mp4" selection=[0,0] bounds=[616.0,700.0,418.0,73.0]',
  '- [94] AXStaticText selectionWritable=true description="MTLSVideoP:B.mp4" selection=[0,0] bounds=[1036.0,700.0,418.0,73.0]',
 ].join('\n')
 h.say(command.replace('留白',lakeA).replace('构图',lakeB))
 return h
}

test('reconnect and inspect read only the focused editor after reopening Lake with a helper above it',async t=>{
 for(const helper of [false,true]){
  const h=reopenedLake(t)
  if(!helper)h.windows.shift()
  const seen=await h.run(reconnect)
  assert.equal(seen.state,'observed',JSON.stringify(seen))
  assert.deepEqual(seen.timeline,{aSeconds:9,bSeconds:9,captionA:lakeA,caption:lakeB})
  h.mount()
  h.windows.reverse()
  h.say('只读核对剪映时间线')
  const result=await h.run({action:'inspect'})
  assert.equal(result.state,'observed',JSON.stringify(result))
  assert.deepEqual(result.timeline,seen.timeline)
  assert.equal(result.version,1)
  assert.deepEqual(h.events.filter(e=>e.data.arguments?.method==='getState').map(e=>e.data.arguments.params.windowId),
   [h.primary,h.primary,h.primary])
  assert.deepEqual(h.writes,[])
 }
})

test('reconnect rejects ambiguous, obstructed or unfocused editor windows without addressing the helper',async t=>{
 for(const change of [
  h=>{h.windowState={isObstructed:true}},h=>{h.root+=' isModal=true'},
  h=>{h.offline=true},h=>{h.projectId='other'},
  h=>h.windows.pop(),h=>h.windows.push({...h.windows[1],windowId:'extra'}),
  h=>h.windows.push({...h.windows[0],windowId:'extra'}),
  h=>{h.windows[0].bounds.y=99},h=>{h.windows[0].bounds.y=900},
  h=>{h.windows[0].bounds.width=161},h=>{h.windows[0].title='Window'},
  h=>{h.windows[0].appName='Other'},h=>{h.windows[0].windowId=h.primary},
  h=>{h.windows[1].appName='Other'},h=>{h.windows[1].title='Other'},
  h=>{h.windows[0].isModal=true},h=>{h.windows[0].focused=true},
  h=>{h.windows[1].obstructed=true},h=>{h.focus='13598'},
  h=>{h.root=h.root.replace(' focused','')},h=>{h.root+=' modal'},
  h=>{h.root=h.root.replace('AXStandardWindow','AXFloatingWindow')},
  h=>{h.root=h.root.replace('95.0','96.0')},h=>{h.root+='\n'+h.root},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.windows[0].windowId='replacement'}},
 ]){
  const h=reopenedLake(t)
  change(h)
  assert.equal((await h.run(reconnect)).state,'stopped',String(change))
  assert.ok(h.events.every(e=>e.data.arguments?.method!=='getState'||e.data.arguments.params.windowId===h.primary),String(change))
  assert.deepEqual(h.writes,[])
 }
})

test('reconnect only observes the named pair, persists once and restores an uncertain export without resending',async t=>{
 const h=placedCopy(t)
 const seen=await h.run(reconnect)
 assert.equal(seen.state,'observed',JSON.stringify(seen))
 assert.equal(seen.reopened,false)
 assert.equal(seen.placementSource,'external')
 assert.deepEqual(seen.timeline,{aSeconds:9,bSeconds:9,captionA:'留白',caption:'构图'})
 assert.equal(seen.version,1)
 for(const name of [list,observe])assert.equal(h.calls.filter(n=>n===name).length,2)
 assert.equal((await h.run(reconnect)).state,'stopped')
 await assert.rejects(h.run(exportArgs))
 h.say('我来接管')
 assert.equal((await h.run({action:'takeover'})).state,'cancelled')
 h.mount()
 h.say('只读核对剪映时间线')
 assert.deepEqual((await h.run({action:'inspect'})).timeline,seen.timeline)
 h.say('导出成片')
 h.onExport=()=>{h.blur=true;throw new Error('timeout')}
 const pending=await h.run(exportArgs)
 assert.equal(pending.pendingExport,h.exports[0].requestId)
 h.blur=false
 h.mount()
 h.say(command)
 assert.equal((await h.run(reconnect)).state,'stopped')
 h.say('只读核对剪映工程')
 assert.equal((await h.run({action:'inspect'})).pendingExport,pending.pendingExport)
 h.say('导出成片')
 assert.equal((await h.run(exportArgs)).checkpoint,'write-unknown')
 assert.equal(h.exports.length,1)
 assert.deepEqual(h.offers,[])
 assert.deepEqual(h.writes,[])
})

test('reconnect requires the complete direct current command and matching arguments before reading',async t=>{
 const h=placedCopy(t)
 h.say('只读核对剪映工程')
 assert.equal((await h.run(reconnect)).checkpoint,'locate')
 for(const msg of ['请勿'+command,'示例：'+command,command+'然后导出',command.replace('甲','乙'),
  command.replace('前段字幕「留白」，',''),command.replace('构图','留白'),command.replace('Lake','Other')]){
  h.say(msg)
  await assert.rejects(h.run(reconnect))
 }
 h.say(command)
 for(const patch of [{a:'C.mp4'},{srt:undefined},{version:0}])await assert.rejects(h.run({...reconnect,...patch}))
 h.events.at(-1).data.source.kind='tool'
 await assert.rejects(h.run(reconnect))
 h.say(command)
 h.events.at(-1).time-=121000
 assert.equal((await h.run(reconnect)).state,'cancelled')
 assert.deepEqual(h.calls,[])
})

test('reconnect reads both caption tracks without echoed labels',async t=>{
 const h=placedCopy(t)
 const original=h.mutate
 h.mutate=s=>original(s).split('\n').filter(line=>!line.includes('MTLSText:')).join('\n')
 assert.equal((await h.run(reconnect)).state,'observed')
 assert.deepEqual(h.writes,[])
})

test('reconnect discards incomplete, ambiguous or changing observations without binding a job',async t=>{
 for(const change of [
  h=>{h.offline=true},h=>h.projects.push({...h.projects[0]}),h=>{h.projectId='wrong'},
  h=>{h.view.draftKey=' '},
  h=>{h.durationUs=9000000},h=>{h.blur=true},h=>{h.caption='别的字'},
  h=>{h.tab='media'},h=>{h.count=2},
  ...[
   s=>s.replace('MTLSVideoP:A.mp4','MTLSVideoP:B.mp4'),
   s=>s.replace('MTLSTextP:留白','MTLSTextP:其他'),
   s=>s.replace('OnlineEffectItemViewTitle:Lake','OnlineEffectItemViewTitle:Other'),
   s=>s+'\n- [80] AXStaticText description="EffectItemView:Lake.srt" bounds=[200,100,80,80]',
   s=>s+'\n- [80] AXStaticText description="MTLSAudioP:extra"',
   s=>s+'\n- [80] AXStaticText = "MTLSAudioP:extra"',
   s=>s+'\n- [80] AXStaticText = "MTLSText:字幕"',
   s=>s.replace(/MTLSText:(留白|构图)/gu,'MTLSText:字幕'),
   s=>s.replace('MTLSText:留白','MTLSText:留白了'),
   s=>s.replace('[712,678,40,14]','[1150,678,40,14]'),
   s=>s.replace('[712,678,40,14]','[712,683,40,14]'),
   s=>s.replace(' bounds=[712,678,40,14]',''),
   s=>s.replace('[71] AXStaticText','[71] AXStaticText hidden'),
   s=>s.replace('[71] AXStaticText','[71] AXButton'),
   s=>s.replace(' = "MTLSText:留白"',' description="MTLSText:留白"'),
   s=>s.replace('[71]','[72]'),
   s=>s.replace(/\n- \[71\].*/u,''),
   s=>s+'\n- [80] AXStaticText = "MTLSText:留白" bounds=[760,678,40,14]',
   s=>s.replace('[2] AXStaticText','[2] AXStaticText hidden'),
   s=>s.replace('[24] AXStaticText','[24] AXStaticText id="MTLSAudioP:extra"'),
   s=>s.replace('[24] AXStaticText','[24] AXStaticText hidden'),
  ].map(edit=>h=>{const original=h.mutate;h.mutate=s=>edit(original(s))}),
  ...[h=>{h.timelineId='changed'},h=>{h.snapshot='changed'},h=>{h.view.draftKey=randomUUID()},
   h=>{h.caption='变化'},h=>h.say('停止')].map(edit=>h=>{let n=0;h.onObserve=()=>{if(++n===2)edit(h)}}),
 ]){
  const h=placedCopy(t)
  change(h)
  assert.ok(['stopped','cancelled'].includes((await h.run(reconnect)).state),String(change))
  h.mount()
  h.say('查询剪映记录')
  assert.equal((await h.run({action:'status'})).checkpoint,'locate')
  assert.deepEqual(h.writes,[])
 }
})

test('reconnect cannot reassign a copy to another session or work',async t=>{
 const h=placedCopy(t)
 assert.equal((await h.run(reconnect)).state,'observed')
 const calls=h.calls.length
 h.session.id='other'
 h.view.id='other'
 h.mount()
 h.say(command)
 assert.equal((await h.run(reconnect)).state,'stopped')
 assert.equal(h.calls.length,calls)
 assert.equal((await h.run({action:'status'})).checkpoint,'locate')
})

test('pilot specifies the separate-pane visual checks and explicit read-only reconnect',t=>{
 const h=editor(t)
 for(const term of ['只读接回','useSystemInput:true','getState','截图','素材拖拽到这里','quicklyAdjustZoomFit','首帧','USER_ACTIVE'])
  assert.ok(h.pilot.includes(term),term)
})

test('reconnect and inspect allow a transient material tooltip inside main alongside the reopen helper',async t=>{
 for(const tip of [
  {windowId:'13601',title:'Window',bounds:{x:220,y:260,width:66,height:20}},
  {windowId:'13602',title:'',bounds:{x:95,y:118,width:66,height:20}},
  {windowId:'13603',title:'Window',bounds:{x:1495,y:866,width:69,height:20}},
 ]){
  const h=reopenedLake(t)
  const common={appName:'剪映专业版',isOnScreen:true,onCurrentSpace:true}
  h.windows.push({...common,...tip})
  const seen=await h.run(reconnect)
  assert.equal(seen.state,'observed',JSON.stringify(seen))
  assert.deepEqual(seen.timeline,{aSeconds:9,bSeconds:9,captionA:lakeA,caption:lakeB})
  h.mount()
  h.windows.reverse()
  h.say('只读核对剪映时间线')
  const result=await h.run({action:'inspect'})
  assert.equal(result.state,'observed',JSON.stringify(result))
  assert.deepEqual(result.timeline,seen.timeline)
  assert.equal(result.version,1)
  assert.deepEqual(h.events.filter(e=>e.data.arguments?.method==='getState').map(e=>e.data.arguments.params.windowId),
   [h.primary,h.primary,h.primary])
  assert.deepEqual(h.writes,[])
 }
})

test('reconnect rejects focused, invalid-id, out-of-bounds or ambiguous tooltips alongside the reopen helper',async t=>{
 for(const change of [
  (_,tip)=>{tip.focused=true},
  (_,tip)=>{tip.isFocused=true},
  (h,tip)=>{h.focus=tip.windowId},
  h=>{h.windows[0].focused=true},
  h=>{h.windows[1].focused=false},
  (_,tip)=>{tip.windowId=''},
  (_,tip)=>{tip.windowId='   '},
  (_,tip)=>{delete tip.windowId},
  (_,tip)=>{tip.windowId=13601},
  (h,tip)=>{tip.windowId=h.primary},
  (h,tip)=>{tip.windowId=h.windows[0].windowId},
  (h,tip)=>{tip.windowId=` ${h.primary} `},
  h=>{h.windows[0].windowId=''},
  h=>{h.windows[1].windowId=''},
  (_,tip)=>{tip.modal=true},
  (_,tip)=>{tip.isModal=true},
  (_,tip)=>{tip.hasModal=true},
  (_,tip)=>{tip.obstructed=true},
  (_,tip)=>{tip.isObstructed=true},
  (_,tip)=>{tip.obstruction=true},
  (_,tip)=>{tip.bounds.x=94},
  (_,tip)=>{tip.bounds.y=117},
  (_,tip)=>{tip.bounds.y=32},
  (_,tip)=>{tip.bounds.x=1499},
  (_,tip)=>{tip.bounds.y=867},
  (_,tip)=>{tip.bounds.x=Number.NaN},
  (_,tip)=>{delete tip.bounds},
  (_,tip)=>{tip.bounds.width=65},
  (_,tip)=>{tip.bounds.width=67},
  (_,tip)=>{tip.bounds.height=21},
  (_,tip)=>{tip.title='Other'},
  (_,tip)=>{tip.appName='Other'},
  (h,tip)=>h.windows.push({...tip,windowId:'13602'}),
  h=>h.windows.push({...h.windows[0],windowId:'13602'}),
  h=>h.windows.push({...h.windows[1],windowId:'13602'}),
  h=>h.windows.splice(1,1),
  (h,tip)=>{h.windows.splice(1,1);h.windows.push({...tip,windowId:'13602'})},
  h=>{h.root=h.root.replace(' focused','')},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.windows[0].windowId='replacement'}},
  (h,tip)=>{let n=0;h.onObserve=()=>{if(++n===2)tip.bounds.x=94}},
 ]){
  const h=reopenedLake(t)
  const tip={appName:'剪映专业版',isOnScreen:true,onCurrentSpace:true,windowId:'13601',title:'Window',
   bounds:{x:220,y:260,width:66,height:20}}
  h.windows.push(tip)
  change(h,tip)
  assert.equal((await h.run(reconnect)).state,'stopped',String(change))
  assert.ok(h.events.every(e=>e.data.arguments?.method!=='getState'||e.data.arguments.params.windowId===h.primary),String(change))
  assert.deepEqual(h.writes,[])
 }
})

test('inspect and caption allow the standalone uncertainty-stop suffix without loosening stops or other actions',async t=>{
 const h=reopenedLake(t)
 h.windows.shift()
 const seen=await h.run(reconnect)
 assert.equal(seen.state,'observed',JSON.stringify(seen))
 assert.deepEqual(seen.timeline,{aSeconds:9,bSeconds:9,captionA:lakeA,caption:lakeB})
 h.mount()

 // Positive: inspect with full-sentence, comma-separated, and publish-ban variants
 for(const prompt of [
  '只读核对剪映时间线。遇到不确定停止。',
  '只读核对剪映时间线，遇到不确定停止。',
  '只读核对剪映时间线，不要外发，遇到不确定停止。',
 ]){
  h.say(prompt)
  const inspected=await h.run({action:'inspect'})
  assert.equal(inspected.state,'observed',JSON.stringify(inspected))
  assert.deepEqual(inspected.timeline,seen.timeline)
  assert.equal(inspected.version,1)
 }

 // Negative: stops, inexact/adjacent text, general negatives, takeover, and ambiguity stay blocked
 for(const prompt of [
  '只读核对剪映时间线，现在停止。',
  '只读核对剪映时间线，遇到不确定就停止。',
  '只读核对剪映时间线，如果遇到不确定停止。',
  '只读核对剪映时间线，遇到不确定停止操作。',
  '只读核对剪映，但禁止读取工程信息。遇到不确定停止。',
  '只读核对剪映时间线，我来接管，遇到不确定停止。',
  '只读核对剪映时间线，遇到不确定停止？',
  '怎么核对剪映时间线，遇到不确定停止。',
 ]){
  h.say(prompt)
  await assert.rejects(h.run({action:'inspect'}))
 }

 h.say('导出成片，遇到不确定停止。')
 await assert.rejects(h.run({action:'export',version:1}))
 assert.deepEqual(h.writes,[])
})

test('a safety clause keeps the exact B caption and version checks',async t=>{
 const {h}=await emptyPress(t)
 const seen=await h.run({action:'inspect'})
 assert.equal(seen.state,'observed')
 h.mount()
 const count=h.writes.length
 for(const suffix of ['现在停止。','不要修改字幕，遇到不确定停止。','遇到不确定停止，我来接管。']){
  h.say('把剪映 B 字幕改成「看船头」，'+suffix)
  await assert.rejects(h.run({action:'caption',version:1,caption:'看船头'}))
 }
 h.say('把剪映 B 字幕改成「看船头」。禁止发布。遇到不确定停止。')
 await assert.rejects(h.run({action:'caption',version:1,caption:'换一条'}))
 assert.equal(h.writes.length,count)
 const next=await h.run({action:'caption',version:1,caption:'看船头'})
 assert.equal(next.state,'edited',JSON.stringify(next))
 assert.equal(next.timeline.caption,'看船头')
 assert.equal(next.version,2)
})

function editableLake(t,tip){
 const h=reopenedLake(t)
 h.caption=lakeB
 const base=h.mutate
 h.mutate=s=>{
  let out=base(s)
   .replace('description="MTLSTextP:'+lakeB+'"','description="MTLSTextP:'+h.caption+'"')
   .replace('= "MTLSText:'+lakeB+'"','= "MTLSText:'+h.caption+'"')
  if(h.selected===91){
   out=out.replace('- [91] AXStaticText','- [91] AXStaticText selected')+
    '\n- [95] AXTextField focused valueWritable=true "automationtextArea" = "'+h.caption+'" selection=[0,'+
    (h.range?h.caption.length:0)+'] bounds=[1100,730,200,30]'
  }
  return out
 }
 if(tip)h.windows.push({appName:'剪映专业版',isOnScreen:true,onCurrentSpace:true,
  windowId:'13601',title:'Window',bounds:tip})
 return h
}

test('caption and undo reuse a verified helper and idle tooltip only for a bound copy',async t=>{
 for(const tip of [undefined,{x:95,y:118,width:66,height:20}]){
  const h=editableLake(t,tip)
  const seen=await h.run(reconnect)
  assert.equal(seen.state,'observed',JSON.stringify(seen))
  h.mount()
  h.say('只改 B 字幕为看船头')
  const edited=await h.run({action:'caption',caption:'看船头',version:1})
  assert.equal(edited.state,'edited',JSON.stringify(edited))
  assert.equal(edited.timeline.caption,'看船头')
  assert.equal(edited.timeline.captionA,lakeA)
  assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头'])
  assert.ok(h.writes.every(w=>w.method!=='drag'&&w.x===undefined&&w.normalized!==true))
  h.mount()
  h.say('撤销 B 字幕')
  const undone=await h.run({action:'undo',version:2})
  assert.equal(undone.state,'edited',JSON.stringify(undone))
  assert.equal(undone.timeline.caption,lakeB)
  assert.equal(undone.version,3)
  assert.deepEqual(h.writes.filter(w=>w.method==='typeText').map(w=>w.text),['看船头',lakeB])
  assert.ok(h.writes.every(w=>w.method!=='drag'&&w.x===undefined&&w.normalized!==true))
 }
})

test('tooltip overlapping the next operated element stops caption before input',async t=>{
 for(const tip of [{x:1050,y:674,width:66,height:20},{x:1100,y:730,width:66,height:20}]){
  const h=editableLake(t,tip)
  assert.equal((await h.run(reconnect)).state,'observed')
  h.mount()
  h.say('只改 B 字幕为看船头')
  const result=await h.run({action:'caption',caption:'看船头',version:1})
  assert.equal(result.state,'stopped',JSON.stringify(result))
  assert.equal(h.caption,lakeB)
  assert.deepEqual(h.writes.filter(w=>w.method==='typeText'),[])
 }
})

test('helper, tooltip, project or takeover changes stop caption before input',async t=>{
 const changes=[
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.windows[0].windowId='replacement'}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.windows[0].bounds.y=100}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.windows[2].bounds.x=1050}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.projectId='other'}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.timelineId='other'}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.snapshot='other'}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.view.draftKey=randomUUID()}},
  h=>{let n=0;h.onObserve=()=>{if(++n===2)h.say('停，我来接管')}},
 ]
 for(const change of changes){
  const h=editableLake(t,{x:95,y:118,width:66,height:20})
  assert.equal((await h.run(reconnect)).state,'observed')
  h.mount()
  h.say('只改 B 字幕为看船头')
  change(h)
  const result=await h.run({action:'caption',caption:'看船头',version:1})
  assert.ok(['stopped','cancelled'].includes(result.state),String(change))
  assert.equal(h.caption,lakeB)
  assert.deepEqual(h.writes,[])
 }
})

test('create never reuses the reopened helper window',async t=>{
 const h=editor(t)
 const common={appName:'剪映专业版',isOnScreen:true,onCurrentSpace:true}
 h.windows=[
  {...common,windowId:'helper',title:'',bounds:{x:10,y:32,width:162,height:20}},
  {...common,windowId:'win',title:'剪映专业版',bounds:{x:95,y:118,width:1469,height:768}},
  {...common,windowId:'tip',title:'Window',bounds:{x:95,y:118,width:66,height:20}},
 ]
 const result=await h.run(create)
 assert.equal(result.state,'stopped')
 assert.equal(result.checkpoint,'window')
 assert.deepEqual(h.writes,[])
})

test('permissions: stops when both accessibility and screenRecording are false',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:false,permissions:{accessibility:false,screenRecording:false}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/辅助功能/)
 assert.match(r.reason,/录屏/)
 assert.match(r.reason,/电脑操作 → 管理权限 → 申请权限/)
 assert.match(r.reason,/旧助手/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: stops when only accessibility is false',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:false,permissions:{accessibility:false,screenRecording:true}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/辅助功能/)
 assert.doesNotMatch(r.reason,/录屏/)
 assert.match(r.reason,/电脑操作 → 管理权限 → 申请权限/)
 assert.match(r.reason,/旧助手/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: stops when only screenRecording is false',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:false,permissions:{accessibility:true,screenRecording:false}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/录屏/)
 assert.doesNotMatch(r.reason,/辅助功能/)
 assert.match(r.reason,/电脑操作 → 管理权限 → 申请权限/)
 assert.match(r.reason,/旧助手/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: blocks missing permission properties',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:false}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/无法确认/)
 assert.match(r.reason,/辅助功能/)
 assert.match(r.reason,/录屏/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: rejects non-boolean truthy permission values',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:false,permissions:{accessibility:1,screenRecording:'true'}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/无法确认/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: stops when session is locked',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:true,permissions:{accessibility:true,screenRecording:true}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/锁屏|解锁/)
 assert.doesNotMatch(r.reason,/辅助功能|录屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: stops when session lock state is unknown',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',permissions:{accessibility:true,screenRecording:true}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/无法确认/)
 assert.doesNotMatch(r.reason,/已锁|锁屏|辅助功能|录屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: rejects falsy non-boolean sessionLocked',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'macos',sessionLocked:0,permissions:{accessibility:true,screenRecording:true}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/无法确认/)
 assert.doesNotMatch(r.reason,/已锁|锁屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: stops on platform mismatch',async t=>{
 const h=separateTabs(t)
 h.capabilities={platform:'linux',sessionLocked:false,permissions:{accessibility:true,screenRecording:true}}
 const r=await h.run(create)
 assert.equal(r.state,'stopped')
 assert.match(r.reason,/macOS/)
 assert.doesNotMatch(r.reason,/已锁|锁屏|辅助功能|录屏/)
 assert.deepEqual(h.writes,[])
})

test('permissions: locked create stops with zero writes and explicit create reopens after unlock',async t=>{
 const h=separateTabs(t)
 h.tab='media'
 h.track='[80,540,800,40]'
 h.capabilities={platform:'macos',sessionLocked:true,permissions:{accessibility:true,screenRecording:true}}
 const locked=await h.run(create)
 assert.equal(locked.state,'stopped')
 assert.match(locked.reason,/锁屏|解锁/)
 assert.doesNotMatch(locked.reason,/辅助功能|录屏/)
 assert.deepEqual(h.writes,[])
 h.capabilities={platform:'macos',sessionLocked:false,permissions:{accessibility:true,screenRecording:true}}
 const result=await h.run(create)
 assert.equal(result.state,'reopened',JSON.stringify(result))
 const drags=h.writes.filter(w=>w.method==='drag')
 assert.equal(drags.length,1)
})
