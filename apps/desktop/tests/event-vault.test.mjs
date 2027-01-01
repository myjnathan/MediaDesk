import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {localVault} from '../src/event-vault.ts'
test('media grants survive app restarts within one local profile and reject modified tickets',async t=>{
  const one=await mkdtemp(join(tmpdir(),'alca-vault-'))
  const two=await mkdtemp(join(tmpdir(),'alca-vault-'))
  t.after(()=>Promise.all([one,two].map(dir=>rm(dir,{recursive:true,force:true}))))
  const a=await localVault(one)
  const ticket=a.seal('湖畔')
  assert.notEqual(a.seal('湖畔'),ticket)
  const b=await localVault(one)
  assert.equal(b.open(ticket),'湖畔')
  const c=await localVault(two)
  assert.throws(()=>c.open(ticket))
  assert.throws(()=>b.open((ticket[0]==='A'?'B':'A')+ticket.slice(1)))
})
