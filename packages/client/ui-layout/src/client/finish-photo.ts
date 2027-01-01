import { editorPrompt } from './EditorHandoff.ts'
import { media,readCopy } from './studio-media.ts'

export function nextCaption(caption:string){
  const step=editorPrompt('caption',{ copy:'',a:'',b:'',caption })
  return step?step+' 如工程或轨道不一致立即停止。成功后再用 inspect 核验手改剪点与最新字幕，未核验不导出。':''
}

export async function finish(file:string,light:number,signal:AbortSignal){
  const image=await createImageBitmap(await readCopy(file))
  try{
    signal.throwIfAborted()
    const canvas=document.createElement('canvas')
    canvas.width=image.width
    canvas.height=image.height
    const ctx=canvas.getContext('2d')
    if(!ctx)throw Error()
    ctx.filter='brightness('+String(100+light)+'%)'
    ctx.drawImage(image,0,0)
    const blob=await new Promise<Blob>((resolve,reject)=>{ canvas.toBlob((b)=>{ if(b)resolve(b);else reject(Error()) },'image/png') })
    const bytes=new Uint8Array(await blob.arrayBuffer())
    signal.throwIfAborted()
    const { file:after }=await media({ op:'image',bytes })
    signal.throwIfAborted()
    if(!after||after===file)throw Error()
    return after
  }finally{image.close()}
}
