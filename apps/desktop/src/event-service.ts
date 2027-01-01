import { lstat, mkdtemp, readFile, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { alignRttm, channelAdvice, classifyVisual, detectScenes, eventTempRoot, extractFrame, inspectSource, probe, renderEvent, transcribe, type CueRange } from './event-engine.ts'

const requests = new WeakMap<object, Map<string, Map<string, AbortController>>>()

/**
 * Registers one cancellable request under an owner and project scope.
 * @param owner - Window or caller identity that submitted the request.
 * @param project - Project identity owning the request.
 * @param requestId - Renderer-supplied cancellation identifier.
 * @returns Abort signal and release function for the registration.
 */
export function openEventRequest(owner: object, project: string, requestId: string): { signal: AbortSignal; dispose: () => void } {
  let projects: Map<string, Map<string, AbortController>> | undefined = requests.get(owner)
  if (!projects) {
    projects = new Map()
    requests.set(owner, projects)
  }
  let ids: Map<string, AbortController> | undefined = projects.get(project)
  if (!ids) {
    ids = new Map()
    projects.set(project, ids)
  }
  const previous = ids.get(requestId)
  if (previous) previous.abort()
  const controller = new AbortController()
  ids.set(requestId, controller)
  return {
    signal: controller.signal,
    dispose: () => {
      if (ids.get(requestId) === controller) ids.delete(requestId)
      if (ids.size === 0) projects.delete(project)
    },
  }
}

/**
 * Aborts one in-flight request only inside its matching owner and project scope.
 * @param owner - Caller identity that must match the registration.
 * @param project - Project identity that must match the registration.
 * @param requestId - Request identifier to cancel.
 * @returns Whether a matching request was found and aborted.
 */
export function cancelEventRequest(owner: object, project: string, requestId: string): boolean {
  const controller = requests.get(owner)?.get(project)?.get(requestId)
  if (!controller) return false
  controller.abort()
  return true
}

async function selected(value: unknown) {
  if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' ||
      !isAbsolute(value.path) || !/\.(mp4|mov|m4v|webm|wav|mp3|m4a|aac|flac|mkv)$/i.test(value.path)) throw Error('请重新选取本机音视频。')
  const info=await lstat(value.path)
  if(!info.isFile() || !('size' in value) || value.size!==info.size || !('modified' in value) ||
      typeof value.modified!=='number' || Math.abs(value.modified-info.mtimeMs)>2) throw Error('源文件已变化，请重新关联。')
  return value.path
}

function cues(value: unknown): CueRange[] {
  if (!Array.isArray(value) || value.length > 10_000) throw Error('原句时间无效。')
  const list: unknown[] = value
  const result: CueRange[] = []
  for (const cue of list) {
    if (!cue || typeof cue !== 'object' || !('id' in cue) || typeof cue.id !== 'string' || !cue.id || cue.id.length > 512 ||
      !('start' in cue) || !('end' in cue) || typeof cue.start !== 'number' || typeof cue.end !== 'number' ||
      !Number.isFinite(cue.start) || !Number.isFinite(cue.end) || cue.start < 0 || cue.end <= cue.start) throw Error('原句时间无效。')
    result.push({ id: cue.id, start: cue.start, end: cue.end })
  }
  return result
}

let running=0
/** A private temp directory per render. No renderer-controlled output paths. */
export async function eventService(
  request:unknown,
  active:()=>boolean,
  options: { helper?: string; signal?: AbortSignal } = {},
) {
  if (!request || typeof request!=='object'||!('op' in request))throw Error('无效的活动操作。')
  if(running>=3)throw Error('正在处理其他素材，请稍后重试。')
  running++
  const signal = options.signal
  const stop = () => {
    if (signal?.aborted) throw Error('已取消当前操作。')
    if (!active()) throw Error('项目已切换。')
  }
  try{
    stop()
    if((request.op==='inspect'||request.op==='transcribe'||request.op==='scenes')&&'file' in request){
      const file=await selected(request.file)
      stop()
      if(request.op==='inspect')return await inspectSource(file, { active, signal })
      if(request.op==='scenes')return await detectScenes(file, undefined, { active, signal })
      return await transcribe(file, { active, signal })
    }
    if(request.op==='align'&&'file' in request){
      const file=await selected(request.file)
      stop()
      if(!('rttm' in request)||typeof request.rttm!=='string')throw Error('请提供本机 RTTM 文件。')
      if(Buffer.byteLength(request.rttm,'utf8')>1024*1024)throw Error('RTTM 文件过大，请缩小标注范围。')
      const ranges=cues('cues' in request?request.cues:undefined)
      const info=await probe(file, { active, signal })
      stop()
      if(!info.audio)throw Error('素材没有音轨，无法对齐说话人。')
      if(info.audioStreams>1)throw Error('原片有多个音轨，无法确定 RTTM 对应音轨。')
      const result=alignRttm(request.rttm,file,ranges,info.duration,{ audioStreams:info.audioStreams })
      stop()
      return result
    }
    if(request.op==='channels'&&'file' in request){
      const file=await selected(request.file)
      stop()
      return await channelAdvice(file,cues('cues' in request?request.cues:undefined),{ active, signal })
    }
    if(request.op==='visual'&&'file' in request){
      const file=await selected(request.file)
      stop()
      return await classifyVisual(file,{ active, signal, ...(options.helper ? { helper: options.helper } : {}) })
    }
    if(request.op==='frame'&&'file' in request){
      const file=await selected(request.file)
      if(!('time' in request)||typeof request.time!=='number'||!Number.isFinite(request.time)||request.time<0)throw Error('取帧时间无效。')
      stop()
      return await extractFrame(file,request.time,{ active, signal })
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
      let picture: { path: string; start: number; duration: number } | undefined
      if('picture' in rawClip && rawClip.picture !== undefined) {
        const rawPicture = rawClip.picture
        if(rawPicture===null||typeof rawPicture!=='object'||!('file' in rawPicture)||
          !('start' in rawPicture)||!('duration' in rawPicture))throw Error('配画选段无效。')
        const pictureStart = rawPicture.start
        const pictureDuration = rawPicture.duration
        if(typeof pictureStart!=='number'||typeof pictureDuration!=='number'||
          !Number.isFinite(pictureStart)||!Number.isFinite(pictureDuration)||
          pictureStart<0||pictureDuration<=0)throw Error('配画选段无效。')
        if(Math.abs(pictureDuration-(end-start))>1e-3)throw Error('配画选段无效，请调整镜头范围。')
        picture={ path:await selected(rawPicture.file), start:pictureStart, duration:pictureDuration }
      }
      clips.push({ path:await selected(file),start,end, ...(picture ? { picture } : {}) })
    }
    stop()
    const root=await eventTempRoot()
    let folder: string
    try { folder=await mkdtemp(join(root,'alca-event-')) }
    catch { throw Error('无法创建活动临时目录，请检查 ALCA_EVENT_TMPDIR 的可用空间与权限。') }
    try{
      const dest=join(folder,'mix.'+format)
      await renderEvent(clips,format,dest,{ active, signal })
      stop()
      const info=await lstat(dest)
      if(!info.isFile()||info.size===0||info.size>128*1024*1024)throw Error('预览副本为空或超过 128 MiB，请缩短选段或改用 MP3。')
      return new Uint8Array(await readFile(dest))
    }finally{await rm(folder,{ recursive:true,force:true })}
  }finally{running--}
}
