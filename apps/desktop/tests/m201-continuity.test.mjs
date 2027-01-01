/** Offline Studio → specialist and platform requests, scoped to synthetic author data. */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { registerDirector } from '../scripts/director/director.mjs'
import { parseHandoff } from '../src/studio-platforms.ts'
import { editorPrompt, videoFeedback, videoTarget } from '../../../packages/client/ui-layout/src/client/EditorHandoff.ts'
import * as delivery from '../../../packages/client/ui-layout/src/client/motion-delivery.ts'

const fields = { copy:'摄影副本', a:'A.mp4', b:'B.mp4', srt:'Lake.srt', caption:'' }
const source = { session:'photo', cwd:'/project-a', id:'one', base:'one', version:3, channel:'小红书',
  title:'留白', body:'看船头', tags:'#摄影', entries:[], works:[], removed:[] }

test('the specialist accepts a two-caption file without an invented B caption', async t => {
  const prompt = editorPrompt('create', fields)
  assert.match(prompt, /「A\.mp4」.*「B\.mp4」.*「Lake\.srt」/u)
  assert.match(prompt, /两条字幕/u)
  assert.equal(editorPrompt('create',{...fields,srt:'../Lake.srt',caption:'看船头'}),'')
  assert.equal(editorPrompt('create',{...fields,srt:'Lake.srt.bak',caption:'看船头'}),'')
  const tools = new Map()
  let reads = 0
  registerDirector({on:(_,dispose)=>t.after(dispose),tools:{
    register:tool=>tools.set(tool.name,tool), execute:()=>assert.fail('no editor input'),
  }},{ defineTool:v=>v, ToolArgsError:Error, textOf:String, mediaInput:rows=>rows[0],
    requestStudio:async (_sid,args)=>{
      assert.equal(args.action,'get')
      reads++
      return JSON.stringify({ok:false})
    } })
  for (const args of [{action:'create',copy:fields.copy,a:fields.a,b:fields.b,srt:fields.srt},
    {action:'inspect'},{action:'show',version:3},{action:'takeover'},{action:'undo',version:3}]) {
    const content = editorPrompt(args.action,fields)
    const session = {id:source.session,snapshotEvents:()=>[turn]}
    const turn = {seq:1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content}}
    const result = JSON.parse(await tools.get('alca_jianying').execute(args,
      {agent:{session},signal:AbortSignal.timeout(1000)}))
    assert.equal(result.checkpoint,'studio')
  }
  assert.equal(reads,5)
})

test('finding an export requests one bounded inspection before showing it, without another export', () => {
  const prompt = editorPrompt('show',fields)
  assert.match(prompt,/inspect.*原请求.*show/u)
  assert.doesNotMatch(prompt,/\bexport\b/u)
  assert.match(editorPrompt('export',fields),/pendingExport.*inspect/u)
  assert.match(editorPrompt('caption',{...fields,caption:'看船头'}),/inspect.*冲突.*B.*看船头/u)
})

test('same-name projects, input focus and stale deliveries stay separate', () => {
  const job = randomUUID()
  const target = {...source,revision:randomUUID()}
  const args = {area:'media',action:'motion',id:target.id,revision:target.revision,
    mediaId:'MediaDesk-'+job+'.mp4',auto:true,job,title:fields.copy}
  const {note} = delivery.planEditorDelivery(args,target)
  const restored = JSON.parse(JSON.stringify({...target,entries:[note]}))
  assert.equal(delivery.planEditorDelivery(args,restored).kind,'existing')
  assert.deepEqual(delivery.editorOffers({...restored,cwd:'/project-b'}),[])
  assert.equal(delivery.currentEditorVideo(note,{...restored,cwd:'/project-b'}),false)
  assert.equal(delivery.planEditorDelivery(args,{...restored,body:'手改',revision:randomUUID()}).kind,'conflict')
  assert.equal(delivery.deferEditorPreview({matches:()=>false},true),true)
  const video = parseHandoff({op:'compose',...videoTarget(note.id,{...note,version:1})})
  assert.deepEqual(video.files,[args.mediaId])
  assert.equal(video.body,'看船头\n\n#摄影')
  assert.equal(video.platform,'douyin')
  for (const kind of ['manual','waiting','stale','opened']) {
    assert.match(videoFeedback({kind}).message,/待核对|重新核对/u)
  }
})

test('a pending ticket survives restarting on the same draft only', () => {
  const store = new Map()
  const storage = {getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)}
  const draft = {...source,draftRevision:randomUUID()}
  const read = data => delivery.editorTicket(storage,data,randomUUID())
  const original = read(draft)
  assert.match(original,/^[a-f0-9-]{36}$/u)
  for (const change of [{session:'other'},{cwd:'/project-b'},{id:'different'}]) {
    assert.notEqual(read({...draft,...change}),original)
  }
  assert.equal(read(JSON.parse(JSON.stringify(draft))),original)
  const changed = read({...draft,draftRevision:randomUUID()})
  assert.notEqual(changed,original)
  assert.notEqual(read({...draft,version:4}),changed)
  assert.ok(!JSON.stringify([...store]).includes(source.body))
})

test('only the original movie is read and retries end on success, exhaustion or navigation', async () => {
  const file = 'MediaDesk-'+randomUUID()+'.mp4'
  for (const result of ['ready','pending','cancelled']) {
    const controller = new AbortController()
    const reads = []
    const clip = await delivery.readEditorMovie(file, async name => {
      reads.push(name)
      if (result==='ready' && reads.length===2) return new Blob(['clip'])
      if (result==='cancelled') controller.abort()
      throw new Error('not readable yet')
    },controller.signal)
    assert.equal(clip?.size,result==='ready' ? 4 : undefined)
    const count = {ready:2,pending:3,cancelled:1}[result]
    assert.deepEqual(reads,Array(count).fill(file))
  }
})

test('undo is limited to an untouched staged sibling and preserves earlier exports', () => {
  const target = {...source,revision:randomUUID()}
  const append = state => {
    const job = randomUUID()
    return delivery.planEditorDelivery({area:'media',action:'motion',id:source.id,revision:target.revision,
      mediaId:'MediaDesk-'+job+'.mp4',auto:true,job,title:fields.copy},state).note
  }
  const first = append(target)
  const second = append({...target,entries:[first]})
  const state = {...target,entries:[first,second]}
  assert.equal(delivery.undoableExport(state,second.id)?.id,second.id)
  assert.equal(delivery.undoableExport(state,first.id),undefined)
  for (const change of [{body:'作者手改'},{title:'新标题'},{media:[]},{tags:'#手改'}]) {
    assert.equal(delivery.undoableExport({...state,entries:[first,{...second,...change}]},second.id),undefined)
  }
  const undone = {...state,entries:[first],removed:[second]}
  assert.equal(delivery.undoableExport(undone,first.id),undefined)
  assert.equal(delivery.editorOffers(undone)[0].id,first.id)
})

test('preparation follows one saved video edition while unrelated Red edits remain independent', () => {
  const job = randomUUID()
  const data = {...source,revision:randomUUID()}
  const { note } = delivery.planEditorDelivery({area:'media',action:'motion',id:data.id,revision:data.revision,
    mediaId:'MediaDesk-'+job+'.mp4',auto:true,job,title:fields.copy},data)
  const video = {id:job,channel:'抖音',editorDelivery:note.editorDelivery,revisions:[{...note,version:1}]}
  const latest = {...data,id:job,works:[video],entries:[{...source,body:'小红书新文案'}]}
  assert.equal(delivery.canPrepareVideo(video,latest),true)
  for (const change of [{body:'手改'},{version:2},{media:[]},{media:['MediaDesk-'+randomUUID()+'.mp4']}]) {
    const work = {...video,revisions:[{...video.revisions[0],...change}]}
    assert.equal(delivery.canPrepareVideo(video,{...latest,works:[work]}),false)
  }
  assert.equal(delivery.canPrepareVideo(video,{...latest,entries:[{...note,body:'正在输入'}]}),false)
  assert.equal(delivery.canPrepareVideo(video,{...latest,id:'other'}),false)
  assert.equal(delivery.canPrepareVideo(video,{...latest,session:'other'}),false)
  assert.match(videoFeedback({kind:'manual',message:'官网原生话题待核对'}).message,/原生话题待核对/u)
  assert.match(videoFeedback({kind:'stale',message:'官网账号变化，勿重复上传'}).message,/勿重复上传/u)
})

test('keyboard selection and a composer with a real value never yield to an export', () => {
  const selector = {matches:query=>query.includes('select')}
  const editing = {matches:()=>true,textContent:'',value:'输入尚未完成'}
  assert.equal(delivery.deferEditorPreview(selector),true)
  assert.equal(delivery.deferEditorPreview(editing),true)
  assert.equal(delivery.deferEditorPreview(null,true),true)
})

test('a read-only recovery request cannot authorize a second export', async t => {
  const tools = new Map()
  registerDirector({on:(_,dispose)=>t.after(dispose),tools:{register:tool=>tools.set(tool.name,tool),
    execute:()=>assert.fail('no external commands')}},{defineTool:v=>v,ToolArgsError:Error,textOf:String,
    mediaInput:events=>events[0],requestStudio:async ()=>JSON.stringify({ok:false})})
  for (const action of ['show','inspect','status']) {
    const turn = {seq:1,time:Date.now(),type:'user/message',data:{source:{kind:'user'},content:editorPrompt(action,fields)}}
    const session = {id:source.session,snapshotEvents:()=>[turn]}
    await assert.rejects(tools.get('alca_jianying').execute({action:'export',version:1},
      {agent:{session},signal:AbortSignal.timeout(1000)}),/作者本轮委托/u)
  }
})

test('reopened Studio journal keeps the four-page selection through one video delivery and undo', async () => {
  const { registerHooks } = await import('node:module')
  const hooks = registerHooks({resolve(name,context,next) {
    if (name === '@deepseek-ai/dsh-util-crypto') {
      return next(new URL('../../../packages/util/crypto/src/index.ts',import.meta.url).href,context)
    }
    return next(name,context)
  }})
  const { readJournal,writeJournal } = await import('../../../packages/client/ui-layout/src/client/draft-journal.ts')
    .finally(()=>hooks.deregister())
  const project = new Map()
  const storage = {getItem:key=>project.get(key)??null,setItem:(key,value)=>project.set(key,value)}
  const red = {id:source.id,base:source.base,version:source.version,kind:'current',channel:source.channel,
    title:source.title,body:'手动保留',tags:source.tags,media:Array.from({length:4},()=> 'MediaDesk-'+randomUUID()+'.png')}
  const original = writeJournal(storage,readJournal(storage),[red],red.id,{one:2})
  const ticket = journal => delivery.editorTicket(storage,{...source,draftRevision:journal.revision},randomUUID())
  const job = randomUUID()
  const args = {area:'media',action:'motion',id:red.id,revision:ticket(original),
    title:fields.copy,job,auto:true,mediaId:'MediaDesk-'+job+'.mp4'}
  const reopened = readJournal(storage)
  const target = {...source,...red,entries:reopened.entries,revision:ticket(reopened)}
  const {note} = delivery.planEditorDelivery(args,target)
  assert.equal(note.body,red.body)
  writeJournal(storage,reopened,[red,note],red.id,reopened.positions)
  const delivered = readJournal(storage)
  const state = {...target,entries:delivered.entries,revision:ticket(delivered)}
  assert.equal(delivery.planEditorDelivery({...args,revision:state.revision},state).kind,'existing')
  const removed = delivery.undoableExport(state,job)
  writeJournal(storage,delivered,[red],delivered.active,delivered.positions,[removed])
  const restored = readJournal(storage)
  assert.equal(restored.active,red.id)
  assert.equal(restored.positions.one,2)
  assert.deepEqual(restored.entries,[red])
  assert.equal(restored.removed[0].id,job)
  const album = parseHandoff({op:'compose',platform:'red',workId:red.id,version:red.version,
    title:red.title,body:red.body+'\n\n'+red.tags,files:red.media})
  assert.deepEqual(album.files,red.media)
  assert.equal(album.body,'手动保留\n\n#摄影')
  assert.equal(delivery.planEditorDelivery(args,{...target,...restored,revision:ticket(restored)}).kind,'conflict')
})
