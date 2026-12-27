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
 await assert.rejects(pool.select('three'))
 await one
 await pool.select('root')
 await assert.rejects(pool.select('broken'))
 assert.equal(pool.current,'root')
 await pool.select('two')
 assert.equal(pool.active.name,'two')
 assert.deepEqual(calls,['two','show two','show root','broken','show two'])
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
