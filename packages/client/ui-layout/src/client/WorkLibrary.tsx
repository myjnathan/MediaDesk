/** Local work navigation with a reversible archive independent of publication status. */
import { useState } from 'react'
import { latest, platforms, type Work } from './studio-store.ts'
import { galleryFor, starterImage } from './studio-gallery.ts'
import { findWorks, useWorkIndex } from './work-library.ts'
import css from './WorkLibrary.module.css'
import ui from './Studio.module.css'

type Props = { works: Work[]; choose: (w: Work) => void; current: string; create: () => void }

function Card({ work, choose, current }: { work: Work; choose: Props['choose']; current: string }) {
  const revision = latest(work)
  const file = revision.media?.[0]
  const src = file ? starterImage(file) : work.id.startsWith('sample-') ? galleryFor(work)[0][0] : undefined
  return <button type="button" className={ui.item} onClick={() => { choose(work) }} aria-current={work.id === current || undefined}>
    {src ? <img alt="" src={src} /> : <b>{file ? file.split('.').at(-1)?.toUpperCase() : '文'}</b>}
    <span><strong>{revision.title}</strong>
      <small>{work.channel}　·　版本 {revision.version}　·　{revision.reviewed ? '已审阅' : '待审阅'}</small>
    </span>
  </button>
}

/** @param props - The same saved works used for the review queue. @returns A searchable library and reversible local groups. */
export function WorkLibrary({ works, choose, current, create }: Props) {
  const [keywords, search] = useState('')
  const [review, filter] = useState('')
  const [channel, select] = useState('')
  const [archive, browse] = useState(false)
  const [notice, report] = useState('')
  const { index, toggle, error } = useWorkIndex()
  const found = findWorks(works, index, { keywords, review, channel, archive })
  const clear = () => { search(''); filter(''); select(''); report('') }
  const change = (group: keyof typeof index, id: string) => {
    try {
      toggle(group, id)
      report(group === 'pinned' ? '' : archive ? '已恢复到作品列表' : '已归档，版本和计划均保留')
    } catch (e) { report(e instanceof Error ? e.message : '未能保存分组，请重试。') }
  }
  return <section className={css.library} aria-label="作品列表">
    <div className={ui.line}>
      <h2>{archive ? '已归档' : '我的作品'} <small>{found.length}</small></h2>
      <div className={css.actions}>
        <button type="button" disabled={!!error} onClick={() => { browse(!archive); clear() }}>{archive ? '查看全部作品' : '查看归档'}</button>
        {!archive && <button type="button" className={css.create} onClick={create}>新建作品</button>}
      </div>
    </div>
    <div className={css.filters}>
      <input type="search" aria-label="搜索作品" placeholder="搜索标题、正文或标签" value={keywords} maxLength={120}
        onChange={(e) => { search(e.target.value); report('') }} />
      <select aria-label="按发布平台筛选" value={channel} onChange={(e) => { select(e.target.value); report('') }}>
        <option value="">全部平台</option>{platforms.map(name => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="按审阅状态筛选" value={review} onChange={(e) => { filter(e.target.value); report('') }}>
        <option value="">全部状态</option><option>待审阅</option><option>已审阅</option>
      </select>
    </div>
    <div className={ui.line}>
      <small role="status">{error || notice || (archive ? '归档保留版本和已有计划，可随时恢复。' : '置顶优先，其他作品按最近打开排序')}</small>
      {(keywords || review || channel) && <button type="button" onClick={clear}>清除筛选</button>}
    </div>
    {!found.length && <p>{keywords || review || channel ? '没找到匹配的作品，试试其他关键词或筛选条件。'
      : archive ? '这里还没有归档作品。' : '当前列表为空。你可以新建作品或从归档中恢复。'}</p>}
    {found.map((work) => {
      const pinned = index.pinned.includes(work.id)
      return <article key={work.id} aria-label={work.channel + ' · ' + latest(work).title}>
        <Card work={work} choose={choose} current={current} />
        {!error && <div className={css.actions}>
          {!archive && <button type="button" aria-pressed={pinned} onClick={() => { change('pinned', work.id) }}>
            {pinned ? '取消置顶' : '置顶'}
          </button>}
          <button type="button" onClick={() => { change('archived', work.id) }}>{archive ? '恢复作品' : '归档'}</button>
        </div>}
      </article>
    })}
  </section>
}

/** @param props - Saved works and active editor. @returns Only unarchived work still needing review. */
export function PendingWorks({ works, choose, current, running }: Omit<Props, 'create'> & { running: number }) {
  const { index } = useWorkIndex()
  const pending = findWorks(works, index, { keywords: '', review: '待审阅', channel: '', archive: false })
  return <>
    <div className={ui.line}><h2>待审阅 · {pending.length}</h2><span>Muse 进行中 · {running}</span></div>
    {pending.map(w => <Card work={w} key={w.id} choose={choose} current={current} />)}
    {!pending.length && <p>暂时没有需要审阅的作品。</p>}
  </>
}
