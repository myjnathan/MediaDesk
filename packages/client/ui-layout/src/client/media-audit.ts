import { readCopy } from './studio-media.ts'

const side=48
const points=[0.05,0.25,0.5,0.75,0.95]
function sample(source:CanvasImageSource){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=side
  const ctx=canvas.getContext('2d',{ willReadFrequently:true })
  if(!ctx)throw Error()
  ctx.drawImage(source,0,0,side,side)
  return ctx.getImageData(0,0,side,side).data
}

function loaded(el:HTMLVideoElement,event:string,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    const done=()=>{
      clearTimeout(timer)
      el.removeEventListener(event,ready)
      el.removeEventListener('error',fail)
      signal.removeEventListener('abort',fail)
    }
    const ready=()=>{done();resolve()}
    const fail=()=>{done();reject(Error())}
    const timer=setTimeout(fail,6000)
    el.addEventListener(event,ready)
    el.addEventListener('error',fail)
    signal.addEventListener('abort',fail)
    if(signal.aborted)fail()
  })
}
async function frames(file:File,signal:AbortSignal){
  const el=document.createElement('video')
  const url=URL.createObjectURL(file)
  try{
    el.muted=true
    el.preload='auto'
    el.src=url
    await loaded(el,'loadeddata',signal)
    if(!Number.isFinite(el.duration)||el.duration<=0||!el.videoWidth)throw Error()
    const rows=[]
    for(const at of points){
      signal.throwIfAborted()
      el.currentTime=at*el.duration
      await loaded(el,'seeked',signal)
      rows.push(sample(el))
    }
    return { rows,duration:el.duration }
  }finally{
    el.removeAttribute('src')
    el.load()
    URL.revokeObjectURL(url)
  }
}

/** @param rows - Five video samples or a single decoded image.
 * @param duration - Actual video length in seconds, zero for a photograph.
 * @returns Sampling hints, never a verdict on editorial quality.
 */
export function inspectFrames(rows:Uint8ClampedArray[],duration:number){
  const messages:string[]=[]
  if(rows.length!==(duration?5:1))throw Error()
  let movement=0
  for(const [index,data] of rows.entries()){
    if(data.length!==side*side*4)throw Error()
    let visible=0,sum=0,min=255,max=0
    const prev=rows[index-1]
    for(let i=0;i<data.length;i+=4){
      if((data[i+3]??0)<=16)continue
      const lum=0.299*(data[i]??0)+0.587*(data[i+1]??0)+0.114*(data[i+2]??0)
      visible++
      min=Math.min(min,lum)
      max=Math.max(max,lum)
      sum+=lum
      if(prev)for(let j=i;j<i+3;j++)movement+=Math.abs((prev[j]??0)-(data[j]??0))
    }
    const time=duration?(duration*(points[index]??0)).toFixed(2)+' 秒 · ':''
    const reason=visible<side*side*0.02?'几乎全透明':sum/visible<18?'过暗':sum/visible>240?'过亮':max-min<4?'接近纯色':''
    if(reason)messages.push(time+reason)
  }
  if(duration&&movement/(side*side*3*4)<2)messages.push('五处画面变化很小，请检查是否卡帧')
  return messages
}

/** @param files - Files on the visible draft, in page order.
 * @param signal - Cancel on navigation or edits.
 * @returns Per-page observations, including any decode failures.
 */
export async function inspectMedia(files:string[],signal:AbortSignal){
  const seen=new Map<string,number>()
  const hints:{ index:number;message:string }[]=[]
  for(const [index,name] of files.entries()){
    signal.throwIfAborted()
    try{
      const file=await readCopy(name)
      signal.throwIfAborted()
      if(/\.mp4$/i.test(name)){
        const { rows,duration }=await frames(file,signal)
        for(const message of inspectFrames(rows,duration))hints.push({ index,message })
      }else{
        const image=await createImageBitmap(file)
        try{
          const data=sample(image)
          const signature=data.join(',')
          const first=seen.get(signature)
          if(first!==undefined)hints.push({ index,message:'与第 '+String(first+1)+' 张采样相同' })
          else seen.set(signature,index)
          for(const message of inspectFrames([data],0))hints.push({ index,message })
        }finally{image.close()}
      }
    }catch{
      signal.throwIfAborted()
      hints.push({ index,message:'无法核验，请检查文件或编码' })
    }
  }
  return hints
}
