import {createRequire} from 'node:module'
import {createHash,randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {existsSync,mkdirSync,lstatSync,realpathSync} from 'node:fs'
import {kill,pid,platform} from 'node:process'
const hash=v=>createHash('sha256').update(v).digest('hex')
const week=7*86400000
const maxBytes=64*1024*1024
function alive(value){
 if(!Number.isSafeInteger(value)||value<1)return false
 try{kill(value,0);return true}catch(e){return e.code!=='ESRCH'}
}
// macOS exposes /private/var and /private/tmp through these two system aliases.
export function projectHome(value){
 if(!value||platform!=='darwin'||!/^\/(?:var|tmp)\//.test(value))return value
 const path=resolve(value)
 return /^\/(?:var|tmp)\//.test(path)&&realpathSync(path.split('/').slice(0,2).join('/'))==='/private/'+path.split('/')[1]?'/private'+path:value
}
function openStore(home){
 const dir=join(home,'.alca-motion')
 if(!existsSync(home))mkdirSync(home,{mode:0o700})
 if(realpathSync(home)!==resolve(home))throw Error('unexpected home')
 if(!existsSync(dir))mkdirSync(dir,{mode:0o700})
 if(realpathSync(dir)!==dir||(lstatSync(dir).mode&0o077))throw Error('unsafe directory')
 const path=join(dir,'catalog.db')
 for(const s of ['','-journal','-wal','-shm']){
  let info
  try{info=lstatSync(path+s)}catch(e){if(e.code==='ENOENT')continue;throw e}
  if(!info.isFile()||info.nlink!==1)throw Error('unsafe index')
 }
 const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
 const db=new DatabaseSync(path)
 db.exec(`PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=120;
 CREATE TABLE IF NOT EXISTS plans(session TEXT,id TEXT,tag TEXT,stamp INTEGER,owner INTEGER,body TEXT,PRIMARY KEY(session,id));
 CREATE TABLE IF NOT EXISTS clips(session TEXT,job TEXT,stamp INTEGER,body TEXT,PRIMARY KEY(session,job));
 CREATE TABLE IF NOT EXISTS frames(key TEXT PRIMARY KEY,stamp INTEGER,digest TEXT,bytes BLOB);`)
 return db
}
// Loaded lazily. Only trusted host session IDs select records. No paths from model input.
export function historyStore(home){
 let db
 const tags=new WeakMap()
 const conn=()=>db??=openStore(home)
 const stmt=sql=>conn().prepare(sql)
 const transaction=fn=>{
  conn().exec('BEGIN IMMEDIATE')
  try{fn();conn().exec('COMMIT')}catch(e){conn().exec('ROLLBACK');throw e}
 }
 function restore(sid,check){
  const key=hash(sid)
  const plans=new Map(),clips=new Map()
  const parse=body=>{
   const v=JSON.parse(body)
   check(v)
   delete v.turn
   if(v.state==='ready')v.delivery='project'
   return v
  }
  for(const r of stmt('SELECT * FROM plans WHERE session=? ORDER BY stamp LIMIT 48').all(key)){
   const v=parse(r.body)
   if(v.id!==r.id)throw Error('mismatched record')
   if(v.state==='running'&&!alive(r.owner)){
    v.state='interrupted'
    v.error='上次渲染中断，分镜已保留。继续时会复用仍可用的镜头。'
   }
   tags.set(v,r.tag)
   plans.set(v.id,v)
  }
  for(const r of stmt('SELECT job,body FROM clips WHERE session=? ORDER BY stamp DESC LIMIT 96').all(key)){
   const v=parse(r.body)
   if(v.state==='ready'&&!v.proof&&r.job===v.job)clips.set(v.job,v)
  }
  return {plans,clips}
 }
 function save(sid,v,previous=v){
  const key=hash(sid),tag=randomUUID(),now=Date.now()
  const body=JSON.stringify(v),prior=tags.get(previous)
  transaction(()=>{
   if(prior){
    if(!stmt('UPDATE plans SET body=?,tag=?,owner=?,stamp=? WHERE session=? AND id=? AND tag=?').run(body,tag,pid,now,key,v.id,prior).changes)throw Error('stale version')
   }else stmt('INSERT INTO plans VALUES(?,?,?,?,?,?)').run(key,v.id,tag,now,pid,body)
   if(v.state==='ready'&&!v.proof&&v.engine!=='cut'){
    stmt('INSERT OR REPLACE INTO clips VALUES(?,?,?,?)').run(key,v.job,now,body)
    stmt('DELETE FROM clips WHERE session=? AND job IN (SELECT job FROM clips WHERE session=? ORDER BY stamp DESC LIMIT -1 OFFSET 96)').run(key,key)
   }
  })
  tags.set(v,tag)
  if(previous!==v&&previous.version===v.version)tags.set(previous,tag)
 }
 function cached(memory,sid){
  // Include the rendering recipe so an engine upgrade cannot accidentally reuse old frames.
  const key=(job,s)=>hash(JSON.stringify([job.proof?'proof12':s.seconds>2?'wan21-tae-long-v2':'wan21-tae-320-20-v1',sid,job.id,s.prompt,s.camera,s.seed,s.seconds]))
  return {
   get(job,s){
    const hot=memory.get(job,s)
    if(hot)return hot
    try{
     const k=key(job,s)
     const r=stmt('SELECT bytes,digest FROM frames WHERE key=? AND stamp>? AND length(bytes)<=?').get(k,Date.now()-week,24*1024*1024)
     if(r&&r.bytes.length&&hash(r.bytes)===r.digest)return Buffer.from(r.bytes)
    }catch{}
   },
   put(job,s,bytes){
    if(!memory.put(job,s,bytes))return
    try{
     transaction(()=>{
      const now=Date.now()
      stmt('DELETE FROM frames WHERE stamp<=?').run(now-week)
      stmt('INSERT OR REPLACE INTO frames VALUES(?,?,?,?)').run(key(job,s),now,hash(bytes),bytes)
      stmt('DELETE FROM frames WHERE key IN (SELECT key FROM (SELECT key,sum(length(bytes)) OVER (ORDER BY stamp DESC,rowid DESC) AS used FROM frames) WHERE used>?)').run(maxBytes)
     })
    }catch{}
   }
  }
 }
 return {restore,save,cached,epoch:()=>stmt('PRAGMA data_version').get().data_version,close(){db?.close();db=undefined}}
}
