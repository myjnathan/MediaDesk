import { lstat, mkdtemp, readFile, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { tmpdir } from 'node:os'
import { detectScenes, inspectSource, renderEvent, transcribe } from './event-engine.ts'

async function selected(value: unknown) {
  if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' ||
      !isAbsolute(value.path) || !/\.(mp4|mov|m4v|webm|wav|mp3|m4a|aac|flac|mkv)$/i.test(value.path)) throw Error('请重新选取本机音视频。')
  const info=await lstat(value.path)
  if(!info.isFile() || !('size' in value) || value.size!==info.size || !('modified' in value) ||
      typeof value.modified!=='number' || Math.abs(value.modified-info.mtimeMs)>2) throw Error('源文件已变化，请重新关联。')
  return value.path
}

let running=0
/** A private temp directory per render. No renderer-controlled output paths. */
export async function eventService(request:unknown,active:()=>boolean) {
  if (!request || typeof request!=='object'||!('op' in request))throw Error('无效的活动操作。')
  if(running>=3)throw Error('正在处理其他素材，请稍后重试。')
  running++
  try{
    if((request.op==='inspect'||request.op==='transcribe'||request.op==='scenes')&&'file' in request){
      const file=await selected(request.file)
      if(!active())throw Error('项目已切换。')
      if(request.op==='inspect')return await inspectSource(file)
      if(request.op==='scenes')return await detectScenes(file)
      return await transcribe(file)
    }
    if(request.op!=='render'||!('format' in request)||!['mp4','mp3','wav'].includes(String(request.format))||
       !('clips' in request)||!Array.isArray(request.clips)||!request.clips.length||request.clips.length>500)throw Error('请选取 1 至 500 段。')
    const { format }=request
    if(format!=='mp4'&&format!=='mp3'&&format!=='wav')throw Error('输出格式不支持。')
    const clips=[]
    for(const rawClip of request.clips as unknown[]){
      if(typeof rawClip!=='object'||rawClip===null||!('start' in rawClip)||!('end' in rawClip)||
        !('file' in rawClip))throw Error('选段时间无效。')
      const start=rawClip.start
      const end=rawClip.end
      const file=rawClip.file
      if(typeof start!=='number'||typeof end!=='number'||
        !Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start)throw Error('选段时间无效。')
      clips.push({ path:await selected(file),start,end })
    }
    if(!active())throw Error('项目已切换。')
    const folder=await mkdtemp(join(tmpdir(),'alca-event-'))
    try{
      const dest=join(folder,'mix.'+format)
      await renderEvent(clips,format,dest)
      const info=await lstat(dest)
      if(!info.isFile()||info.size===0||info.size>128*1024*1024)throw Error('预览副本为空或超过 128 MiB，请缩短选段或改用 MP3。')
      return new Uint8Array(await readFile(dest))
    }finally{await rm(folder,{ recursive:true,force:true })}
  }finally{running--}
}
