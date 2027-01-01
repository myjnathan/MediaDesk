import { lstat, mkdtemp, readFile, rm } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { alignRttm, channelAdvice, classifyVisual, detectScenes, eventTempRoot, extractFrame, inspectSource, probe, renderEvent, transcribe, type CueRange } from './event-engine.ts'
import { analyzeReferenceStyle, measureAudioQc, mixRadioProgram, synthesizeStylePreview } from './radio-engine.ts'
import { probeProEnvironment, renderBlenderHero, renderBlenderSequence, renderCodeVideo, renderProTimeline } from './pro-handoff-engine.ts'
import { MULTI_PLATFORMS, renderParameterizedVariants } from './multi-platform-engine.ts'
import { runCycleQueueOp } from './cycle-queue-engine.ts'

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

async function selectedImage(value: unknown) {
  if (!value || typeof value !== 'object' || !('path' in value) || typeof value.path !== 'string' ||
      !isAbsolute(value.path) || !/\.png$/i.test(value.path)) throw Error('请重新选取本机 PNG 图片。')
  const info=await lstat(value.path)
  if(!info.isFile() || !('size' in value) || value.size!==info.size || !('modified' in value) ||
      typeof value.modified!=='number' || Math.abs(value.modified-info.mtimeMs)>2) throw Error('图片文件已变化，请重新生成或关联。')
  if(info.size<=8 || info.size>16*1024*1024)throw Error('PNG 图片大小超出限制。')
  return value.path
}

const PNG_MAGIC=[0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]
function boundedPngBytes(value: unknown): Uint8Array {
  if(!(value instanceof Uint8Array))throw Error('请提供有效的 PNG 字节或本机图片。')
  if(value.length<=PNG_MAGIC.length || value.length>16*1024*1024)throw Error('PNG 图片大小超出限制。')
  if(!PNG_MAGIC.every((byte,index)=>value[index]===byte))throw Error('PNG 图片不是有效 PNG。')
  return value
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

type RadioTrackFields={
  gainDb?: number | undefined
  fadeInSec?: number | undefined
  fadeOutSec?: number | undefined
  muted?: boolean | undefined
  locked?: boolean | undefined
}
function trackParams(track: RadioTrackFields){
  return {
    ...(track.gainDb !== undefined ? { gainDb: track.gainDb } : {}),
    ...(track.fadeInSec !== undefined ? { fadeInSec: track.fadeInSec } : {}),
    ...(track.fadeOutSec !== undefined ? { fadeOutSec: track.fadeOutSec } : {}),
    ...(track.muted !== undefined ? { muted: track.muted } : {}),
    ...(track.locked !== undefined ? { locked: track.locked } : {}),
  }
}
const radioSegmentSchema=z.object({
  file: z.unknown(),
  start: z.number().min(0),
  end: z.number().positive(),
})
const radioTrackSchema=radioSegmentSchema.extend({
  gainDb: z.number().min(-60).max(24).optional(),
  fadeInSec: z.number().min(0).max(30).optional(),
  fadeOutSec: z.number().min(0).max(30).optional(),
  muted: z.boolean().optional(),
  locked: z.boolean().optional(),
})
const radioMusicSchema=z.union([
  radioTrackSchema,
  z.object({
    direction: z.enum(['A','B','C']),
    gainDb: z.number().min(-60).max(24).optional(),
    fadeInSec: z.number().min(0).max(30).optional(),
    fadeOutSec: z.number().min(0).max(30).optional(),
    muted: z.boolean().optional(),
    locked: z.boolean().optional(),
  }),
])
const radioQcRequest=z.object({
  op: z.literal('radio-qc'),
  file: z.unknown(),
  expectFormat: z.enum(['any','wav','mp3']).optional(),
})
const radioStyleRequest=z.object({ op: z.literal('radio-style'), file: z.unknown() })
const radioPreviewRequest=z.object({
  op: z.literal('radio-preview'),
  direction: z.enum(['A','B','C']),
  durationSec: z.number().min(3).max(20),
  cutPointsSec: z.array(z.number().min(0).max(20)).max(100).optional(),
  withVoice: z.boolean().optional(),
  voiceClip: radioSegmentSchema.optional(),
})
const radioMixRequest=z.object({
  op: z.literal('radio-mix'),
  clips: z.array(radioSegmentSchema).min(1).max(500),
  host: radioTrackSchema.optional(),
  ambience: radioTrackSchema.optional(),
  music: radioMusicSchema.optional(),
  interviewTrack: z.object({
    gainDb: z.number().min(-60).max(24).optional(),
    fadeInSec: z.number().min(0).max(30).optional(),
    fadeOutSec: z.number().min(0).max(30).optional(),
    muted: z.boolean().optional(),
    locked: z.boolean().optional(),
  }).optional(),
  processing: z.enum(['raw','broadcast_ref']),
  format: z.enum(['wav','mp3']),
  styleProfile: z.object({
    lowRatio: z.number(),
    midRatio: z.number(),
    highRatio: z.number(),
    silenceRatio: z.number(),
    lra: z.number().nullable(),
  }).nullish(),
})
function parseInput<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result=schema.safeParse(value)
  if(!result.success)throw Error(message)
  return result.data
}
const proClipRequest=z.object({
  file: z.unknown(),
  start: z.number().min(0).max(100_000_000),
  end: z.number().positive().max(100_000_000),
  subtitle: z.string().max(500).optional(),
})
const proRenderEditRequest=z.object({
  op: z.literal('pro-render-edit'),
  title: z.string().max(120).optional(),
  aspect: z.enum(['16:9','9:16']),
  burnSubtitles: z.boolean(),
  clips: z.array(proClipRequest).min(1).max(200),
})
const proBlenderFields={
  aspect: z.enum(['16:9','9:16']),
  transparentBg: z.boolean().optional(),
  engine: z.enum(['cycles_metal','eevee']).optional(),
  cameraYawDeg: z.number().min(-180).max(180).optional(),
  cameraDistance: z.number().min(2).max(24).optional(),
  subjectScale: z.number().min(0.5).max(2).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  title: z.string().max(80).optional(),
  samples: z.number().int().min(4).max(32).optional(),
}
const proBlenderHeroRequest=z.object({ op: z.literal('pro-blender-hero'), ...proBlenderFields })
const proBlenderSeqRequest=z.object({
  op: z.literal('pro-blender-seq'), ...proBlenderFields,
  heroApproved: z.boolean(),
  frames: z.number().int().min(4).max(24).optional(),
})
const proCodeLayerRequest=z.object({
  id: z.string().max(64),
  tag: z.string().max(32).optional(),
  role: z.string().max(32).optional(),
  animations: z.array(z.object({ property: z.string().max(64) })).max(32).optional(),
  blur: z.object({ fullScreen: z.boolean().optional(), dynamic: z.boolean().optional(), prerendered: z.boolean().optional() }).optional(),
})
const proCodeHeadlineRequest=z.object({
  text: z.string().max(600),
  position: z.enum(['center','bottom','top']).optional(),
  startSec: z.number().min(0).max(600).optional(),
  endSec: z.number().min(0).max(600).optional(),
  fontSizePx: z.number().int().min(24).max(180).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
})
const proCodeForegroundRequest=z.object({
  file: z.unknown(),
  keyColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  similarity: z.number().min(0).max(1).optional(),
  blend: z.number().min(0).max(1).optional(),
})
const proCodeVideoRequest=z.object({
  op: z.literal('pro-codevideo'),
  aspect: z.enum(['16:9','9:16']),
  layers: z.array(proCodeLayerRequest).max(64),
  plate: z.object({ file: z.unknown() }),
  headline: proCodeHeadlineRequest.optional(),
  heroPng: z.unknown().optional(),
  hero: z.object({
    widthPct: z.number().min(10).max(100).optional(),
    xPct: z.number().min(0).max(100).optional(),
    yPct: z.number().min(0).max(100).optional(),
  }).optional(),
  foreground: proCodeForegroundRequest.optional(),
})

const multiRenderRequest=z.object({
  op: z.literal('multi-render-batch'),
  masterHash: z.string().min(1).max(128),
  sourceClip: z.object({
    file: z.unknown(),
    start: z.number().min(0).max(100_000_000),
    end: z.number().positive().max(100_000_000),
  }),
  rows: z.array(z.object({
    rowId: z.string().min(1).max(64),
    platform: z.enum(MULTI_PLATFORMS),
    accountId: z.string().min(1).max(64),
    aspect: z.enum(['16:9','9:16']),
    variables: z.object({
      title: z.string().max(400),
      badge: z.string().max(80),
      hook: z.string().max(400),
      cta: z.string().max(200),
    }),
    burnOverlay: z.boolean().optional(),
  })).min(1).max(8),
})

let running=0
/** A private temp directory per render. No renderer-controlled output paths. */
export async function eventService(
  request:unknown,
  active:()=>boolean,
  options: { helper?: string; signal?: AbortSignal; cycleStateDir?: string; project?: string } = {},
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
    if(request.op==='cycle-queue'){
      if(!('scope' in request)||typeof request.scope!=='string'||!request.scope.trim()||request.scope.length>512)throw Error('无效的委托范围。')
      if(!options.cycleStateDir||!options.project)throw Error('当前宿主未启用持久化委托队列。')
      if(!('payload' in request))throw Error('无效的委托队列操作。')
      stop()
      return await runCycleQueueOp(options.cycleStateDir, options.project, request.scope, request.payload)
    }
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
    if(request.op==='radio-qc'){
      const parsed=parseInput(radioQcRequest,request,'广播质检参数无效。')
      const file=await selected(parsed.file)
      stop()
      return await measureAudioQc(file,{ active, signal, ...(parsed.expectFormat ? { expectFormat: parsed.expectFormat } : {}) })
    }
    if(request.op==='radio-style'){
      const parsed=parseInput(radioStyleRequest,request,'参考风格分析参数无效。')
      const file=await selected(parsed.file)
      stop()
      return await analyzeReferenceStyle(file,{ active, signal })
    }
    if(request.op==='radio-preview'){
      const parsed=parseInput(radioPreviewRequest,request,'盲听预览参数无效。')
      const voiceClip=parsed.voiceClip?{
        path: await selected(parsed.voiceClip.file), start: parsed.voiceClip.start, end: parsed.voiceClip.end,
      }:undefined
      stop()
      return await synthesizeStylePreview({
        direction: parsed.direction, durationSec: parsed.durationSec,
        ...(parsed.cutPointsSec ? { cutPointsSec: parsed.cutPointsSec } : {}),
        ...(parsed.withVoice !== undefined ? { withVoice: parsed.withVoice } : {}),
        ...(voiceClip ? { voiceClip } : {}),
      },{ active, signal })
    }
    if(request.op==='radio-mix'){
      const parsed=parseInput(radioMixRequest,request,'广播混音参数无效。')
      const clips=[]
      for(const clip of parsed.clips){
        clips.push({ path: await selected(clip.file), start: clip.start, end: clip.end })
      }
      const trackOf=async(item: RadioTrackFields & { file: unknown; start: number; end: number }) =>
        ({ path: await selected(item.file), start: item.start, end: item.end, ...trackParams(item) })
      const host=parsed.host?await trackOf(parsed.host):undefined
      const ambience=parsed.ambience?await trackOf(parsed.ambience):undefined
      const music=parsed.music===undefined?undefined
        :'direction' in parsed.music
          ? { direction: parsed.music.direction, ...trackParams(parsed.music) }
          : await trackOf(parsed.music)
      stop()
      return await mixRadioProgram({
        clips,
        ...(host ? { host } : {}),
        ...(ambience ? { ambience } : {}),
        ...(music ? { music } : {}),
        ...(parsed.interviewTrack ? { interviewTrack: trackParams(parsed.interviewTrack) } : {}),
        processing: parsed.processing,
        format: parsed.format,
        ...(parsed.styleProfile ? { styleProfile: parsed.styleProfile } : {}),
      },{ active, signal })
    }
    if(request.op==='pro-probe'){
      stop()
      return await probeProEnvironment({ active, signal })
    }
    if(request.op==='pro-render-edit'){
      const parsed=parseInput(proRenderEditRequest,request,'专业续剪参数无效。')
      const clips=[]
      for(const clip of parsed.clips){
        if(clip.end<=clip.start)throw Error('选段超出原片范围，请调整起止时间。')
        clips.push({
          path: await selected(clip.file), start: clip.start, end: clip.end,
          ...(clip.subtitle!==undefined?{ subtitle: clip.subtitle } : {}),
        })
      }
      stop()
      return await renderProTimeline({
        ...(parsed.title!==undefined?{ title: parsed.title } : {}),
        aspect: parsed.aspect, burnSubtitles: parsed.burnSubtitles, clips,
      },{ active, signal })
    }
    if(request.op==='pro-blender-hero'){
      const { op: _op, ...spec }=parseInput(proBlenderHeroRequest,request,'Blender 定妆参数无效。')
      stop()
      return await renderBlenderHero(spec,{ active, signal })
    }
    if(request.op==='pro-blender-seq'){
      const { op: _op, ...spec }=parseInput(proBlenderSeqRequest,request,'Blender 序列参数无效。')
      stop()
      return await renderBlenderSequence(spec,{ active, signal })
    }
    if(request.op==='pro-codevideo'){
      const parsed=parseInput(proCodeVideoRequest,request,'代码剪辑参数无效。')
      const plate=await selected(parsed.plate.file)
      let heroPng: { path: string } | { bytes: Uint8Array } | undefined
      if(parsed.heroPng!==undefined){
        if(parsed.heroPng instanceof Uint8Array)heroPng={ bytes: boundedPngBytes(parsed.heroPng) }
        else if(parsed.heroPng && typeof parsed.heroPng==='object' && 'file' in parsed.heroPng){
          heroPng={ path: await selectedImage(parsed.heroPng.file) }
        } else throw Error('请提供有效的 PNG 字节或本机图片。')
      }
      let foreground: { path: string; keyColor?: string; similarity?: number; blend?: number } | undefined
      if(parsed.foreground){
        foreground={
          path: await selected(parsed.foreground.file),
          ...(parsed.foreground.keyColor!==undefined?{ keyColor: parsed.foreground.keyColor } : {}),
          ...(parsed.foreground.similarity!==undefined?{ similarity: parsed.foreground.similarity } : {}),
          ...(parsed.foreground.blend!==undefined?{ blend: parsed.foreground.blend } : {}),
        }
      }
      stop()
      return await renderCodeVideo({
        aspect: parsed.aspect, layers: parsed.layers, plate: { path: plate },
        ...(parsed.headline!==undefined?{ headline: parsed.headline } : {}),
        ...(heroPng!==undefined?{ heroPng } : {}),
        ...(parsed.hero!==undefined?{ hero: parsed.hero } : {}),
        ...(foreground!==undefined?{ foreground } : {}),
      },{ active, signal })
    }
    if(request.op==='multi-render-batch'){
      const parsed=parseInput(multiRenderRequest,request,'多端批量变体参数无效。')
      if(parsed.sourceClip.end<=parsed.sourceClip.start)throw Error('选段超出原片范围，请调整起止时间。')
      const path=await selected(parsed.sourceClip.file)
      stop()
      return await renderParameterizedVariants({
        masterHash: parsed.masterHash,
        sourceClip: { path, start: parsed.sourceClip.start, end: parsed.sourceClip.end },
        rows: parsed.rows,
      },{ active, signal })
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
