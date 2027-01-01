import { metricText } from './account-report.ts'
import { useStudioEvent } from './useStudioEvent.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { latest, reviseWork, type Work } from './studio-store.ts'
import { commission,commissionStatus,commissionedCopy,control,attachPost, editionRecords, ingest, loadBook, review, revoke, saveBook } from './edition-book.ts'

function readFile(file: File): Promise<unknown> {
  if (file.size > 65536) throw Error('文件超过 64 KB。')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') { reject(Error('无法读取文本。')); return }
      try { resolve(JSON.parse(reader.result)) }
      catch { reject(Error('无法解析 JSON。')) }
    }
    reader.onerror = () => { reject(Error('读取文件失败。')) }
    reader.readAsText(file)
  })
}

const metrics = {
  learn: { label:'练习成功率', goal:'学会', definition:'独立尝试次数和成功次数', action:'在练习前加一个示范步骤', alternative:'也可能是例题本身更难' },
  reference: { label:'查阅命中率', goal:'查阅', definition:'查找次数和找到答案的次数', action:'把最常查的问题提前到开头', alternative:'也可能是读者使用了不同的搜索词' },
  discussion: { label:'讨论回应率', goal:'讨论', definition:'有效提问数和得到回应的问题数', action:'把结尾的宽泛提问改成一个具体的选择题', alternative:'也可能是观察期太短' },
}
type Goal = keyof typeof metrics

function PracticeNote({ body, apply, practice }: { body: string; practice:boolean; apply: (text: string) => void }) {
  const [text, edit] = useState('')
  const note = text.trim()
  const label=practice?'自己补充练习':'自己补充下一稿内容'
  return <>
    <input aria-label={label} placeholder={label} value={text} maxLength={1000}
      onChange={(e) => { edit(e.target.value) }}/>
    <button type="button" disabled={!note || body.includes(note) || body.length + note.length + 2 > 50000}
      onClick={() => { apply(note) }}>{practice?'把练习加到当前稿':'加到当前稿'} · 另存新版</button>
  </>
}

/**
 * The author supplies historical post IDs. Opening this view never contacts a platform.
 * @param props - Account copy and a command to save a new revision.
 * @returns Local post links, authorized imports and revision metrics.
 */
export function EditionReview({ work, update }: { work: Work; update: (next: Work) => void }) {
  const current = latest(work)
  const [version, select] = useState(current.version)
  const [id, edit] = useState('')
  const [goal,setGoal]=useState<Goal>('learn')
  const [permission, allow] = useState(false)
  const [busy, wait] = useState(false)
  const [notice, report] = useState('')
  const [book, show] = useState(() => {
    try { return loadBook() } catch { return undefined }
  })
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    const refresh = () => {
      try { show(loadBook()) } catch { show(undefined) }
      allow(false)
    }
    window.addEventListener('storage', refresh)
    return () => { active.current = false; window.removeEventListener('storage', refresh) }
  }, [])
  const result = book && work.edition ? review(book, work, version) : undefined
  const applyPractice = useStudioEvent((exercise: string,delegated=false) => {
    if (!active.current || !result || version !== current.version || !exercise) return
    if(delegated&&current.body.includes(exercise))return
    // A storage notification may still be queued when the author clicks.
    try {
      const fresh = loadBook()
      const source = review(fresh, work, version)
      if ((delegated&&commissionedCopy(fresh,work,version)!==exercise)||source?.batch.id !== result.batch.id ||
        JSON.stringify(source.sample) !== JSON.stringify(result.sample)) {
        show(fresh)
        allow(false)
        report('反馈已撤回或更改，未写入练习。')
        return
      }
    } catch {
      show(undefined)
      return
    }
    update(reviseWork(work, { ...current, body: current.body + '\n\n' + exercise }))
  })
  if (!book || !work.edition) return <p role="alert">交付记录不可用，已保留原数据。</p>
  const { posts, prepared } = editionRecords(book, work)
  const versions = [...new Set([...work.revisions, ...posts, ...prepared].map(v => v.version))].sort((a,b) => b - a)
  const post = posts.find(p => p.version === version)
  const ready = prepared.find(p => p.version === version)
  const misses = result ? result.sample.attempts - result.sample.successes : 0
  const selectedGoal=result ? result.sample.goal??'learn' : goal
  const metric=metrics[selectedGoal]
  const mandate=commission(book,work)
  const status=mandate&&commissionStatus(mandate)
  const candidate=commissionedCopy(book,work,version)
  const template = { source: '', date: new Date().toISOString().slice(0,10),
    records: [{ ...post, goal:selectedGoal, attempts: 0, successes: 0 }] }
  function change(transform: (before: NonNullable<typeof book>) => NonNullable<typeof book>, success: string) {
    if (!book || !active.current) return
    try {
      const next = transform(book)
      saveBook(book, next)
      show(next)
      report(next === book ? '记录已存在，未重复计数。' : success)
    } catch (e) { report(e instanceof Error && !(e instanceof DOMException) ? e.message : '未保存，请检查本机空间。') }
  }
  async function upload(file: File) {
    if (!permission || busy) return
    allow(false)
    wait(true)
    try {
      const raw = await readFile(file)
      change((before) => {
        const next=ingest(before,raw,permission)
        const selected=review(next,work,version)
        if(!selected || (selected.sample.goal??'learn')!==selectedGoal ||
          !(raw as { records:{ work:string;version:number }[] }).records.some(r=>r.work===work.id&&r.version===version)){
          throw Error('文件与当前账号稿、版本或反馈目标不一致。')
        }
        return next
      }, '已导入，按登记的历史版本统计。')
    } catch (e) { report(e instanceof Error ? e.message : '读取失败。') }
    finally { wait(false) }
  }
  return <fieldset disabled={busy}>
    <legend>交付与复盘</legend>
    <select aria-label="复盘版本" value={version} onChange={(e) => {
      select(Number(e.target.value)); setGoal('learn'); edit(''); report(''); allow(false)
    }}>
      {versions.map(v => <option key={v} value={v}>版本 {v} · {work.revisions.find(r => r.version === v)?.title ?? '历史记录'}
        {v === current.version && ' · 当前稿'}{posts.some(p => p.version === v) && ' · 已登记'}</option>)}
    </select>
    {ready ? <small>官网准备记录 · {new Date(ready.time).toLocaleString()} · {ready.files.length} 份素材，未确认发布</small>
      : <small>此版本没有官网准备记录。</small>}
    {post ? <small>作者登记 · {post.post} · 未向平台查询</small> : work.revisions.some(r => r.version === version) && <>
      <input aria-label="平台帖子 ID" value={id} onChange={(e) => { edit(e.target.value) }} placeholder="已发布的帖子 ID" maxLength={96}/>
      <button type="button" disabled={!id.trim()} onClick={() => {
        change(before => attachPost(before, work, version, id), '已在本机登记，未操作官网。')
      }}>登记已发布的历史帖</button>
    </>}
    {post && !result && <button type="button" onClick={() => {
      change(before => ({ ...before, posts: before.posts.filter(row => row !== post) }), '已取消本机登记，官网内容未改动。')
      edit('')
    }}>更正登记 · 解除本机关联</button>}
    {result && <>
      <p>{result.batch.source} · {result.batch.date}</p>
      <strong>{result.percent === undefined ? '暂无'+metric.goal+'证据' : <>
        {metric.label} {metricText(result.percent)} · {result.sample.successes}/{result.sample.attempts}</>}</strong>
      {result.sample.views !== undefined && <small>播放 {result.sample.views} 次，不计入分母。</small>}
      {result.percent !== undefined && <>
        <small>{misses ? <>有 {misses} 次未成功，仅凭统计无法判断原因。</> : '本次全部成功，其他情境下的表现尚不清楚。'}</small>
        {version === current.version && misses>0 && <small>下一稿只试一处。{metric.action}，再用相同口径比较。{metric.alternative}，这个解释仍待验证。</small>}
        {version === current.version
          ? <PracticeNote key={JSON.stringify([work.id, version, result.batch.id, result.sample])}
            practice={!result.sample.goal || result.sample.goal==='learn'} body={current.body} apply={applyPractice}/>
          : <small>正在查看历史反馈，不能添加到当前稿。</small>}
      </>}
      <button type="button" onClick={() => { change(before => revoke(before,result.batch.id), '已移除整批反馈和统计，保留作品与历史帖。') }}>
        撤回这批反馈</button>
      <small>共 {result.batch.records.length} 条。撤回会移除这批反馈和统计，保留已写入的作品。</small>
    </>}
    {post && <>
      <label>反馈目标<select value={selectedGoal} disabled={!!result} onChange={(e)=>{setGoal(e.target.value as Goal); allow(false)}}>
        {Object.entries(metrics).map(([id,m])=><option key={id} value={id}>{m.goal}</option>)}
      </select></label>
      <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(template,null,2))}
        download="alca-feedback.json">下载本版本反馈模板</a>
      <small>填入来源、日期、{metric.definition}。仅导入已授权的汇总，不含评论、身份或凭据。上限 64 KB。</small>
      <label><input type="checkbox" checked={permission} onChange={(e) => { allow(e.target.checked) }}/>我有权使用这份反馈</label>
      <input type="file" accept=".json,application/json" aria-label="选择反馈 JSON" disabled={!permission}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void upload(file)
        }}/>
    </>}
    <fieldset>
      <legend>持续委托 · {work.edition.name}</legend>
      <small>仅跟踪本账号这篇作品的各版本。开启后，每次新导入有样本的授权反馈，自动拟一段摄影文案。
        7 天最多 3 段，暂停期间不补做。仅保存在本机，不扣费、不发布。</small>
      {!post&&<small>先登记一个历史帖，再设置反馈目标。</small>}
      {mandate&&status&&<>
        <strong>{{ active:'执行中',paused:'已暂停',stopped:'已停止',expired:'已到期',full:'已达上限' }[status]}
          {' · '}{metrics[mandate.goal].goal} · 已执行 {mandate.runs.length}/3</strong>
        {mandate.runs.map(run=><small key={run.version}>版本 {run.version} · {new Date(run.at).toLocaleString()} ·
          {book.batches.some(b=>b.id===run.batch)?'已生成':'来源已撤回'}</small>)}
      </>}
      {(!status||status==='stopped'||status==='expired')?
        <button type="button" disabled={!post}
          onClick={()=>{change(b=>control(b,work,'start',selectedGoal),'仅从下一次授权导入开始。')}}>开启持续委托</button>:
        <>
          {status==='active'&&<button type="button" onClick={()=>{change(b=>control(b,work,'pause',selectedGoal),'已暂停。')}}>暂停委托</button>}
          {status==='paused'&&<button type="button" onClick={()=>{change(b=>control(b,work,'resume',selectedGoal),'仅处理新反馈。')}}>继续委托</button>}
          <button type="button" onClick={()=>{change(b=>control(b,work,'stop',selectedGoal),'已停止，不再生成新候选。')}}>停止委托</button>
        </>}
      {candidate&&<div><strong>委托候选 · 版本 {version} · {result?.batch.source}</strong>
        <p>{candidate}</p>
        {version===current.version&&<button type="button" disabled={current.body.includes(candidate)||current.body.length+candidate.length+2>50000}
          onClick={()=>{ applyPractice(candidate,true) }}>{current.body.includes(candidate)?'已包含在本稿':'采用委托候选'}</button>}</div>}
    </fieldset>
    {notice && <small role="status">{notice}</small>}
  </fieldset>
}
