import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {mkdtemp, mkdir, writeFile, readdir, symlink, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {processMedia} from '../src/studio-media.ts'

const zip = (extra='') => execFileSync('python3',['-c',`
import io, sys, zipfile
buf=io.BytesIO()
import zlib,struct
def field(number):return struct.pack(">I",number)
def chunk(kind,data):return field(len(data))+kind+data+field(zlib.crc32(kind+data))
png=bytes.fromhex("89504e470d0a1a0a")+chunk(b"IHDR",field(1)+field(1)+bytes([8,2,0,0,0]))+chunk(b"IDAT",zlib.compress(bytes([0,10,20,30])))+chunk(b"IEND",b"")
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
 for n in reversed(range(1,9)):z.writestr('cards/%02d.png'%n,png)
 z.writestr('总览.png',png)
 z.writestr('正文.md','文字')
 z.writestr('标题.txt','标题')
 if sys.argv[1]=='oversized':z.writestr('long.md','x'*2200000)
 elif sys.argv[1]=='truncated-png':z.writestr('bad.png',png[:10])
 elif sys.argv[1]=='symlink':
  info=zipfile.ZipInfo('link.png')
  info.external_attr=0o120777<<16
  z.writestr(info,png)
 elif sys.argv[1]=='too-many':
  for i in range(90):z.writestr('extra/%d.png'%i,png)
 elif sys.argv[1]:z.writestr(sys.argv[1],png)
sys.stdout.buffer.write(buf.getvalue())
`,extra])

test('existing session resolves relative to Host, rejects traversal, stale directory and unverified links',async t=>{
 const home=await mkdtemp(join(import.meta.dirname,'m8-synthetic-'))
 t.after(()=>rm(home,{recursive:true,force:true}))
 const cwd=join(home,'old')
 const root=join(home,'Studio','Exports')
 await mkdir(cwd)
 const bytes=zip(),name='八张图.zip',path=join(cwd,name)
 await writeFile(path,bytes)
 await symlink(path,join(cwd,'link.zip'))
 const grant={path,size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}
 const request=(value,dir=cwd,id='old')=>processMedia({op:'preview',sessionId:id,cwd:dir,path:value},root,undefined,undefined,async address=>
   address==='dsh-resource://file/session/old/'+encodeURIComponent(name)?grant:null)
 for (const file of [name,path]) {
  const result=await request(file)
  assert.equal(result.ok,true,result.error)
  assert.deepEqual(result.bytes,bytes)
 }
 for(const bad of ['link.zip','../old/'+name,join(home,'fake.zip')])assert.equal((await request(bad)).ok,false)
 assert.equal((await request(path,cwd,'other')).ok,false)
 assert.equal((await request(name,home)).ok,false)
 assert.deepEqual((await readdir(cwd)).sort(),['link.zip',name].sort())
})
test('an archive returns all images and texts without writes; invalid items fail the entire import',async()=>{
 const unpack=bytes=>processMedia({op:'unpack',bytes},join(import.meta.dirname,'m8-archive-test'))
 const s=await unpack(zip())
 assert.equal(s.ok,true,s.error)
 assert.equal(s.entries.length,11)
 const broken=zip()
 broken[50]^=1
 for(const bytes of [broken,zip().subarray(1),zip('oversized'),zip('symlink'),zip('too-many'),zip('truncated-png'),zip('../a.png'),zip('cards/01.PNG'),zip('/absolute.png'),zip('run.command'),zip('data.zip')])assert.equal((await unpack(bytes)).ok,false)
})
