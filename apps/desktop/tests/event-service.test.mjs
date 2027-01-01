import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtemp,stat,rm,symlink,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {eventService} from '../src/event-service.ts'

test('M41 refuses a changed source or lost project and returns a decodable copy only',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'event-service-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const path=join(dir,'source.wav')
  execFileSync('/opt/homebrew/bin/ffmpeg',['-v','error','-f','lavfi','-i','sine=d=2',path])
  const original=await readFile(path)
  const s=await stat(path)
  const file={path,size:s.size,modified:Math.floor(s.mtimeMs)}
  const inspect={op:'inspect',file}
  const active=()=>true
  await assert.rejects(eventService(inspect,()=>false),/项目/)
  await assert.rejects(eventService({...inspect,file:{...file,size:0}},active),/变化/)
  await symlink(path,join(dir,'alias.wav'))
  await assert.rejects(eventService({...inspect,file:{...file,path:join(dir,'alias.wav')}},active),/变化/)
  assert.equal((await eventService(inspect,active)).audio,true)
  const clips=[{file,start:0.1,end:1.6}]
  await assert.rejects(eventService({op:'render',format:'../wav',clips},active))
  const bytes=await eventService({op:'render',format:'wav',clips},active)
  const dest=join(dir,'result.wav')
  await writeFile(dest,bytes)
  const duration=execFileSync('/opt/homebrew/bin/ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',dest])
  assert.ok(Math.abs(Number(duration)-1.5)<0.05)
  assert.deepEqual(await readFile(path),original)
})
test('silence must not prevent transcription of speech after 30s',async()=>{
  const {cleanAsr}=await import('../src/event-engine.ts')
  const blank='1\n00:00:00,000 --> 00:00:22,500\n\n'
  assert.throws(()=>cleanAsr(blank))
  assert.equal(cleanAsr(blank+'2\n00:00:32,000 --> 00:00:35,848\n<|zh|>湖面'), '1\n00:00:32,000 --> 00:00:35,848\n湖面')
})
test('M36 excludes hallucinations with reversed timestamps or wholly silent source',async()=>{
  const {cleanAsr}=await import('../src/event-engine.ts')
  const raw='1\n00:00:03,940 --> 00:00:01,039\n伪句\n\n2\n00:00:05,000 --> 00:00:10,000\n静音\n\n3\n00:00:32,299 --> 00:00:34,299\n今天我们来到湖边'
  assert.equal(cleanAsr(raw,36,[{start:0,end:32}]),'1\n00:00:32,299 --> 00:00:34,299\n今天我们来到湖边')
})
