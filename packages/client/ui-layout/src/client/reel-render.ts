type ReelImage={ image:ImageBitmap;sha:string;id:string;background:ReturnType<typeof edgeColor> }
import { seek } from './reel-plan.ts'
export const hash=async (bytes:ArrayBuffer)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')
export async function images(files:string[],read:(file:string)=>Promise<File>,signal:AbortSignal){
  let pixels=0
  const urls:ReelImage[]=[],seen=new Set()
  try{
    for(const id of files){
      signal.throwIfAborted()
      const blob=await read(id)
      if(!blob.size||blob.size>8388608)throw Error('单张图片应在 8 MB 以内。')
      const bytes=await blob.arrayBuffer()
      const view=new DataView(bytes)
      if(bytes.byteLength<33||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(12)!==0x49484452)throw Error('请检查素材格式。')
      const w=view.getUint32(16),h=view.getUint32(20)
      if(!w||!h||w>4096||h>4096||w*h>8192000||(pixels+=w*h)>24000000)throw Error('原图过大，请先使用缩小的副本。')
      const sha=await hash(bytes)
      if(seen.has(sha))throw Error('图组中有重复内容，请先核对。')
      seen.add(sha)
      const image=await createImageBitmap(blob)
      urls.push({ image,sha,id,background:edgeColor(image) })
      signal.throwIfAborted()
      if(image.width!==w||image.height!==h)throw Error('无法核对图片方向。')
    }
    return urls
  }catch(e){release(urls);throw e}
}
function edgeColor(pic:ImageBitmap){
  const cv=document.createElement('canvas')
  cv.width=cv.height=1
  const ctx=cv.getContext('2d')
  if(!ctx)throw Error('画布不可用')
  ctx.drawImage(pic,0,0,Math.min(32,pic.width),Math.min(32,pic.height),0,0,1,1)
  const [r=0,g=0,b=0,a=0]=ctx.getImageData(0,0,1,1).data
  const dark=(r*299+g*587+b*114)<125000
  return { color:a>=240?'rgb('+[r,g,b].join(',')+')':'white',bar:a>=240&&dark?'#ffbc7b':'#08586c',track:a>=240&&dark?'#ffffff33':'#0e182529' }
}
export function release(images:ReelImage[]){for(const item of images)item.image.close()}
export function draw(cv:HTMLCanvasElement,cut:Parameters<typeof seek>[0],imgs:ReelImage[],frame:number){
  const clip=seek(cut,frame),img=imgs[clip.index]
  if(!img||clip.file!==img.id)throw Error('顺序已变化，已停止导出。')
  const c=cv.getContext('2d',{ alpha:false })
  if(!c)throw Error('画布不可用')
  const pic=img.image,scale=Math.min(1080/pic.width,1440/pic.height)
  const w=Math.round(pic.width*scale),h=Math.round(pic.height*scale)
  const bg=img.background
  c.fillStyle=bg.color;c.fillRect(0,0,1080,1920)
  c.drawImage(pic,Math.round((1080-w)/2),Math.round((1920-h)/2),w,h)
  const n=cut.clips.length
  const dx=(936-12*(n-1))/n
  for(const [i,item] of cut.clips.entries()){
    const x=72+i*(dx+12)
    c.fillStyle=bg.track;c.fillRect(x,154,dx,5)
    c.fillStyle=bg.bar;c.fillRect(x,154,dx*Math.min(1,Math.max(0,(frame+1-item.start)/(item.end-item.start))),5)
  }
  return frame===clip.start
}
