import {assemble,fingerprint} from './montage.mjs'
import {inspectMotion} from './motion.mjs'
import {homedir} from 'node:os'
import {platform} from 'node:process'
import {execFile,spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {mkdir,realpath,mkdtemp,rm,link,lstat,writeFile,readFile} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const here=dirname(fileURLToPath(import.meta.url))
const chrome='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const cli=join(here,'node_modules/hyperframes/dist/cli.js')
const base=existsSync(join(here,'engines'))?join(here,'engines'):join(homedir(),'Library','Application Support','Alca','VideoEngines','wan-2.1-1.3b')
const sd=join(base,'sd-cli'),dit=join(base,'wan2.1_t2v_1.3B_fp16.safetensors'),encoder=join(base,'umt5-xxl-encoder-Q4_K_M.gguf')
const tiny=join(base,'taew2_1.safetensors')
const ff='/opt/homebrew/bin/ffmpeg',probe='/opt/homebrew/bin/ffprobe'
const kinetic=engine=>engine==='code'||engine==='hybrid'
const sceneFiles=['kinetic.mjs','kinetic-scene.mjs','kinetic-stage.js','node_modules/three/build/three.module.js',
 'node_modules/three/build/three.core.js','node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js',
 'node_modules/puppeteer-core/package.json'].map(file=>join(here,file))
export const ready=(engine,ranges)=>[ff,probe,...(kinetic(engine)?[chrome,...sceneFiles]:engine==='cut'&&ranges?[]:engine==='wan'?[sd,dit,tiny,encoder,join(base,'libstable-diffusion.dylib')]:[chrome,cli,join(here,'node_modules/three/package.json')])].every(f=>existsSync(f))
async function directory(folder){
 await mkdir(folder,{recursive:true,mode:0o700})
 if((await realpath(folder))!==resolve(folder))throw Error('invalid root')
 return folder
}
// Inference is sequential. Bound each shot independently and stop if sampling stalls.
export function shotSize(seconds,proof){
 if(proof)return [192,336]
 if(seconds<=2)return [320,576]
 return seconds===3?[288,512]:seconds===4?[240,432]:[224,400]
}
export function shotBudget(seconds,proof){
 if(!Number.isInteger(seconds)||seconds<1||seconds>5)throw RangeError('duration')
 return proof?420000:[0,660000,900000,1440000,1980000,2460000][seconds]
}
function child(cmd,args,cwd,signal,timeout=60000,onProgress=()=>{},steps=20){
 signal.throwIfAborted()
 const env={PATH:'/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',HOME:cwd,TMPDIR:cwd,LANG:'en_US.UTF-8',NO_UPDATE_NOTIFIER:'1',HYPERFRAMES_NO_TELEMETRY:'1',HYPERFRAMES_BROWSER_PATH:chrome,DO_NOT_TRACK:'1',CI:'1',HTTPS_PROXY:'http://127.0.0.1:9',NO_PROXY:'localhost,127.0.0.1',ELECTRON_RUN_AS_NODE:'1'}
 return new Promise((ok,no)=>{
  const p=spawn(cmd,args,{shell:false,detached:true,cwd,env,stdio:['ignore','pipe','pipe']})
  let output='',err='',stopping=false,killer
  const stop=()=>{
   if(stopping)return
   stopping=true
   const kill=s=>{if(p.pid)try{process.kill(-p.pid,s)}catch{}}
   kill('SIGTERM')
   killer=setTimeout(()=>kill('SIGKILL'),1500)
  }
  const reap=()=>{if(p.pid)try{process.kill(-p.pid,'SIGKILL')}catch{}}
  process.once('exit',reap)
  signal.addEventListener('abort',stop,{once:true})
  const timer=setTimeout(stop,timeout)
  const idle=cmd===sd?setTimeout(stop,240000):undefined
  let lastStep=0
  const finish=()=>{
   process.removeListener('exit',reap)
   signal.removeEventListener('abort',stop)
   clearTimeout(timer)
   clearTimeout(idle)
   clearTimeout(killer)
  }
  p.stdout.on('data',b=>{output=(output+b).slice(-24000);for(const m of String(b).matchAll(/"pct":(\d+)/g))onProgress(Number(m[1]))})
  let readingSteps=false
  function inspect(b){
   const text=String(b)
   if(text.includes('sampling started'))readingSteps=true
   if(text.includes('sample completed')){readingSteps=false;onProgress(86)}
   if(!readingSteps)return
   for(const m of text.matchAll(/(\d+)\/(\d+) - /g))if(Number(m[2])===steps&&Number(m[1])>lastStep){
    lastStep=Number(m[1])
    idle?.refresh()
    onProgress(10+lastStep*74/steps)
   }
  }
  if(cmd===sd)p.stdout.on('data',inspect)
  p.stderr.on('data',b=>{err=(err+b).slice(-1200);if(cmd===sd)inspect(b)})
  p.once('error',e=>{finish();no(e)})
  p.once('close',code=>{finish();if(stopping||code!==0)no(Error('engine '+code+' '+err));else ok(output)})
 })
}
async function textToVideo(job,tmp,signal,progress,cache){
 const {verifyPack}=await import('./verify.mjs')
 await verifyPack(signal,base)
 const steps=job.proof?12:20
 const cameras={orbit:'The camera orbits the subject.',chase:'Tracking shot from behind.',flyby:'The camera sweeps past from the side.',portal:'The camera pushes forward through the scene.'}
 const files=[]
 for(const [i,s] of job.shots.entries()){
  signal.throwIfAborted()
  const normalized=join(tmp,'clean-'+i+'.mp4')
  const hit=cache?.get(job,s)
  if(hit){
   await writeFile(normalized,hit,{flag:'wx'})
   job.reused.push(i+1)
  }else{
   const path=join(tmp,'shot-'+i+'.avi')
   const frames=16*s.seconds+1
   const [width,height]=shotSize(s.seconds,job.proof)
   await child(sd,['-M','vid_gen','--diffusion-model',dit,'--taesd',tiny,'--t5xxl',encoder,
    '-p',s.prompt+'. '+cameras[s.camera],'-n','overexposed, oversaturated, motionless, blurry details, slideshow, static frame, jitter, text, watermark, distorted subject, deformed anatomy, low quality, artifacts, unnatural colors',
    '--disable-image-metadata','--params-backend','disk','--max-vram','2','--max-ram','1','--segmented-compute','on','--mmap','--steps',String(steps),'--cfg-scale','5.5','--sampling-method','euler','--flow-shift','3','--video-frames',String(frames),'--fps','16',
    ...(s.seconds>2?['--batched-cfg','off']:[]),'-W',String(width),'-H',String(height),'--seed',String(s.seed),'-o',path],tmp,signal,shotBudget(s.seconds,job.proof),n=>progress((i+n/100)*95/job.shots.length),steps)
   progress((i+.8)*95/job.shots.length)
   await child(ff,['-v','error','-nostdin','-i',path,'-t',String(s.seconds),'-vf','fps=24,scale=576:1024:flags=lanczos,setsar=1','-c:v','libx264','-pix_fmt','yuv420p','-an',normalized],tmp,signal)
   const count=await child(probe,['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0',normalized],tmp,signal)
   if(Number(count)!==s.seconds*24)throw Error('invalid shot')
   await child(ff,['-v','error','-nostdin','-xerror','-i',normalized,'-f','null','-'],tmp,signal)
   if((await lstat(normalized)).size<=24*1024*1024){
    const bytes=await readFile(normalized)
    signal.throwIfAborted()
    cache?.put(job,s,bytes)
   }
  }
  progress((i+1)*95/job.shots.length)
  files.push("file 'clean-"+i+".mp4'")
 }
 await writeFile(join(tmp,'order.txt'),files.join('\n'))
 await child(ff,['-v','error','-nostdin','-f','concat','-safe','1','-i','order.txt','-c','copy','-movflags','+faststart','result.mp4'],tmp,signal)
}
// A failed reading is unknown. Do not force an OS-wide cleanup or stop unrelated apps.
export function readPressure(){
 if(platform!=='darwin')return Promise.resolve(undefined)
 return new Promise(resolve=>{
  execFile('/usr/sbin/sysctl',['-n','kern.memorystatus_vm_pressure_level'],
   {env:{LANG:'C'},timeout:1200,maxBuffer:128},(error,value)=>resolve(error?undefined:Number(value.trim())))
 })
}
export async function withMemoryGuard(signal,run,read=readPressure,interval=6000){
 const internal=new AbortController()
 const combined=AbortSignal.any([signal,internal.signal])
 const limited=Object.assign(Error('memory pressure'),{code:'MOTION_PRESSURE'})
 let timer,done=false
 async function check(){
  if(combined.aborted||done)return
  const level=await read()
  if(combined.aborted||done)return
  if(level>=4)internal.abort(limited)
  else timer=setTimeout(check,interval)
 }
 try{
  signal.throwIfAborted()
  await check()
  combined.throwIfAborted()
  return await run(combined)
 }catch(error){
  if(internal.signal.aborted)throw limited
  throw error
 }finally{done=true;clearTimeout(timer)}
}
export async function generate(job,root,signal,progress,cache,original){
 const run=s=>render(job,root,s,progress,cache,original)
 return job.engine==='wan'?withMemoryGuard(signal,run):run(signal)
}
async function sourceCopy(original,job,studio,tmp,signal){
 if(!original||original.state!=='ready'||original.proof||original.job!==job.sourceJob||
    !/^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mp4$/u.test(original.file))throw Error('unknown source')
 const path=join(studio,'Exports',original.file)
 if(await realpath(path)!==path)throw Error('source link')
 const info=await lstat(path)
 if(!info.isFile()||info.size>33554432)throw Error('invalid source')
 // Keep a verified snapshot private to this render. Never reopen the mutable export in the renderer.
 const copy=join(tmp,'original.mp4')
 await writeFile(copy,await readFile(path),{flag:'wx',mode:0o400})
 if(await fingerprint(copy)!==original.hash)throw Error('source changed')
 await verifyMovie(copy,original.shots,tmp,signal)
 return copy
}
async function render(job,root,signal,progress,cache,original){
 const studio=await directory(join(root,'Studio'))
 const tmp=await mkdtemp(join(studio,'.director-'))
 try{
  const output=join(tmp,'result.mp4')
  if(job.engine==='wan')await textToVideo(job,tmp,signal,progress,cache)
  else if(kinetic(job.engine)){
   const {renderKinetic}=await import('./kinetic.mjs')
   const source=job.engine==='hybrid'?await sourceCopy(original,job,studio,tmp,signal):undefined
   await renderKinetic({job,source,output,tmp,signal,progress,child,ff})
  }
  else {
   if(job.engine==='cut')await assemble(job,await directory(join(studio,'Exports')),tmp,signal,child,ff)
   else{
    const {compose}=await import('./scene.mjs')
    await compose(join(tmp,'scene'),job.shots)
   }
   if(!job.ranges)await child(process.execPath,[cli,'render',join(tmp,'scene'),'--workers','1','--fps','24','--output',output,'--quality','standard','--no-browser-gpu'],tmp,signal,350000,progress)
  }
  await verifyMovie(output,job.shots,tmp,signal)
  const raw=join(tmp,'center.gray')
  await child(ff,['-v','error','-nostdin','-i',output,'-vf','crop=512:576:32:200,scale=64:72,format=gray','-f','rawvideo',raw],tmp,signal)
  job.motion=inspectMotion(await readFile(raw),job.shots)
  job.hash=await fingerprint(output)
  const file='MediaDesk-'+randomUUID()+'.mp4'
  const out=await directory(join(studio,'Exports'))
  signal.throwIfAborted()
  await link(output,join(out,file))
  return file
 }finally{await rm(tmp,{recursive:true,force:true}).catch(()=>{})}
}
async function verifyMovie(output,shots,tmp,signal){
  const info=await lstat(output)
  if(!info.isFile()||!info.size||info.size>32*1024*1024)throw Error('invalid output')
  const meta=JSON.parse(await child(probe,['-v','error','-select_streams','v:0','-show_entries','stream=codec_name,width,height,nb_frames,duration,avg_frame_rate','-of','json',output],tmp,signal))
  const stream=meta.streams[0]
  const frames=shots.reduce((n,s)=>n+Math.round(s.seconds*24),0)
  if(stream.codec_name!=='h264'||stream.width!==576||stream.height!==1024||Number(stream.nb_frames)!==frames||stream.avg_frame_rate!=='24/1'||!(Math.abs(Number(stream.duration)-frames/24)<.001))throw Error('metadata')
  await child(ff,['-nostdin','-v','error','-xerror','-i',output,'-f','null','-'],tmp,signal)
}
