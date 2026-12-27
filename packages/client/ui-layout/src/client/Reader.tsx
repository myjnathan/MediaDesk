/** Author-side view of a post with no fake engagement or platform chrome. */
import { latest } from './studio-store.ts'
import type { ReactNode } from 'react'
import { useAgenda } from './creator-plans.ts'
import type { Work } from './studio-store.ts'
import css from './Reader.module.css'
import desk from './MediaDesk.module.css'

/** @param props - A saved edition, controlled media and a return path. @returns A local approximation only. */
export function Reader({ work, children, hasPreview, large, sample, exit }: {
  work: Work
  children: ReactNode
  hasPreview: boolean
  large: boolean
  sample: boolean
  exit: () => void
}) {
  const { state: { memory } } = useAgenda()
  const name = memory?.name.trim() || '我'
  const { title, body, tags, version, media = [] } = latest(work)
  const thread = work.channel === 'X 英文'
  const ready = media.some(file => file.endsWith('.mp4') || file.endsWith('.png'))
  const note = sample ? '示例图片仅供练习，发布前请换上自己的素材。'
    : media.some(file => !file.endsWith('.mp4') && !file.endsWith('.png')) ? '参考文档仅供校对，交接时不附带。'
      : !ready && !thread && work.channel !== '公众号' ? '本版还没有配图或视频。' : '平台可能会调整分行和裁切。'
  const caption = <div className={css.copy}>
    {!thread && <h2>{title}</h2>}
    <p>{body}</p>
    {tags && <span>{tags}</span>}
  </div>
  return <>
    <div className={desk.row}>
      <strong>读者预览</strong><span>{work.channel} · 版本 {version}</span>
      <button type="button" onClick={exit}>退出预览</button>
    </div>
    <section className={css.wrap} aria-label="本机预览">
      <article className={css.post} data-big={large || undefined}>
        {!large && <div className={css.author}>
          <b>{Array.from(name)[0]}</b><strong>{name}</strong>
          <small>{thread ? 'X' : work.channel} · 本机模拟</small>
        </div>}
        {thread && !large && caption}
        {hasPreview && <div className={css.visual}>{children}</div>}
        {!thread && !large && caption}
      </article>
      <p className={css.note}>{note} 最终效果请在官网查看。</p>
    </section>
  </>
}
