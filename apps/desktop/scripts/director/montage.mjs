import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {mkdir,readFile,writeFile,lstat,copyFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'

const digest=b=>createHash('sha256').update(b).digest('hex')
export const fingerprint=async path=>digest(await readFile(path))
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export async function assemble(job,out,tmp,signal,child,ff){
 const scene=join(tmp,'scene')
 await mkdir(scene)
 const filters=[],inputs=[],rows=[]
 let time=0
 for(const [i,shot] of job.shots.entries()){
  signal.throwIfAborted()
  if(!/^MediaDesk-[a-f0-9-]{36}\.mp4$/u.test(shot.file))throw Error('source id')
  const path=join(out,shot.file)
  const info=await lstat(path)
  if(!info.isFile()||info.size>33554432)throw Error('source unavailable')
  const bytes=await readFile(path)
  if(digest(bytes)!==shot.hash)throw Error('source changed')
  const name=join(tmp,'part-'+i+'.mp4')
  await writeFile(name,bytes,{flag:'wx'})
  inputs.push('-i',name)
  filters.push('['+i+':v]trim=start_frame='+shot.first+':end_frame='+(shot.first+Math.round(shot.seconds*24))+',setpts=PTS-STARTPTS[v'+i+']')
  rows.push('<hgroup><section data-time="'+time+'" data-seconds="'+shot.seconds+'"><em>0'+(i+1)+'　/　0'+job.shots.length+'</em><h1>'+escape(shot.prompt)+'</h1></section></hgroup>')
  time+=shot.seconds
 }
 const order=job.shots.map((_,i)=>'[v'+i+']').join('')
 filters.push(order+'concat=n='+job.shots.length+':v=1:a=0[out]')
 await child(ff,['-nostdin','-v','error',...inputs,'-filter_complex',filters.join(';'),'-map','[out]','-r','24','-fps_mode','cfr','-c:v','libx264','-crf','14','-pix_fmt','yuv420p','-an','-movflags','+faststart',job.ranges?join(tmp,'result.mp4'):join(scene,'sea.mp4')],tmp,signal)
 if(job.ranges)return
 await copyFile(fileURLToPath(new URL('./node_modules/hyperframes/dist/vendor/npm/gsap@3.14.2/dist/gsap.min.js',import.meta.url)),join(scene,'gsap.min.js'))
 const html=(await readFile(new URL('./montage.html',import.meta.url),'utf8')).replaceAll('DURATION',String(time))
  .replace('SHOTS',()=>rows.join('')).replace('HEADING',()=>escape(job.title))
 await writeFile(join(scene,'index.html'),html)
}
