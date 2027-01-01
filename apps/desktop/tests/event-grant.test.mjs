import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,stat,rm,symlink,writeFile,rename,utimes} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {issueGrant,openGrant} from '../src/event-grant.ts'

test('restored material is bound to its original project, session and file identity',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'grant-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const path=join(dir,'采访.wav')
  await writeFile(path,'one')
  const vault={seal:s=>s,open:s=>s}
  const {mtimeMs:modified}=await stat(path)
  const file={path,modified,size:3}
  const ticket=await issueGrant(vault,'p','conversation',file)
  const read=()=>openGrant(vault,'p','conversation',ticket)
  assert.deepEqual(await read(),{...file,name:'采访.wav'})
  await assert.rejects(openGrant(vault,'other','conversation',ticket))
  await assert.rejects(openGrant(vault,'p','other',ticket))
  await assert.rejects(openGrant(vault,'p','conversation','bad'))
  await rename(path,path+'.bak')
  await assert.rejects(read())
  await symlink(path+'.bak',path)
  await assert.rejects(read())
  await rm(path)
  await writeFile(path,'two')
  await utimes(path,modified/1000,modified/1000)
  await assert.rejects(read())
})
