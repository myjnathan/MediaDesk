// Run from repo root with Node 24. Synthetic fixtures, no credentials or remote destinations.
// Diagnostic only. The state of a title-only match cannot establish platform delivery.
import fs from 'node:fs'
import os from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {runInNewContext} from 'node:vm'
import {saveXhsDraft} from '../../apps/desktop/src/main/xhs-draft.ts'
import {SqliteStorageDriver} from '../../packages/core/src/storage/sqlite-storage-driver.ts'
import {StoryCheckpointStore} from '../../apps/desktop/src/main/story-checkpoint.ts'
import {StdioMcpTransport} from '../../packages/core/src/mcp-client/stdio-transport.ts'
const file=fileURLToPath(import.meta.url)
if(process.argv[2]==='--transport' && process.env.MD_SYNTHETIC==='fixture'){
 const script=`process.stdin.once('data',d=>{
   const result={inherited:process.env.MD_SYNTHETIC==='fixture',configured:process.env.ALLOWED==='ok'}
   console.log(JSON.stringify({jsonrpc:'2.0',id:JSON.parse(d).id,result}))
 })`
 const transport=new StdioMcpTransport({
   id:'fixture',command:process.execPath,args:['-e',script],env:{ALLOWED:'ok'}
 },{token:null},{requestTimeoutMs:3000})
 try{console.log(JSON.stringify(await transport.request('test')))}finally{transport.close()}
 process.exit(0)
}
if (process.argv[2]==='--worker' && process.env.MD_TEST_WORKER==='fixture') {
 const db=new SqliteStorageDriver({rootDir:process.cwd()})
 for(let i=1;i<=100;i++)await db.writeJson('works/current.json',{i,title:'合成样稿'+i})
 await db.writeJson('jobs/fixture.json',{id:'job',state:'unknown',allowResubmit:false})
 const cp=new StoryCheckpointStore()
 cp.markUnknown('job')
 if(cp.peek('job')?.lastCallStatus!=='unknown')throw Error('checkpoint')
 process.kill(process.pid,'SIGKILL')
}
const root=fs.mkdtempSync(join(os.tmpdir(),'md-p69-fixture-'))
process.on('exit',()=>fs.rmSync(root,{recursive:true,force:true}))
const sha=s=>createHash('sha256').update(s).digest('hex')
const target={build:'current',id:'r1',title:'同题',media:['a','b']}
const key=sha([sha('id:fixture'),'v2','images'].join('|'))
const journal=root+'/.xhs-'+key+'.json'
for(const [label,rec] of Object.entries({match:target,old:{...target,id:'r0',media:['a']},reordered:{...target,media:['b','a']},missing:null,stale:{...target,build:'past'}})){
 const expected={match:'verified',old:'reject',reordered:'reject',missing:'pending',stale:'pending'}[label]
 // This comparison requires metadata that is deliberately absent in the simulated page.
 const verdict=!rec || rec.build!==target.build ? 'pending' :
   rec.id===target.id && JSON.stringify(rec.media)===JSON.stringify(target.media) ? 'verified':'reject'
 assert.equal(verdict,expected)
 fs.writeFileSync(journal,JSON.stringify({state:'saving',version:'v2',format:'images'}))
 const rows=['草稿箱(1)','草稿箱','图文笔记(1)',...(rec?[rec.title]:[])].map(innerText=>({innerText,click(){},getClientRects:()=>[1]}))
 const location={origin:'https://creator.xiaohongshu.com'}
 const win={isDestroyed:()=>false,currentUrl:()=>location.origin,evaluate:code=>runInNewContext(code,{location,document:{querySelectorAll:()=>rows,body:{innerText:'图文笔记 保存于'}},getComputedStyle:()=>({visibility:'visible'}),setTimeout:fn=>fn(),fetch:async()=>({json:async()=>({data:{id:'fixture'}})})})}
 try{await saveXhsDraft(async()=>win,root,{title:target.title,version:'v2'},'images')}catch(e){if(!e.message.includes('暂未核实'))throw e}
 console.log('T0',label,expected,JSON.parse(fs.readFileSync(journal)).state)
}
const child=spawnSync(process.execPath,[file,'--worker'],{cwd:root,env:{MD_TEST_WORKER:'fixture'}})
if(child.signal!=='SIGKILL')throw Error(String(child.stderr))
const db=new SqliteStorageDriver({rootDir:root})
const work=await db.readJson('works/current.json')
assert.equal(work.i,100)
console.log('T2',work)
const durable=await db.readJson('jobs/fixture.json')
assert.deepEqual(durable,{id:'job',state:'unknown',allowResubmit:false})
console.log('T3 durable',durable)
db.close()
console.log('T3',new StoryCheckpointStore().peek('job'))
// Never pass the real parent environment to the test tool.
const isolated=spawnSync(process.execPath,[file,'--transport'],{
 cwd:root,env:{MD_SYNTHETIC:'fixture'},encoding:'utf8',timeout:6000
})
assert.equal(isolated.status,0,isolated.stderr)
const result=JSON.parse(isolated.stdout)
assert.equal(result.configured,true)
console.log('T4',result)
