import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {EventEmitter} from 'node:events'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,readdirSync,readFileSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {registerDirector} from '../scripts/director/director.mjs'
import {historyStore} from '../scripts/director/history.mjs'
import {StudioChannel} from '../src/studio-channel.ts'

const shot={prompt:'控制台与机械臂',seconds:5,camera:'orbit',seed:7}
const plan={action:'plan',engine:'code',title:'协作原理',shots:Array(6).fill(shot)}
const digest=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
let movie
function harness(t){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'direct-')))
 const home=join(root,'harness'),out=join(root,'Studio','Exports')
 mkdirSync(out,{recursive:true})
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const id=randomUUID(),job=randomUUID(),file='MediaDesk-'+randomUUID()+'.mp4'
 const path=join(out,file)
 movie??=execFileSync('/opt/homebrew/bin/ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=576x1024:rate=24','-t','8','-an','-c:v','libx264','-preset','ultrafast','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{maxBuffer:32*1024*1024})
 writeFileSync(path,movie)
 const source={id,job,file,hash:digest(path),version:1,engine:'wan',title:'原片',state:'ready',shots:[shot,{...shot,seconds:3}]}
 const store=historyStore(home)
 store.save('here',source)
 store.close()
 const events=[],notes=[],key=randomUUID()
 const session={id:'here',snapshotEvents:()=>events}
 function say(content){
  events.push({seq:events.length+1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content}})
 }
 const options={progress:()=>{},accept:true}
 let tool
 registerDirector({on:(_,stop)=>t.after(stop),tools:{register:v=>tool=v}},{
  defineTool:v=>v,ToolArgsError:Error,home,textOf:String,mediaInput:ev=>ev.at(-1),
  async requestStudio(sid,args){
   notes.push({sid,...args})
   if(args.action==='get')return JSON.stringify({ok:true,data:{id:'current',draftKey:key}})
   if(args.action==='motionProgress')options.progress(args)
   return JSON.stringify({ok:options.accept})
  },
 })
 const run=async (args,active=session)=>JSON.parse(await tool.execute(args,{agent:{session:active},signal:AbortSignal.timeout(15000)}))
 const deliver=async()=>{
  say('截取原视频并生成短片')
  const clip=await run({action:'trim',id,version:1,inFrame:8,outFrame:32})
  const target={id:clip.id,version:1}
  const render=await run({action:'render',...target})
  assert.equal(render.state,'running')
  for(let i=0;i<300;i++){
   await delay(30)
   const reply=await run({action:'status',...target},{...session,id:'here'})
   if(reply.state!=='running')return reply
  }
  assert.fail('render timeout')
 }
 return {say,events,notes,key,run,options,deliver,session,source,path,out}
}

for(const mode of ['turn-end','progress-lost','progress-question','new-refusal','rejected','declined','changed-session','altered-on-completion']){
 test('a real non-destructive trim respects the original ticket / '+mode,async t=>{
  const h=harness(t)
  if(mode==='turn-end')h.options.progress=()=>{h.events.length=0}
  if(mode==='progress-lost')h.options.progress=()=>{throw Error('transient IPC error')}
  if(mode==='progress-question')h.options.progress=()=>h.say('刚才生成的视频在哪里？')
  if(mode==='new-refusal')h.options.progress=()=>h.say('不要打开，取消预览')
  if(mode==='rejected')h.options.accept=false
  if(mode==='declined')h.options.progress=()=>{throw Error('[declined] 拒绝')}
  if(mode==='changed-session')h.options.progress=note=>{if(note.stage==='ready')h.session.id='other'}
  if(mode==='altered-on-completion')h.options.progress=note=>{
   if(note.stage==='ready'){
    const file=readdirSync(h.out).find(file=>file!==h.source.file)
    writeFileSync(join(h.out,file),'damaged')
   }
  }
  const result=await h.deliver()
  assert.equal(result.state,mode==='altered-on-completion'?'unavailable':'ready')
  assert.equal(result.frames,24)
  assert.equal(result.motion.length,1)
  assert.equal(digest(h.path),h.source.hash)
  assert.notEqual(result.file,h.source.file)
  const offered=h.notes.filter(n=>n.action==='motion')
  if(!['turn-end','progress-lost','progress-question'].includes(mode)){
   assert.equal(result.delivery,mode==='altered-on-completion'?undefined:'project')
   if(mode!=='rejected')assert.deepEqual(offered,[])
   return
  }
  assert.equal(result.delivery,'offered')
  assert.equal(offered.length,1)
  assert.equal(offered[0].revision,h.key)
  assert.equal(offered[0].auto,true)
  assert.equal(offered[0].job,result.job)
  assert.equal(offered[0].mediaId,result.file)
 })
}

test('where is my video opens it once without writing or regenerating',async t=>{
 const h=harness(t)
 const show={action:'show',id:h.source.id,version:1}
 h.say('刚才生成的视频在哪里？')
 assert.equal((await h.run(show)).delivery,'offered')
 assert.equal(h.notes.at(-1).mediaId,h.source.file)
 assert.equal(h.notes.at(-1).auto,undefined)
 await assert.rejects(h.run({...show,action:'render'}))
 h.say('不要打开视频')
 await assert.rejects(h.run(show))
 h.say('刚才生成的30秒代码动画视频在哪里？请只查看原来的30秒成片，不要重新生成，不要新建。')
 assert.equal((await h.run(show)).delivery,'offered')
 assert.equal(h.notes.at(-1).auto,undefined)
 h.say('不要预览，不要新建视频稿')
 await assert.rejects(h.run(show))
 h.say('只看视频，不要重新生成')
 assert.equal((await h.run(show)).delivery,'offered')
 assert.equal(h.notes.at(-1).auto,undefined)
 writeFileSync(h.path,'corrupt')
 await assert.rejects(h.run(show))
 assert.equal((await h.run({...show,action:'status'})).state,'unavailable')
})

test('code recipe limits and revision are persisted without accepting scripts',async t=>{
 const h=harness(t)
 h.say('生成代码动画')
 const result=await h.run(plan)
 assert.equal(result.duration,30)
 assert.equal(result.frames,720)
 assert.equal(result.shots[0].prompt,shot.prompt)
 for(const shots of [Array(7).fill(shot),[{...shot,seconds:6}],[{...shot,script:'bad'}]])
  await assert.rejects(h.run({...plan,shots}))
 const edit={action:'revise',id:result.id,version:1,position:2,shot:{...shot,prompt:'动态信号'}}
 assert.equal((await h.run(edit)).version,2)
 await assert.rejects(h.run(edit))
})

test('hybrid binds the selected ready source in this session, rejects paths and changes',async t=>{
 const h=harness(t)
 const mix={...plan,engine:'hybrid',sourceJob:h.source.job}
 h.say('生成代码动画')
 await assert.rejects(h.run(mix))
 h.say('用片号 01234567 的原片混合生成视频')
 if(h.source.file.slice(10,18)!=='01234567')await assert.rejects(h.run(mix))
 h.say('使用片号 '+h.source.file.slice(10,18)+' 的 Wan 原片混合制作视频')
 await assert.rejects(h.run({...mix,sourceJob:h.path}))
 await assert.rejects(h.run({...mix,source:h.path}))
 const result=await h.run(mix)
 assert.equal(result.sourceJob,h.source.job)
 assert.equal(result.duration,30)
 assert.equal(result.frames,720)
 const edit=await h.run({action:'revise',id:result.id,version:1,position:2,shot:{...shot,prompt:'信号'}})
 assert.equal(edit.sourceJob,h.source.job)
 h.session.id='away'
 await assert.rejects(h.run(mix))
 h.session.id='here'
 writeFileSync(h.path,'damaged')
 await assert.rejects(h.run(mix))
 await assert.rejects(h.run({action:'render',id:edit.id,version:2}),/原片/)
})

test('studio channel only accepts auto with a job and never for a sample',()=>{
 const owner=Object.assign(new EventEmitter(),{mainFrame:{},getURL:()=> 'dsh-app://app/',isDestroyed:()=>false})
 const child=Object.assign(new EventEmitter(),{connected:true,send:()=>{}})
 const channel=new StudioChannel(()=>owner)
 const send=channel.attach(child,{stopping:()=>false})
 let accepted=0
 owner.send=(_,v)=>{accepted++;channel.reply(owner,v.requestId,{ok:true,message:'received'})}
 const base={area:'media',action:'motion',id:'current',revision:randomUUID(),mediaId:'MediaDesk-'+randomUUID()+'.mp4',title:'测试'}
 const emit=args=>send({type:'mediadesk-studio:request',request:{args,sessionId:'here',expiresAt:Date.now()+5000,requestId:randomUUID()}})
 const auto={...base,auto:true,job:randomUUID()}
 emit(auto)
 assert.equal(accepted,1)
 for(const bad of [{...auto,sample:1},{...base,auto:true},{...auto,job:'bad'},{...auto,auto:'true'},{...auto,path:'/etc/passwd'}])emit(bad)
 assert.equal(accepted,1)
 emit({...base,sample:1})
 assert.equal(accepted,2)
})

test('an earlier rendered version stays addressable after revising a shot',async t=>{
 const h=harness(t)
 const original={id:h.source.id,version:1}
 h.say('修改第一个镜头')
 await h.run({action:'revise',...original,position:1,shot:{...shot,prompt:'起点'}})
 await assert.rejects(h.run({action:'revise',...original,position:1,shot}))
 h.say('打开旧视频')
 assert.equal((await h.run({action:'show',...original})).file,h.source.file)
 assert.equal(h.notes.at(-1).auto,undefined)
 h.say('打开片号 '+(h.source.file.slice(10,18)==='01234567'?'12345678':'01234567')+' 的视频')
 await assert.rejects(h.run({action:'show',...original}))
 h.say('截取视频片号 '+h.source.file.slice(10,18)+' 第 0 帧到第 48 帧')
 const clip=await h.run({action:'trim',...original,inFrame:0,outFrame:48})
 assert.equal(clip.frames,48)
 assert.equal(clip.ranges[0].job,h.source.job)
})

test('a signed-out foreground ticket is never replaced on progress conflict',async t=>{
 const h=harness(t)
 h.options.progress=()=>{throw Error('[conflict] closed')}
 const result=await h.deliver()
 assert.equal(result.delivery,'project')
 assert.equal(h.notes.filter(n=>n.action==='get').length,1)
 assert.equal(h.notes.filter(n=>n.action==='motion').length,0)
})

test('explicitly choosing the only Wan original works, a typed file path does not',async t=>{
 const h=harness(t)
 h.say('使用本会话唯一的 Wan 原片混合制作视频')
 const mixed=await h.run({...plan,engine:'hybrid',sourceJob:h.source.job})
 assert.equal(mixed.sourceJob,h.source.job)
 h.say('使用 /tmp/untrusted.mp4 的 Wan 原片混合制作视频')
 await assert.rejects(h.run({...plan,engine:'hybrid',sourceJob:h.source.job}))
})
