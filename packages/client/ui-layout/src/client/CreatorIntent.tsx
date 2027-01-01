import tools from './Production.module.css'
import { Lesson } from './Lesson.tsx'
import { Radar } from './Radar.tsx'
import { Mission } from './Mission.tsx'
import { citationPages } from './card-edit.ts'
import { inspectMedia } from './media-audit.ts'
import { useId,useState, useEffect,useRef } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import { accountLabel, type Work, type Copy } from './studio-store.ts'
import { readStyles } from './style-notebook.ts'
import { advise, compose, oneOff, usableRules } from './creator-intent.ts'
import { zh } from './locales/creator-intent.ts'
import css from './EditionDesk.module.css'

type Props = {
  layout: AppFrameProps
  work: Work
  text: Copy
  media: string[]
  disabled: boolean
  movie?:(file:File)=>void
  identity?:string
  locate?: (index:number) => void
}

function MediaAudit({ media,locate,disabled }:Pick<Props,'media'|'locate'|'disabled'>){
  const [busy,wait]=useState(false)
  const [result,show]=useState<Awaited<ReturnType<typeof inspectMedia>>>()
  const pending=useRef<AbortController|undefined>(undefined)
  useEffect(()=>()=>pending.current?.abort(),[])
  async function run(){
    pending.current?.abort()
    const task=new AbortController()
    pending.current=task
    wait(true)
    show(undefined)
    try{
      const hints=await inspectMedia(media,task.signal)
      if(!task.signal.aborted)show(hints)
    }catch{
      if(!task.signal.aborted)show([{ index:0,message:'无法核验' }])
    }finally{if(!task.signal.aborted)wait(false)}
  }
  return <div className={css.desk}>
    <button type="button" disabled={disabled} onClick={()=>{
      if(!busy)void run()
      else{pending.current?.abort();wait(false)}
    }}>{busy?'取消检查':'检查实际画面'}</button>
    {result&&<small role="status">已检查 {media.length} 份素材，视频抽查五处。{!result.length&&'采样未发现明显异常。'}</small>}
    {result?.map(({ index,message })=><button key={String(index)+message} type="button"
      disabled={disabled||!locate} onClick={()=>locate?.(index)}>素材 {index+1} · {message}</button>)}
  </div>
}

function PageCheck({ text, media, locate, disabled }: Pick<Props, 'text'|'media'|'locate'|'disabled'>) {
  if (!media.length || !media.every(file=>/\.(png|jpe?g)$/i.test(file))) return null
  const count = /(?:^|共|一共|全套|合计|总计|用|[，。！：\s])([1-9]\d?)\s*张(?:图|卡|知识卡|照片)/u.exec(text.title + '\n' + text.body)
  const mismatch = count && Number(count[1]) !== media.length
  const repeated = media.map((file,i)=>({ i, first:media.indexOf(file) })).filter(row=>row.i!==row.first)
  if (!mismatch && !repeated.length) return null
  return <div className={css.desk} role="status">
    {mismatch && <small>文案提到 {count[1]} 张，实际有 {media.length} 张，请核对。</small>}
    {repeated.map(({ i,first })=><button key={i} type="button" disabled={disabled || !locate}
      onClick={()=>locate?.(i)}>第 {i+1} 张与第 {first+1} 张重复 · 查看</button>)}
  </div>
}

function snapshot({ channel, edition }: Work) {
  try {
    return usableRules(readStyles(edition && { channel, account: edition.account }), channel)
  } catch { return null }
}

function Impact({ work, text, media, quote }: Pick<Props, 'work' | 'text' | 'media'> & { quote: string }) {
  const [pages, show] = useState<Awaited<ReturnType<typeof citationPages>>>()
  const key = JSON.stringify(media)
  useEffect(() => {
    const pending = new AbortController()
    void citationPages(JSON.parse(key) as string[], quote, pending.signal).then((result) => {
      if (!pending.signal.aborted) show(result)
    }, () => { /* The initiating view was closed. */ })
    return () => { pending.abort() }
  }, [key, quote])
  const match = (copy: Copy) => [copy.title, copy.body, copy.tags].some(value => value.includes(quote))
  const versions = work.revisions.filter(match).map(r => r.version)
  return <small role="status">
    {zh.removed} {zh.impact}《{text.title || zh.title}》。
    {match(text) && zh.exact + '。'}
    {versions.length > 0 && zh.revisions + ' ' + versions.join('、') + '。'}
    {!pages && zh.checking}
    {pages && pages.matches.length > 0 && zh.pages + ' ' + pages.matches.join('、') + '。'}
    {pages && pages.unknown.length > 0 && zh.unreadable + ' ' + pages.unknown.join('、') + '。'}
    {zh.unknown}
  </small>
}

/** @param props - Current calendar work, using the same exact profile as the author and editor.
 * @returns A read-only list with no insertion or learning from calendar notes.
 */
export function CalendarPreferences({ work }: { work: Work }) {
  const [rules, refresh] = useState(() => snapshot(work))
  useEffect(() => {
    const sync = () => { refresh(snapshot(work)) }
    window.addEventListener('storage', sync)
    window.addEventListener('alca:styles-changed', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('alca:styles-changed', sync)
    }
  }, [work])
  const pin = work.edition
  return <details>
    <summary>{zh.calendar} · {work.channel}{pin && ' · ' + accountLabel(pin.account,pin.name)}</summary>
    {rules === null ? zh.unavailable : rules.length === 0 ? zh.empty : rules.map(r =>
      <p key={r.kind}>{r.kind.startsWith('manual-') ? zh.manual : zh.adopted} · {r.text}</p>)}
    <small>{zh.manage}</small>
  </details>
}

/** @param props - Current session's visible work and the draft insertion slot.
 * @returns A voluntary, in-memory brief. The editor key resets it when the target changes.
 */
export function CreatorIntent({ layout, work, text, media, disabled, locate,identity,movie }: Props) {
  const group=useId()
  const [words, write] = useState('')
  const [evidence, cite] = useState('')
  const [dissent, differ] = useState('')
  const [withdrawn, mark] = useState('')
  const [rules, refresh] = useState<ReturnType<typeof snapshot>>([])
  const [include, select] = useState(false)
  const [notice, report] = useState('')
  useEffect(() => {
    const sync = () => {
      const next = snapshot(work)
      if (JSON.stringify(rules) === JSON.stringify(next)) return
      refresh(next)
      select(false)
      if (include) report(zh.stale)
    }
    window.addEventListener('storage', sync)
    window.addEventListener('alca:styles-changed', sync)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('alca:styles-changed', sync)
    }
  }, [work, rules, include])
  const plan = advise(words)
  const once = oneOff(words)
  const chosen = include && !once && rules ? rules : []
  const pin = work.edition
  const prompt = compose({ words, evidence, dissent }, chosen, work.channel)
  const load = () => {
    const next = snapshot(work)
    if (JSON.stringify(next) !== JSON.stringify(rules)) select(false)
    refresh(next)
  }
  return <>
    {!!media.length&&media.every(f=>/\.(png|jpe?g|mp4)$/i.test(f))&&
      <MediaAudit key={JSON.stringify([work.id,media])} media={media} disabled={disabled} {...(locate&&{ locate })}/>}
    {identity&&<div className={tools.bench} onKeyDown={(e)=>{
      if(e.key!=='Escape'||e.nativeEvent.isComposing||e.defaultPrevented)return
      const active=e.currentTarget.querySelector('details[open]')
      if(!(active instanceof HTMLDetailsElement))return
      e.stopPropagation();e.preventDefault()
      active.open=false
      active.querySelector('summary')?.focus()
    }}>
      <Mission group={group} key={JSON.stringify([identity,text.title,text.body,text.tags,media])} scope={identity} channel={work.channel}
        files={media} layout={layout} text={text} disabled={disabled}/>
      <Radar key={'sources:'+identity} group={group} layout={layout} disabled={disabled}/>
      {movie&&<Lesson key={'movie:'+identity} group={group} title={text.title} disabled={disabled} create={movie}/>}
    </div>}
    <PageCheck text={text} media={media} disabled={disabled} {...(locate && { locate })}/>
    <details className={css.desk} data-brief="" onToggle={(event) => { if (event.currentTarget.open) load() }}>
      <summary>{zh.title}</summary>
      <fieldset disabled={disabled} onChange={() => { report('') }} onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) e.preventDefault()
      }}>
        <legend>{work.channel}{pin && ' · ' + accountLabel(pin.account,pin.name)}</legend>
        <input autoComplete="off" aria-label={zh.words} placeholder={zh.placeholder} value={words} maxLength={1200}
          onChange={(e) => { write(e.target.value); if (oneOff(e.target.value)) select(false) }}/>
        {words.trim() && <p><strong>{zh.suggestion} · {plan.format}</strong>　{plan.reason}</p>}
        <details>
          <summary>{zh.optional}</summary>
          <input autoComplete="off" aria-label={zh.evidence}
            placeholder={zh.evidence} maxLength={1200} value={evidence}
            onChange={(e) => { cite(e.target.value); mark(e.target.value ? '' : evidence.trim()) }}/>
          {evidence && <button type="button" onClick={() => { cite(''); mark(evidence.trim()); report('') }}>{zh.withdraw}</button>}
          <input autoComplete="off" aria-label={zh.dissent}
            placeholder={zh.dissent} maxLength={600} value={dissent}
            onChange={(e) => { differ(e.target.value) }}/>
        </details>
        {withdrawn && <Impact key={JSON.stringify([withdrawn,media])} quote={withdrawn} work={work} media={media} text={text}/>}
        {once ? <small>{zh.once}</small> : rules === null ? <small>{zh.unavailable}</small> : rules.length > 0 && <>
          <label><input type="checkbox" checked={include} onChange={(e) => { select(e.target.checked) }}/>{zh.styles}</label>
          {rules.map(r => <small key={r.kind}>{r.kind.startsWith('manual-') ? zh.manual : zh.adopted} · {r.text}</small>)}
        </>}
        <div onClickCapture={(e) => {
          if (!chosen.length || JSON.stringify(snapshot(work)) === JSON.stringify(rules)) return
          e.stopPropagation()
          e.preventDefault()
          load()
          report(zh.stale)
        }}>
          {layout.renderSlot('shell.prompt', { label: zh.insert, prompt, completed: (ok) => { report(ok ? zh.done : zh.failed) } })}
        </div>
        {notice && <small role="status">{notice}</small>}
      </fieldset>
    </details></>
}
