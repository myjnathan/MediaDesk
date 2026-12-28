import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const script = name => new URL('../src/'+name,import.meta.url)
test('opening a project never launches another copy of the desktop application',async()=>{
 const registry=await readFile(script('studio-projects.ts'),'utf8')
 assert.equal(/spawn\s*\(|--user-data-dir|process\.execPath/.test(registry),false)
})
test('concurrent clicks do not open a project twice, and a failed tab leaves the first active',async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 const calls=[]
 const pool=new ProjectWindows('root',{name:'root'},async id=>{calls.push(id);if(id==='broken')throw Error();return {name:id}},(_old,next)=>calls.push('show '+next.name))
 const one=pool.select('two')
 const two=pool.select('three')
 await Promise.all([one,two])
 assert.equal(pool.current,'three')
 await pool.select('root')
 await assert.rejects(pool.select('broken'))
 assert.equal(pool.current,'root')
 await pool.select('two')
 assert.equal(pool.active.name,'two')
 assert.deepEqual(calls,['two','three','show three','show root','broken','show two'])
})
test('session inspection includes hidden projects and quit awaits in-flight opens', async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 let finish
 const pool=new ProjectWindows('root',{name:'root'},id=>new Promise(resolve=>{finish=()=>resolve({name:id})}),()=>assert.fail())
 const switching=pool.select('next')
 const stop=pool.drain()
 finish()
 await assert.rejects(switching)
 const closed=await stop
 assert.deepEqual(closed.map(x=>x.name),['root','next'])
 await assert.rejects(pool.select('root'))
})

test('project switching never allocates another top-level window or unloads the document', async()=>{
 const main=await readFile(script('main.ts'),'utf8')
 const switcher=main.slice(main.indexOf('projectWindows = new ProjectWindows'),main.indexOf('if (typeof manifest',main.indexOf('projectWindows = new ProjectWindows')))
 assert.equal(/createMainWindow\(|\.window\.hide\(|\.window\.show\(/.test(switcher),false)
 assert.match(switcher,/WebContentsView/)
})
test('project approval exposes a direct native action and does not require desktop control',async()=>{
 const native=await readFile(script('../scripts/mediadesk-studio.mjs'),'utf8')
 assert.ok(native.includes("'projects'") && native.includes('projectName'))
 const rules=await readFile(script('../scripts/muse-profile.ts'),'utf8')
 assert.ok(rules.includes('area=projects') && rules.includes('先和作者'))
})
test('a cold project loads local assets in parallel but gates its own connection and mounting', async()=>{
 const main=await readFile(script('main.ts'),'utf8')
 const open=main.slice(main.indexOf('projectWindows = new ProjectWindows'),main.indexOf('return pane\n      } catch',main.indexOf('projectWindows = new ProjectWindows')))
 assert.ok(!open.includes('await host.start()'))
 assert.ok(open.includes('Promise.all([starting, contents.loadURL(applicationUrl), mounted.promise])'))
 const boot=main.slice(main.indexOf('ipcMain.handle(DESKTOP_IPC.boot,'),main.indexOf('ipcMain.handle(DESKTOP_IPC.bootFailed,'))
 assert.ok(boot.includes('await pane.starting'))
 assert.ok(boot.includes('panes.get(event.sender) !== pane'))
 assert.ok(main.includes("if (op === 'active')") && main.includes('pane.contents === foreground()'))
})

test('the latest selection wins across out-of-order opens, duplicate clicks and return to the source',async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 const b=Promise.withResolvers(),c=Promise.withResolvers()
 const opened=[],shown=[]
 const pool=new ProjectWindows('A','A',id=>{
   opened.push(id)
   return id==='B'?b.promise:c.promise
 },(_,target)=>shown.push(target))
 const first=pool.select('B')
 const second=pool.select('B')
 const third=pool.select('C')
 assert.deepEqual(opened,['B','C'])
 c.resolve('C')
 await third
 b.resolve('B')
 await Promise.all([first,second])
 assert.deepEqual(shown,['C'])
 await pool.select('B')
 assert.deepEqual(shown,['C','B'])
 assert.deepEqual(opened,['B','C'])
})

test('return to the active project cancels a cold switch, and a failed retry does not revive it', async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 const b=Promise.withResolvers()
 const shown=[]
 let attempts=0
 const pool=new ProjectWindows('A','A',async id=>{
   if(id==='B')return b.promise
   if(!attempts++)throw Error('unavailable')
   return id
 },(_,target)=>shown.push(target))
 const open=pool.select('B')
 await pool.select('A')
 b.resolve('B')
 await open
 assert.deepEqual(shown,[])
 await assert.rejects(pool.select('C'),/unavailable/)
 assert.equal(pool.current,'A')
 await pool.select('C')
 assert.deepEqual(shown,['C'])
})

test('quit awaits all startups even if one fails and a later one succeeds',async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 const b=Promise.withResolvers(),c=Promise.withResolvers()
 const pool=new ProjectWindows('A','A',id=>id==='B'?b.promise:c.promise,()=>assert.fail())
 const switches=Promise.allSettled([pool.select('B'),pool.select('C')])
 const stop=pool.drain()
 c.reject(Error('broken project'))
 b.resolve('B')
 assert.deepEqual(await stop,['A','B'])
 assert.deepEqual((await switches).map(row=>row.status),['rejected','rejected'])
})

test('mounting early cannot cancel the deadline on an unresponsive project Host',async()=>{
 const {waitForProject}=await import(script('studio-windows.ts'))
 const host=Promise.withResolvers()
 const loading=Promise.all([host.promise,Promise.resolve(),Promise.resolve()])
 await assert.rejects(waitForProject(loading,5),/项目载入超时/)
 host.resolve()
 await waitForProject(loading,5)
})

test('preparing the previous project does not take the foreground or start twice on click',async()=>{
 const {ProjectWindows}=await import(script('studio-windows.ts'))
 const shown=[],opened=[]
 const pending=Promise.withResolvers()
 const pool=new ProjectWindows('A','A',id=>{opened.push(id);return pending.promise},(_,target)=>shown.push(target))
 const preparing=pool.prepare?.('B')
 assert.deepEqual(opened,['B'])
 assert.equal(pool.opening,undefined)
 const selection=pool.select('B')
 await pool.select('A')
 pending.resolve('B')
 await Promise.all([preparing,selection])
 assert.deepEqual(shown,[])
 assert.deepEqual(opened,['B'])
 await pool.select('B')
 assert.deepEqual(shown,['B'])
})
