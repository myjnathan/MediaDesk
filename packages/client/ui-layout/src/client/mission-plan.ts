import type { Copy } from './studio-store.ts'
import { advise } from './creator-intent.ts'

export function assess(text:Copy,files:string[]){
  const issues:string[]=[]
  if(!text.title.trim())issues.push('缺标题')
  if(!text.body.trim())issues.push('缺正文')
  if(!files.length)issues.push('尚未添加素材')
  if(new Set(files).size!==files.length)issues.push('存在重复素材')
  return issues
}

export function route(words:string){
  if(advise(words).format==='视频'||/剪映|剪辑/.test(words))return '剪映专员 · 先回读工程断点，再按官方连接器能力续剪副本'
  if(/修图|调色|曝光|照片|裁剪/i.test(words))return '修图专员 · 先对照当前照片与最新副本，再调整选中页'
  return '图文专员 · 使用当前稿内置接口，按顺序编排文案与画面'
}

export function outline(text:Copy,words:string,count:number){
  const lines=[text.title,...text.body.split(/[。！？\n]+/u)].map(s=>s.trim()).filter(Boolean)
  if(!lines.length)lines.push(words)
  const n=count||Math.min(lines.length,6)
  return Array.from({ length:n },(_,i)=>{
    const label=i===0?'开场':i===n-1?'收束':'展开'
    const start=Math.floor(i*lines.length/n)
    const end=Math.floor((i+1)*lines.length/n)
    return String(i+1)+' · '+label+'  '+(lines.slice(start,end).join('。')||lines[start]||'待补充').slice(0,76)
  })
}
