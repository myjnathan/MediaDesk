/** Local opening-line reader. Nothing enters the conversation or an upload queue. */
import { useEffect, useRef, useState } from 'react'
import css from './MuseCaptions.module.css'

type Result = {
  ok: boolean
  error?: string
  text?: string
  origin?: string
  timing?: string
  noTrack?: boolean
  files?: { file: string; modified: number; size: number }[]
}
type Host = { mediaDeskMedia?: (payload: object) => Promise<Result> }
type Source = 'subtitle' | 'video' | 'ocr' | 'zh-CN' | 'en-US'

/** @param props - Bound to one foreground composer. @returns A local result, never an automatic send. */
export function MuseCaptions({ close }: { close: () => void }) {
  const picker = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const [videos, list] = useState<NonNullable<Result['files']>>([])
  const [video, remember] = useState<File | string>()
  useEffect(() => {
    let active = true
    const bridge = (window as Window & Host).mediaDeskMedia
    if (bridge) void bridge({ op: 'list' }).then((reply) => {
      if (active && reply.ok) list(reply.files?.filter(item => item.file.endsWith('.mp4')) ?? [])
    }, () => { /* Manual file selection remains available. */ })
    return () => { active = false }
  }, [])
  const [name, select] = useState('')
  const [result, show] = useState<Result>()
  const [progress, update] = useState('')
  const [copied, copy] = useState('')
  const read = async (file: File | string, source: Source) => {
    if (busy.current) return
    busy.current = true
    update(source === 'ocr' ? '正在查看前 30 秒的画面…' : source.startsWith('zh') || source.startsWith('en') ? '正在本机转写…' : '正在查找字幕…')
    copy(''); show(undefined); select(typeof file === 'string' ? '本机副本 · ' + file.slice(10, 18) : file.name)
    remember(undefined)
    try {
      const limit = source === 'subtitle' ? 2 : 128
      if (typeof file !== 'string' && (!file.size || file.size > limit * 1024 * 1024)) {
        show({ ok: false, error: '请选择非空且不超过 ' + String(limit) + ' MB 的文件。' })
        return
      }
      if (source !== 'subtitle') remember(file)
      const bridge = (window as Window & Host).mediaDeskMedia
      if (!bridge) throw Error()
      const input = typeof file === 'string' ? { file } : { bytes: new Uint8Array(await file.arrayBuffer()) }
      show(await bridge({ op: 'firstCue', ...input, source }))
    } catch { show({ ok: false, error: '未能读取这份文件，请重新选择。' }) }
    finally { busy.current = false; update('') }
  }
  return <section aria-label="本机字幕" className={css.reader} onKeyDown={(e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close() }
  }}>
    <div className={css.line}><strong>首条字幕</strong><button type="button" onClick={close}>收起字幕</button></div>
    <input hidden ref={picker} type="file" accept=".srt,.vtt,.mp4,.mov,.m4v" onChange={(e) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) void read(file, /\.(srt|vtt)$/i.test(file.name) ? 'subtitle' : 'video')
    }} />
    <div className={css.line}>
      <button type="button" className={css.primary} disabled={!!progress} onClick={() => { picker.current?.click() }}>
        {name ? '换一份素材' : '选择视频或字幕'}
      </button>
      <span>{name || 'MP4、MOV、SRT、VTT'}</span>
    </div>
    {videos.length > 0 && <select aria-label="从视频副本中选择" value={typeof video === 'string' ? video : ''} disabled={!!progress}
      onChange={(e) => { if (e.target.value) void read(e.target.value, 'video') }}>
      <option value="" disabled>从视频副本中选择</option>
      {videos.map(item => <option key={item.file} value={item.file}>{new Date(item.modified).toLocaleString('zh-CN')} · {Math.ceil(item.size / 1024)} KB · {item.file.slice(10, 18)}</option>)}
    </select>}
    <div aria-live="polite">
      {progress && <p>{progress}</p>}
      {result?.noTrack && <p>没有读到文字字幕轨。可选择外挂字幕，或检查前 30 秒的画面和声音。</p>}
      {result?.error && <p>{result.error}</p>}
      {result?.text && <>
        <p>{result.origin}　<time>{result.timing}</time></p>
        <blockquote>{result.text}</blockquote>
        <button type="button" onClick={() => {
          void navigator.clipboard.writeText(result.text ?? '').then(() => { copy('已复制') }, () => { copy('请选中文字复制') })
        }}>{copied || '复制文字'}</button>
      </>}
    </div>
    {video && !progress && (result?.noTrack || !result?.ok || result.origin?.includes('画面') || result.origin?.includes('转写')) && <>
      <p>画面识别只检查画面下半部，每秒两帧。语音转写需本机已有语言模型。</p>
      <div className={css.actions}>
        <button type="button" onClick={() => { void read(video, 'ocr') }}>识别画面</button>
        <button type="button" onClick={() => { void read(video, 'zh-CN') }}>转写普通话</button>
        <button type="button" onClick={() => { void read(video, 'en-US') }}>转写英语</button>
      </div>
    </>}
    {!result && !progress && <p>只在本机读取，不会上传。视频上限 128 MB，字幕上限 2 MB。</p>}
  </section>
}
