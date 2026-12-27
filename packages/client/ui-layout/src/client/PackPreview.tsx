import { useEffect, useState } from 'react'
import { selectedPackImages } from './pack-files.ts'
import css from './MusePreview.module.css'

function Card({ file }: { file:File }) {
  const [source,set] = useState('')
  useEffect(()=>{
    const url = URL.createObjectURL(file)
    set(url)
    return ()=>{ URL.revokeObjectURL(url) }
  },[file])
  return <img src={source || undefined} loading="lazy" alt={file.name}/>
}

function Text({ file }: { file:File }) {
  const [text,show] = useState('')
  useEffect(()=>{
    let active = true
    void file.text().then((value)=>{ if (active) show(value) },()=>{ if (active) show('无法读取文案。') })
    return ()=>{ active=false }
  },[file])
  return <details><summary>{file.name}</summary><pre>{text}</pre></details>
}

/** @returns A read-only ZIP contact sheet with explicit handover to the work editor. */
export function PackPreview({ files,disabled,submit }: { files:File[]; disabled:boolean; submit:(files:File[])=>void }) {
  const [chosen,choose] = useState(()=>selectedPackImages(files))
  const images = files.filter(file=>file.type.startsWith('image/'))
  const docs = files.filter(file=>file.type.startsWith('text/'))
  return <>
    <div className={css.content}>
      <p>发布包 · {images.length} 张图片 · {docs.length} 份文案</p>
      {docs.map(file=><Text key={file.name} file={file}/>)}
      <div className={css.cards}>{images.map(file=>
        <label key={file.name}>
          <Card file={file}/>
          <span><input type="checkbox" aria-label={'选择 ' + file.name} checked={chosen.includes(file)}
            onChange={()=>{ choose(chosen.includes(file) ? chosen.filter(item=>item!==file) : [...chosen,file]) }}/>
          {file.name}</span>
        </label>)}</div>
    </div>
    <footer>
      <small>已选 {chosen.length} 张 · 按文件名排序</small>
      <button type="button" onClick={()=>{ choose(selectedPackImages(files)) }}>恢复默认</button>
      <button type="button" disabled={disabled || !chosen.length || chosen.length>60}
        onClick={()=>{ submit(images.filter(f=>chosen.includes(f))) }}>加入当前作品</button>
    </footer>
  </>
}
