import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,symlink,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {readFileSync} from 'node:fs'
test('M5 exposes guarded project and extension capabilities',()=>{
 const api=readFileSync(new URL('../src/preload-app.ts',import.meta.url),'utf8')
 assert(api.includes('mediaDeskProjects')&&api.includes('mediaDeskExtensions'),'missing isolated project and extension APIs')
})
test('Two projects persist, duplicate names and links are refused',async t=>{
 const {projects}=await import('../src/studio-projects.ts')
 const root=await mkdtemp(join(tmpdir(),'m5-project-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const store=projects(root)
 assert.equal(store.list().length,1)
 for(const name of ['','../oops','a/b','   '])assert.throws(()=>store.create(name))
 const a=store.create('周末'),b=store.create('第二组')
 assert.throws(()=>store.create(' 周末 '));assert.notEqual(a.home,b.home)
 assert.equal(projects(b.home).list().length,3)
 assert.equal(projects(b.home).current,b.id)
 assert.throws(()=>store.get('../x'))
 const updated=store.rename(a.id,'湖边')
 assert.equal(updated.home,a.home);assert.equal(projects(root).get(a.id).name,'湖边')
 await symlink(tmpdir(),join(root,'MediaDesk Projects','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'))
 assert.throws(()=>store.get('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'))
 assert.equal(store.list().length,3)
})
test('Only owned files and declared extension IDs, no implicit service login',async t=>{
 const {extensions}=await import('../src/studio-extensions.ts')
 const dir=await mkdtemp(join(tmpdir(),'m5-connect-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const file='MediaDesk-55555555-5555-5555-5555-555555555555.txt'
 await writeFile(join(dir,file),'鹅卵石和浪花')
 await writeFile(join(dir,'private.txt'),'不应出现浪花')
 await symlink(join(dir,'private.txt'),join(dir,file.replace('555','123')))
 const exec=req=>extensions(req,dir)
 const list=await exec({op:'list'})
 assert(list.ok&&list.connectors.length>=7)
 assert.equal((await exec({op:'query',id:'github',query:'../bad'})).ok,false)
 assert.equal((await exec({op:'read',id:'../bad'})).ok,false)
 const result=await exec({op:'query',id:'local',query:'浪花'})
 assert.match(result.text,/鹅卵石/);assert.doesNotMatch(result.text,/不应出现/)
 assert(!(await exec({op:'test',id:'unknown'})).ok)
})
