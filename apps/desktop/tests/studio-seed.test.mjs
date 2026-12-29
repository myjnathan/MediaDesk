import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StudioChannel } from '../src/studio-channel.ts'
import { DESKTOP_IPC } from '../src/ipc.ts'

const cards = ['谁在操作？\n医生通过手柄发出指令。','看见与操作\n镜头提供手术视野。']
const args = { area:'projects',action:'create',projectName:'腔镜手术机器人',channel:'小红书',title:'谁在操作？',body:'测试首稿',cards }
test('approved project carries declarative cards, never source file paths or renderer replacement data', () => {
  const owner = Object.assign(new EventEmitter(), { mainFrame:{}, getURL:()=> 'dsh-app://app/',isDestroyed:()=>false,
    send(topic,value){ this.emit(topic,value) } })
  const child = Object.assign(new EventEmitter(),{connected:true,send:()=>{}})
  const channel = new StudioChannel(()=>owner)
  const deliver = channel.attach(child,{stopping:()=>false})
  let requests=0
  owner.on(DESKTOP_IPC.studioRequest,()=>requests++)
  for (const extra of [{images:['a.png']},{cards:[]},{cards:['bad']},{cards:Array(13).fill(cards[0])},{cards:[' \n ']},{title:undefined},{}]) {
    const requestId=randomUUID()
    deliver({type:'mediadesk-studio:request',request:{requestId,sessionId:'a',expiresAt:Date.now()+7000,args:{...args,...extra}}})
    let created
    channel.reply(owner,requestId,{ok:true,message:'ok',data:{cards:['forged']}},async item=>{created=item})
    if(Object.keys(extra).length) assert.equal(created,undefined)
    else assert.deepEqual(created?.draft.cards,cards)
  }
  assert.equal(requests,1)
})
test('only complete ordered copies can acknowledge a new project, retries are idempotent', async t=>{
  const { ProjectSeed }=await import('../src/studio-channel.ts')
  const folder=await mkdtemp(join(tmpdir(),'seed-'))
  t.after(()=>rm(folder,{recursive:true,force:true}))
  const seed=new ProjectSeed(args)
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
  assert.equal(seed.matches([]),false)
  assert.equal((await seed.save(folder,1,bytes)).ok,false)
  assert.equal((await seed.save(folder,0,new Uint8Array(40))).ok,false)
  const a=await seed.save(folder,0,bytes)
  assert(a.ok && a.file)
  assert.deepEqual(await seed.save(folder,0,bytes),a)
  assert(!seed.matches([a.file]))
  const b=await seed.save(folder,1,bytes)
  assert(b.ok && b.file)
  assert(!seed.matches([b.file,a.file]))
  assert(seed.matches([a.file,b.file]))
  seed.mounted(true,[b.file,a.file])
  assert.equal(seed.accepted,false)
  seed.mounted(true,[a.file,b.file])
  assert.equal(seed.accepted,true)
  assert.equal((await seed.save(folder,2,bytes)).ok,false)
  assert.equal((await readdir(folder)).length,2)
})

test('a startup timeout retains the approved first draft for the same project until its next mount', async () => {
  const { ProjectSeed } = await import('../src/studio-channel.ts')
  const { ProjectWindows, waitForProject } = await import('../src/studio-windows.ts')
  const seed = new ProjectSeed(args)
  const pending = new Map([['new',seed]])
  let attempts=0
  const windows=new ProjectWindows('old',{},async id=>{
    if(!attempts++) await waitForProject(new Promise(()=>{}),5)
    assert.equal(pending.get(id),seed)
    seed.mounted(false,[])
    pending.delete(id)
    return {}
  },()=>{})
  await assert.rejects(windows.select('new'),/超时/)
  assert.equal(windows.current,'old')
  assert.equal(seed.accepted,false)
  assert.equal(await windows.select('new'),true)
  assert.equal(windows.current,'new')
  assert.equal(seed.accepted,false)
  assert.equal(pending.size,0)
})

test('rendered cards release the model once, but only an unexpired author action can create', async()=>{
  const owner=Object.assign(new EventEmitter(),{mainFrame:{},getURL:()=> 'dsh-app://app/',isDestroyed:()=>false,send(){}})
  const replies=[]
  const child=Object.assign(new EventEmitter(),{connected:true,send:r=>replies.push(r.result)})
  const channel=new StudioChannel(()=>owner)
  const deliver=channel.attach(child,{stopping:()=>false})
  const created=[]
  const create=async item=>{created.push(item);return {ok:true,message:'done'}}
  for(const decision of ['cancel','approve','disconnect']){
    const id=randomUUID()
    deliver({type:'mediadesk-studio:request',request:{requestId:id,sessionId:'a',expiresAt:Date.now()+3000,args}})
    const show={ok:false,code:'project_review_ready',message:'ready'}
    const count=replies.length
    await channel.reply(owner,id,show,create)
    await channel.reply(owner,id,show,create)
    assert.equal(replies.length,count+1)
    assert.equal(replies.at(-1).data?.status,'awaiting_author')
    assert.equal(replies.at(-1).data.cardCount,2)
    if(decision==='disconnect')child.emit('disconnect')
    await channel.reply(owner,id,{ok:decision!=='cancel',message:'choice'},create)
    await channel.reply(owner,id,{ok:true,message:'duplicate'},create)
    assert.equal(created.length,decision==='cancel'?0:1)
    assert.equal(replies.length,count+1)
  }
})
