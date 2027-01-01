import { encodeSlot } from './encode-slot.ts'
type Bytes=Uint8Array<ArrayBuffer>
type Sample={ data:Bytes;time:number;key:boolean }
// Silent, single-track, constant-frame-rate AVC. Require ordered presentation timestamps.
const concat=(...xs:Bytes[])=>{
  const result=new Uint8Array(xs.reduce((n,x)=>n+x.byteLength,0))
  let offset=0
  for(const x of xs){result.set(x,offset);offset+=x.byteLength}
  return result
}
const ascii=(s:string)=>new TextEncoder().encode(s)
const bytes=(...v:number[])=>new Uint8Array(v)
const u16=(n:number)=>bytes(n>>>8,n)
const u32=(n:number)=>bytes(n>>>24,n>>>16,n>>>8,n)
const ints=(...ns:number[])=>concat(...ns.map(u32))
const zeros=(n:number)=>new Uint8Array(n)
const box=(name:string,...parts:Bytes[])=>concat(u32(8+parts.reduce((n,v)=>n+v.length,0)),ascii(name),...parts)
const full=(name:string,flags:number,...parts:Bytes[])=>box(name,u32(flags),...parts)
const unity=ints(0x10000,0,0,0,0x10000,0,0,0,0x40000000)
export function pack(samples:Sample[],config:Bytes|undefined,{ width,height,fps }:{ width:number;height:number;fps:number }){
  const n=samples.length
  if(!config?.length||config[0]!==1||!n||!samples[0]?.key)throw Error('缺少首帧或编码信息。')
  if(samples.some((s,i)=>Math.abs(s.time-Math.round(i*1e6/fps))>1||!s.data.length))throw Error('编码帧序异常，请尝试其他浏览器。')
  const ftyp=box('ftyp',ascii('isom'),u32(512),ascii('isomiso2avc1mp41'))
  const scale=fps*1000,duration=n*1000
  const mvhd=full('mvhd',0,ints(0,0,scale,duration,65536),u16(256),zeros(10),unity,zeros(24),u32(2))
  const tkhd=full('tkhd',7,ints(0,0,1,0,duration),zeros(16),unity,ints(width*65536,height*65536))
  const mdhd=full('mdhd',0,ints(0,0,scale,duration),u16(0x55c4),u16(0))
  const hdlr=full('hdlr',0,u32(0),ascii('vide'),zeros(12),ascii('Alca Video'),bytes(0))
  const vmhd=full('vmhd',1,zeros(8))
  const dinf=box('dinf',full('dref',0,u32(1),full('url ',1)))
  const avc1=box('avc1',zeros(6),u16(1),zeros(16),u16(width),u16(height),ints(0x480000,0x480000,0),u16(1),zeros(32),u16(24),u16(65535),box('avcC',config))
  const stsd=full('stsd',0,u32(1),avc1)
  const stts=full('stts',0,ints(1,n,1000))
  const keys=samples.flatMap((s,i)=>s.key?[i+1]:[])
  const stss=full('stss',0,ints(keys.length,...keys))
  const stsc=full('stsc',0,ints(1,1,n,1))
  const stsz=full('stsz',0,ints(0,n,...samples.map(s=>s.data.length)))
  function moov(offset:number){
    const stbl=box('stbl',stsd,stts,stss,stsc,stsz,full('stco',0,ints(1,offset)))
    return box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,box('minf',vmhd,dinf,stbl))))
  }
  const metadata=moov(ftyp.length+moov(0).length+8)
  const size=samples.reduce((v,s)=>v+s.data.length,8)
  return new Blob([ftyp,metadata,u32(size),ascii('mdat'),...samples.map(s=>s.data)],{ type:'video/mp4' })
}
export async function exportVideo(frames:number,paint:(cv:HTMLCanvasElement,frame:number)=>boolean,
  signal:AbortSignal,progress:(n:number,d:number)=>void){
  return encodeSlot(signal,()=>encodeVideo(frames,paint,signal,progress))
}
async function encodeVideo(frames:number,paint:(cv:HTMLCanvasElement,frame:number)=>boolean,
  signal:AbortSignal,progress:(n:number,d:number)=>void){
  if(!globalThis.VideoEncoder)throw Error('此浏览器不能编码 MP4，请使用支持 WebCodecs 的 Chrome。')
  const canvas=document.createElement('canvas'),width=1080,height=1920,fps=24
  canvas.width=width;canvas.height=height
  const settings:VideoEncoderConfig={ codec:'avc1.420028',width,height,framerate:fps,bitrate:5200000,latencyMode:'realtime',avc:{ format:'avc' } }
  const support=await VideoEncoder.isConfigSupported(settings)
  if(!support.supported)throw Error('当前系统无法编码 H.264，已保留分镜。')
  const samples:Sample[]=[]
  let config:Bytes|undefined,fault:DOMException|undefined
  const encoder=new VideoEncoder({ output(chunk,meta){
    const desc=meta?.decoderConfig?.description
    if(desc){
      const bytes=ArrayBuffer.isView(desc)?new Uint8Array(desc.buffer,desc.byteOffset,desc.byteLength):new Uint8Array(desc)
      config=bytes.slice()
    }
    const data=new Uint8Array(chunk.byteLength)
    chunk.copyTo(data)
    samples.push({ data,time:chunk.timestamp,key:chunk.type==='key' })
  },error(e){fault=e} })
  try{
    encoder.configure(settings)
    for(let frame=0;frame<frames;frame++){
      signal.throwIfAborted()
      if(fault)throw fault
      const key=paint(canvas,frame)
      const item=new VideoFrame(canvas,{ timestamp:Math.round(frame*1e6/fps),duration:Math.round(1e6/fps) })
      try{encoder.encode(item,{ keyFrame:key })}finally{item.close()}
      if(encoder.encodeQueueSize>3||frame%6===0){
        progress(frame+1,frames)
        do{
          await new Promise(resolve=>setTimeout(resolve,4))
          if(fault)throw fault
          signal.throwIfAborted()
        }while(encoder.encodeQueueSize>3)
      }
    }
    await encoder.flush()
    if(fault)throw fault
    if(samples.length!==frames)throw Error('视频编码未完成。')
    signal.throwIfAborted()
    return pack(samples,config,{ width,height,fps })
  }finally{if(encoder.state!=='closed')encoder.close()}
}
