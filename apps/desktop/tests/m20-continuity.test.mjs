/** Exercise the registered specialist against synthetic project data, without a desktop or network. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { registerDirector } from '../scripts/director/director.mjs'
import { destination, parseHandoff } from '../src/studio-platforms.ts'
import { editorPrompt, videoTarget } from '../../../packages/client/ui-layout/src/client/EditorHandoff.ts'
import { planEditorDelivery } from '../../../packages/client/ui-layout/src/client/motion-delivery.ts'

// Resolve the workspace crypto source in a clean candidate without installed package links.
const hooks=registerHooks({resolve(name,context,next){
  if(name==='@deepseek-ai/dsh-util-crypto')return next(new URL('../../../packages/util/crypto/src/index.ts',import.meta.url).href,context)
  return next(name,context)
}})
const {readJournal,writeJournal}=await import('../../../packages/client/ui-layout/src/client/draft-journal.ts')
hooks.deregister()

test('the specialist rechecks a bound export, offers it once after restart and cannot switch sessions',async t=>{
  const root=mkdtempSync(join(import.meta.dirname,'../../../packages/client/ui-layout/tests/m20-session-'))
  const home=join(root,'harness')
  const folder=join(root,'Studio','Exports')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(home)
  mkdirSync(folder,{recursive:true})
  const tools=new Map()
  const request={copy:'摄影副本',a:'A.mp4',b:'B.mp4',caption:'看船头'}
  const target={session:'session',id:'one',base:'one',revision:randomUUID(),version:2,
    title:'留白',body:'看水面',tags:'#摄影',entries:[],works:[],removed:[]}
  let author, offered
  const session={id:target.session,snapshotEvents:()=>[author]}
  registerDirector({on:(_,dispose)=>t.after(dispose),tools:{register:tool=>tools.set(tool.name,tool),
    execute:()=>assert.fail('no external action expected')}},{
    defineTool:v=>v,home,ToolArgsError:Error,textOf:String,mediaInput:rows=>rows[0],
    requestStudio:async (sid,args)=>{
      assert.equal(sid,session.id)
      if(args.action==='get')return JSON.stringify({ok:true,data:{status:'ready',id:target.id,draftKey:target.revision}})
      offered=planEditorDelivery(args,target)
      return JSON.stringify({ok:offered?.kind==='existing',data:{status:'offered'}})
    },
  })
  async function run(action,extra={}){
    author={seq:1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content:editorPrompt(action,request)}}
    return JSON.parse(await tools.get('alca_jianying').execute({action,...extra},{agent:{session},signal:AbortSignal.timeout(3000)}))
  }
  assert.equal((await run('status')).checkpoint,'locate')
  const id=randomUUID(), file='MediaDesk-'+id+'.mp4'
  const bytes=Buffer.from('synthetic readback only')
  const hash=createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(folder,file),bytes)
  const job={...request,version:2,state:'exported',timeline:{aSeconds:7,bSeconds:10,caption:'作者手改'},
    preview:{id,file,version:2,hash,offered:true,revision:target.revision}}
  const db=new DatabaseSync(join(home,'.alca-jianying.db'))
  db.prepare('INSERT INTO edits VALUES (?,?,?,?,?)').run(session.id,target.id,request.copy,randomUUID(),JSON.stringify(job))
  db.close()
  const {note}=planEditorDelivery({area:'media',action:'motion',id:target.id,revision:target.revision,
    title:request.copy,mediaId:file,auto:true,job:id},target)
  const red={id:target.id,base:target.base,title:target.title,body:target.body,tags:target.tags,version:target.version,
    kind:'current',channel:'小红书',media:Array.from({length:4},()=> 'MediaDesk-'+randomUUID()+'.png')}
  const storage={getItem(){return this.raw ?? null},setItem(_key,value){this.raw=value}}
  const active=writeJournal(storage,readJournal(storage),[red],red.id,{one:3})
  writeJournal(storage,active,[red,note],active.active,active.positions)
  const restored=readJournal(storage)
  assert.equal(restored.active,red.id)
  assert.equal(restored.positions.one,3)
  target.entries=restored.entries
  const album=parseHandoff({op:'compose',platform:'red',workId:red.id,version:red.version,
    title:red.title,body:red.body+'\n\n'+red.tags,files:red.media})
  assert.equal(new URL(destination(album)).searchParams.get('target'),'image')
  assert.deepEqual(album.files,red.media)
  assert.equal((await run('show',{version:2})).delivery,'offered')
  assert.equal(offered.kind,'existing')
  const video=parseHandoff({op:'compose',...videoTarget(note.id,{...note,version:1})})
  assert.equal(video.platform,'douyin')
  assert.deepEqual(video.files,[file])
  assert.equal(video.body,'看水面\n\n#摄影')
  assert.equal(new URL(destination(video)).search,'')
  assert.equal((await run('takeover')).state,'cancelled')
  await assert.rejects(run('caption',{version:1,caption:'留白'}),/作者本轮委托/)
  const conflict=await run('caption',{version:1,caption:request.caption})
  assert.equal(conflict.state,'conflict')
  assert.equal(conflict.timeline.caption,'作者手改')
  assert.equal(conflict.candidate,'看船头')
  session.id='other'
  assert.equal((await run('status')).checkpoint,'locate')
  session.id=target.session
  offered=undefined
  writeFileSync(join(folder,file),'changed')
  assert.equal((await run('show',{version:2})).checkpoint,'preview')
  assert.equal(offered,undefined)
  assert.equal(target.entries.length,2)
  assert.deepEqual(readJournal(storage).entries[0],red)
})

test('author drafts reach the studio guard before any editor input when the work cannot be located',async t=>{
  const tools=new Map(), calls=[]
  const session={id:'one',snapshotEvents:()=>[author]}
  let author
  registerDirector({on:(_,dispose)=>t.after(dispose),tools:{register:tool=>tools.set(tool.name,tool),
    execute:()=>calls.push('unexpected input')}},{
    defineTool:v=>v,ToolArgsError:Error,textOf:String,mediaInput:rows=>rows[0],
    requestStudio:async (_sid,args)=>{calls.push(args.action);return JSON.stringify({ok:false})},
  })
  const fields={copy:'湖面副本',a:'早上 A.mp4',b:'晚间 B.mp4',caption:'留白'}
  const commands={create:fields,status:{},inspect:{},caption:{version:2,caption:fields.caption},
    undo:{version:2},export:{version:2},show:{version:2},takeover:{}}
  for(const [action,extra] of Object.entries(commands)){
    author={seq:1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content:editorPrompt(action,fields)}}
    const result=JSON.parse(await tools.get('alca_jianying').execute({action,...extra},
      {agent:{session},signal:AbortSignal.timeout(3000)}))
    assert.equal(result.state,'stopped',action)
    assert.equal(result.checkpoint,'studio',action)
  }
  assert.deepEqual(calls,Object.keys(commands).map(()=> 'get'))
})

test('Jianying instructions target the editor even after working on a local post',async()=>{
  const {studioTask}=await import('../../../packages/computer-use/cua/src/studio-routing.ts')
  const route=(...entries)=>studioTask({session:{deriveMessages:()=>entries.map(text=>({role:'user',source:{kind:'user'},content:[{type:'text',text}]}))}})
  const initial='请在我的工作室填入标题'
  assert.equal(route(initial),true)
  assert.equal(route(initial,'请在右侧预览中修改正文'),true)
  for(const op of ['create','caption','inspect','undo','export']){
    const cmd=editorPrompt(op,{copy:'摄影副本',a:'A.mp4',b:'B.mp4',caption:'看船头'})
    assert.equal(route(initial,cmd),false,op)
  }
})
