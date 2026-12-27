/** Reuse the live application stream, excluding stale observations after disconnect. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { sessionAppsAddress } from './session-apps-resource.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import css from './StudioAccess.module.css'

const labels = { running: '最近操作', done: '当前空闲', inactive: '已断开' }
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

/** @param props - A single retained Session and the stop action owned by the conversation.
 * @returns Active application banner or, when expanded, the latest application observations.
 */
export function StudioActivity({ conversation, expanded, stop, useResource }: PropsRuntime<'shell.activity'>) {
  const observed = useResource<'cua-session-apps'>(sessionAppsAddress(conversation as SessionId))
  if (observed.status !== 'live' || !observed.value) {
    return expanded ? <span>{observed.status === 'loading' ? '正在读取当前对话的电脑操作…' : '暂时无法核对活动，请查看当前对话。'}</span> : null
  }
  const recent = [...observed.value].sort((a, b) => b.lastUsedAt - a.lastUsedAt)
  const active = recent.filter(row => row.status === 'running')
  if (!active.length && !expanded) return null
  if (!recent.length) return <span>当前对话暂无电脑操作记录</span>
  const items = expanded ? recent : active
  return <div className={css.activity} data-live={!!active.length || undefined} aria-live="polite">
    {items.map(item => <div key={item.appId}>
      {labels[item.status]} · {item.appName}　<time>{clock.format(item.lastUsedAt)}</time>
    </div>)}
    {!!active.length && <div>{stop}</div>}
    {expanded && <span>仅显示本轮对话中应用的最近活动，请在目标窗口确认结果。</span>}
  </div>
}
