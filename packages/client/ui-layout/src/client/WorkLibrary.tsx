import { useEditionBook } from './useEditionBook.ts'
import { editionStatus } from './edition-book.ts'
/** Local work navigation with a reversible archive independent of publication status. */
import { useState } from 'react'
import { PendingEditions } from './CreatorSchedule.tsx'
import { useAgenda } from './creator-plans.ts'
import type { Note } from './draft-journal.ts'
import { accountLabel, latest, platforms, type Work } from './studio-store.ts'
import { galleryFor, starterImage } from './studio-gallery.ts'
import { findWorks, useWorkIndex } from './work-library.ts'
import css from './WorkLibrary.module.css'
import ui from './Studio.module.css'

type Props = { works: Work[]; choose: (w: Work) => void; current: string; create: () => void }

function Card({ work, choose, current, status }: { status:string; work: Work; choose: Props['choose']; current: string }) {
  const revision = latest(work)
  const file = revision.media?.[0]
  const src = file ? starterImage(file) : revision.media === undefined && work.id.startsWith('sample-') ? galleryFor(work)[0][0] : undefined
  return <button type="button" className={ui.item} onClick={() => { choose(work) }} aria-current={work.id === current || undefined}>
    {src ? <img alt="" src={src} /> : <b>{file ? file.split('.').at(-1)?.toUpperCase() : '文'}</b>}
    <span><strong>{revision.title}</strong>
      <small>{work.channel}　·　版本 {revision.version}</small>
      {work.edition && <small>{accountLabel(work.edition.account,work.edition.name)} · {status}</small>}
    </span>
  </button>
}

/** @param props - Saved works and library controls. @returns A searchable library and reversible local groups. */
export function WorkLibrary({ works, choose, current, create }: Props) {
  const [keywords, search] = useState('')
  const [channel, select] = useState('')
  const [archive, browse] = useState(false)
  const [notice, report] = useState('')
  const { index, toggle, error } = useWorkIndex()
  const book=useEditionBook(works.some(w=>!!w.edition))
  const found = findWorks(works, index, { keywords, channel, archive })
  const clear = () => { search(''); select(''); report('') }
  const change = (group: keyof typeof index, id: string) => {
    try {
      toggle(group, id)
      report(group === 'pinned' ? '' : archive ? '已恢复到作品列表' : '已归档，版本和计划均保留')
    } catch (e) { report(e instanceof Error ? e.message : '未能保存分组，请重试。') }
  }
  return <section className={css.library} aria-label="作品列表">
    <div className={ui.line}>
      <h2>{archive ? '已归档' : '作品库'} <small>{found.length}</small></h2>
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
    </div>
    <div className={ui.line}>
      <small role="status">{error || notice || (archive ? '归档保留版本和已有计划，可随时恢复。' : '置顶优先，其他作品按最近打开排序')}</small>
      {(keywords || channel) && <button type="button" onClick={clear}>清除筛选</button>}
    </div>
    {!found.length && <p>{keywords || channel ? '没找到匹配的作品，试试其他关键词或筛选条件。'
      : archive ? '这里还没有归档作品。' : '当前列表为空。你可以新建作品或从归档中恢复。'}</p>}
    {found.map((work) => {
      const pinned = index.pinned.includes(work.id)
      return <article key={work.id} aria-label={work.channel + ' · ' + latest(work).title}>
        <Card status={editionStatus(book,work)} work={work} choose={choose} current={current} />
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

/**
 * @param props - The live journal and guarded editor resume action.
 * @returns Only unfinished work. Saved versions and archived works stay in the library.
 */
export function DraftShelf({ entries, reopen, blocked }: { entries: Note[]; reopen: (entry: Note) => void; blocked: boolean }) {
  const { state: { pending } } = useAgenda()
  const count = entries.length + (pending?.length ?? 0)
  return <section className={css.library} aria-label="临时稿">
    <h2>暂存作品 <small>{count}</small></h2>
    <small>{count ? '继续上次编辑。保存版本后可在作品库查看。' : '还没有暂存作品。编辑中的稿件会保留在这里。'}</small>
    <PendingEditions blocked={blocked} />
    {entries.map((entry) => {
      const file = entry.media?.[0]
      const cover = file && starterImage(file)
      return <button className={css.resume} type="button" key={entry.id} disabled={blocked} onClick={() => { reopen(entry) }}>
        {cover ? <img alt="" src={cover} /> : <b>{file?.split('.').at(-1)?.toUpperCase() ?? '文'}</b>}
        <span><strong>{entry.title.trim() || '未命名'}</strong>
          <small>{entry.channel} · {entry.kind === 'fresh' ? '新稿' : '从 v' + String(entry.version) + ' 继续修改'}
            {!!entry.media?.length && ' · ' + String(entry.media.length) + ' 份素材'}</small>
        </span>
        <em>继续编辑</em>
      </button>
    })}
  </section>
}
