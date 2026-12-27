import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, symlink, link, readFile, rename, truncate, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { after } from 'node:test'
import { rm } from 'node:fs/promises'
import { processMedia } from '../src/studio-media.ts'
const root=await mkdtemp(join(tmpdir(), 'm72-session-preview-'))
const cwd=join(root, 'Studio'), out=join(cwd,'Exports')
const sub=join(cwd,'素材 2')
await mkdir(sub,{recursive:true})
const text='山色 / 光线 38'
after(() => rm(root,{recursive:true,force:true}))
const authorize=async address=>{
  assert.match(address,/^dsh-resource:\/\/file\/session\/session-1\//)
  const path=decodeURIComponent(address.split('/').slice(5).join('/'))
  assert(path.startsWith(cwd+'/'))
  const bytes=await readFile(path)
  return {path,sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length}
}
const run=(path,dir=cwd)=>processMedia({op:'preview',sessionId:'session-1',path,cwd:dir},out,undefined,undefined,authorize)
test('project-scoped bytes preserve absolute, relative, Unicode and nested names', async()=>{
 for (const ext of ['md','txt','html','srt','jpg','png','pdf','docx','xlsx','pptx','mp4']){
   const file='浅 蓝.'+ext
   await writeFile(join(sub,file),text)
   for (const [path,dir] of [[join(sub,file),cwd],['./素材 2/'+file,cwd],[file,sub]]){
     const result=await run(path,dir)
     assert.equal(result.ok,true,result.error)
     assert.equal(result.file,file)
     assert.equal(new TextDecoder().decode(result.bytes),text)
   }
   assert.equal(await readFile(join(sub,file),'utf8'),text)
 }
 assert(!((await readdir(cwd)).includes('Exports')))
})
test('deny outside, traversal, symlinks, hard links, hidden files and executable copies',async()=>{
 await writeFile(join(root,'outside.md'),'private text')
 await symlink(root,join(cwd,'escape'))
 await symlink(join(root,'outside.md'),join(cwd,'via-link.md'))
 await link(join(root,'outside.md'),join(cwd,'hard-link.md'))
 await writeFile(join(cwd,'.hidden.txt'),'private')
 for(const path of [join(root,'outside.md'),'../outside.md','escape/outside.md','via-link.md','hard-link.md','.hidden.txt','https://outside.example','file:///tmp/bad','nope.app','cmd.sh']){
   const reply=await run(path)
   assert.equal(reply.ok,false,path)
   assert(!reply.bytes)
   assert.match(reply.error,/项目|权限|格式|支持|选择/)
   assert(!reply.error.includes(root))
 }
 assert.equal((await run('outside.md',root)).ok,false)
})
test('missing, incomplete, oversized, moved, restored',async()=>{
 const file=join(cwd,'review.md')
 assert.match((await run(file)).error,/找不到|移动/)
 await writeFile(file,'')
 assert.match((await run(file)).error,/写入|为空|生成/)
 await truncate(file,2097153)
 assert.match((await run(file)).error,/过大|超过/)
 await writeFile(file,'restored')
 await rename(file,file+'2')
 assert.match((await run(file)).error,/找不到|移动/)
 await rename(file+'2',file)
 assert.equal(new TextDecoder().decode((await run(file)).bytes),'restored')
})

test('a missing, mismatched or stale Host grant cannot return bytes',async()=>{
 const path=join(cwd,'private.txt')
 await writeFile(path,'private')
 const req={op:'preview',path,cwd,sessionId:'session-1'}
 for (const check of [undefined,async()=>null,async address=>({...await authorize(address),path:join(root,'elsewhere.txt')}),
     async address=>({...await authorize(address),sha256:'0'.repeat(64)}),async address=>({...await authorize(address),size:1})]){
   const reply=await processMedia(req,out,undefined,undefined,check)
   assert.equal(reply.ok,false)
   assert.equal(reply.bytes,undefined)
 }
 for(const sessionId of [undefined, '', 'pending', 'new', '../session-1']) {
   const reply=await processMedia({...req,sessionId},out,undefined,undefined,authorize)
   assert.equal(reply.ok,false)
 }
})
