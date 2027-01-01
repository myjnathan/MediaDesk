/** Project-local history, with the same search, access checks and Session actions as the workspace. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  SessionListState, SessionSearchArchived, SessionSearchItem,
} from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { WorkspaceBrowserProps } from '../contract/slots.ts'
import type { SessionNode } from '../tree.ts'
import {
  currentRowSessionId, deriveFlat, deriveSearchResults, matchSessionMetadata, orderByRecency, owningGroupKey,
  sessionMemberIds, sessionSearchIndex, visibleSessionIds,
} from '../tree.ts'
import { StudioNewChat } from './StudioNewChat.tsx'
import css from './StudioHistory.module.css'

const filters = ['all', 'work', 'pinned', 'archive'] as const
type Filter = typeof filters[number]
type Query = {
  query: string
  archived: SessionSearchArchived
  items: readonly SessionSearchItem[]
  hasMore: boolean
  done: boolean
  failed: boolean
}
const NO_CONTENT: { items: readonly SessionSearchItem[]; hasMore: boolean } = { items: [], hasMore: false }

function returnToChat() {
  window.dispatchEvent(new CustomEvent('mediadesk:conversation'))
}

// A link is explicit. Opening a conversation while looking at another work never reassigns it.
function linkKey(work: string, session: string) {
  return 'mediadesk.work-chat.v1.' + encodeURIComponent(work) + '/' + encodeURIComponent(session)
}

function Restore({ session, useSessionAccess, unarchiveSession, t }: Pick<WorkspaceBrowserProps,
  'useSessionAccess' | 'unarchiveSession' | 't'> & { session: SessionNode['id'] }) {
  const [state, update] = useState<'ready' | 'pending' | 'failed'>('ready')
  const allowed = useSessionAccess(session, 'workspace/unarchiveSession')
  if (!allowed) return null
  return <button type="button" disabled={state === 'pending'} onClick={() => {
    update('pending')
    void unarchiveSession(session).then(() => { update('ready') }, () => { update('failed') })
  }}>{state === 'failed' ? t('history.failed') : t('history.restore')}</button>
}

/**
 * Search visible Session titles immediately and merge asynchronous message snippets.
 * @param props - Existing browser owner, Session actions and root snapshots.
 * @returns A single history region inside Muse.
 */
export function StudioHistory(props: WorkspaceBrowserProps) {
  if (props.recent) return <RecentChats {...props} />
  return <>
    <StudioNewChat {...props} />
    {props.wide && <SearchHistory {...props} />}
  </>
}

type Draft = { id: SessionNode['id']; owner: string }

/**
 * The standard browser deliberately excludes every inactive blank. Studio needs a
 * return path to its own visited blank, never a list of unvisited placeholders.
 * @param list - Current Host catalog and main-view owner.
 * @param workspace - Live workspace membership and archive set.
 * @param previous - Only the identity of the last selected blank in this mounted rail.
 * @returns The original draft while the active conversation shares its workspace.
 */
export function studioDraft(list: SessionListState, workspace: WorkspaceSnapshot, previous?: Draft): Draft | undefined {
  if (list.phase !== 'ready' || workspace.phase !== 'ready' || workspace.state === 'error') return
  const current = currentRowSessionId(list)
  if (!current || !list.ids.includes(current)) return
  const id = list.byId[current]?.blank ? current : previous?.id
  if (!id || !list.ids.includes(id) || workspace.archivedSessionIds.includes(id)) return
  const row = list.byId[id]
  if (!row?.blank || row.origin === 'subagent' || row.origin === 'side') return
  const group = owningGroupKey(workspace.items, id)
  const owner = group ? 'workspace:' + group : 'directory:' + (row.cwd ?? '')
  if (current === id) return previous?.id === id && previous.owner === owner ? previous : { id, owner }
  if (previous?.owner !== owner || owningGroupKey(workspace.items, current) !== group) return
  if (!group && (!row.cwd || row.cwd !== list.byId[current]?.cwd)) return
  return previous
}

function RecentChats({ useSessions, useSessionStatus, useWorkspaces, open, t }: WorkspaceBrowserProps) {
  const list = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const workspace = useWorkspaces(state => state)
  const archived = workspace.archivedSessionIds
  const current = currentRowSessionId(list)
  const [visited, remember] = useState<Draft>()
  const draft = studioDraft(list, workspace, visited)
  if (draft !== visited) remember(draft)
  const rows = useMemo(() => {
    const ordered = orderByRecency(visibleSessionIds(list, archived, 'default'), list.byId)
    const recent = ordered.filter((id, index) => {
      if (index < 5 || id === current) return true
      const status = statuses.get(id)
      return (status?.running ?? list.byId[id]?.running) || status?.pendingInteraction !== undefined
        || status?.completionUnread || status?.completionFailed
    })
    return deriveFlat(list, recent, {
      pinnedSessionIds: [], archivedSessionIds: archived, archivedFilter: 'default',
    }, statuses)
  }, [archived, current, list, statuses])
  return <section className={css.recent} aria-label={t('history.recent')}>
    {draft && draft.id !== current && <button type="button" title={t('history.draft')}
      onClick={() => { open(draft.id); returnToChat() }}>
      <span>{t('history.draft')}</span>
    </button>}
    {rows.map((row) => {
      const name = row.blank ? t('history.draft') : row.title || t('session.untitled')
      let status: string | undefined
      if (row.pendingInteraction) status = t('history.waiting')
      else if (row.running) status = t('history.running')
      else if (row.failed) status = t('status.failed')
      else if (row.completed) status = t('status.unread')
      return <button type="button" key={row.id} title={name} aria-current={row.id === current || undefined}
        aria-label={status ? `${name} ${status}` : name}
        onClick={() => { if (row.id !== current) open(row.id); returnToChat() }}>
        <span>{name}</span>
        {status && <small>{status}</small>}
      </button>
    })}
    {list.phase !== 'ready' && <small role="status">{t('history.loading')}</small>}
  </section>
}

function SearchHistory({
  useSessions, useSessionStatus, useSessionAccess, useWorkspaces, useRemoteAccess, open,
  searchSessions, searchResultLimit, unarchiveSession, renderFactorySlot, workId, t,
}: WorkspaceBrowserProps) {
  const list = useSessions(state => state)
  const statuses = useSessionStatus(state => state)
  const workspace = useWorkspaces(state => state)
  const { archivedSessionIds, pinnedSessionIds, items } = workspace
  const allowed = useRemoteAccess('session/create')
  const [filter, select] = useState<Filter>('all')
  const [text, change] = useState('')
  const [messages, include] = useState(false)
  const [remote, update] = useState<Query>()
  const [linkVersion, reload] = useState(0)
  const [failed, warn] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const query = text.trim()
  const archivedFilter = filter === 'archive' ? 'only' : 'default'
  const archived: SessionSearchArchived = archivedFilter === 'only' ? 'only' : 'exclude'
  const current = currentRowSessionId(list)

  useEffect(() => {
    const focus = () => { input.current?.focus({ preventScroll: true }) }
    focus()
    window.addEventListener('mediadesk:history', focus)
    return () => { window.removeEventListener('mediadesk:history', focus) }
  }, [])
  useEffect(() => {
    if (!messages || !query) { update(undefined); return }
    const controller = new AbortController()
    const scope = { query, archived }
    update({ ...scope, items: [], hasMore: false, done: false, failed: false })
    const timer = window.setTimeout(() => {
      void (async () => {
        const items = new Map<SessionSearchItem['sessionId'], SessionSearchItem>()
        try {
          for await (const frame of searchSessions(scope, controller.signal)) {
            if (controller.signal.aborted) return
            if (frame.type === 'matches') {
              for (const item of frame.items) items.set(item.sessionId, item)
              update({ ...scope, items: [...items.values()], hasMore: false, done: false, failed: false })
            } else {
              update({
                ...scope, items: [...items.values()], hasMore: frame.hasMore && items.size > 0, done: true,
                failed: !frame.available,
              })
              return
            }
          }
          if (!controller.signal.aborted) {
            update({ ...scope, items: [...items.values()], hasMore: false, done: true, failed: true })
          }
        } catch {
          if (!controller.signal.aborted) {
            update({ ...scope, items: [...items.values()], hasMore: false, done: true, failed: true })
          }
        }
      })()
    }, 250)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [messages, query, archived, searchSessions])

  const index = useMemo(
    () => sessionSearchIndex(list, items, archivedSessionIds, archivedFilter),
    [list, items, archivedSessionIds, archivedFilter],
  )
  const local = useMemo(() => matchSessionMetadata(index, query), [index, query])
  const sessions = useMemo(() => deriveFlat(list, orderByRecency(sessionMemberIds(list), list.byId),
    { pinnedSessionIds, archivedSessionIds, archivedFilter }, statuses),
  [list, pinnedSessionIds, archivedSessionIds, archivedFilter, statuses])
  const links = useMemo(() => {
    try {
      return new Set(sessions.filter(row => workId && localStorage.getItem(linkKey(workId, row.id)) === '1').map(row => row.id))
    } catch {
      return undefined
    }
  }, [sessions, workId, linkVersion])
  const link = (id: string, enabled: boolean) => {
    if (!workId) return
    try {
      if (enabled) localStorage.setItem(linkKey(workId, id), '1')
      else localStorage.removeItem(linkKey(workId, id))
      reload(version => version + 1)
      warn(false)
    } catch {
      warn(true)
    }
  }
  const result = messages && query !== '' && remote?.query === query && remote.archived === archived ? remote : undefined
  const content = result ?? NO_CONTENT
  const matches = useMemo(() => query ? deriveSearchResults(local, statuses, content, searchResultLimit) : undefined,
    [query, local, statuses, content, searchResultLimit])
  const byId = new Map(sessions.map(row => [row.id, row]))
  const found = matches?.items.flatMap((hit) => {
    const row = byId.get(hit.id)
    return row ? [{ row, snippet: hit.snippet }] : []
  }) ?? sessions.map(row => ({ row, snippet: undefined }))
  const rows = found.filter(({ row }) => {
    if (filter === 'work') return links?.has(row.id)
    if (filter === 'pinned') return row.pinned
    return true
  })
  const pending = messages && !!query && (!result || !result.done)
  const label = messages ? t('history.full') : t('history.search')
  return <section className={css.history} aria-label={t('history.title')}>
    <div className={css.heading}>
      <button type="button" onClick={returnToChat}>{t('history.back')}</button>
      <h2>{t('history.title')}</h2>
      {allowed && <button type="button" onClick={() => {
        window.dispatchEvent(new Event('mediadesk:new-chat'))
      }}>{t('history.new')}</button>}
    </div>
    <input ref={input} type="search" maxLength={500} aria-label={label} placeholder={label}
      value={text} onChange={(e) => { change(e.target.value.replaceAll('\0', '')) }} />
    <div className={css.scope}>
      <button type="button" aria-pressed={messages} onClick={() => { update(undefined); include(!messages) }}>
        {t('history.enable')}
      </button>
      <small>{messages ? t('history.memory') : t('history.off')}</small>
    </div>
    <div className={css.filters}>
      {filters.map(option => <button key={option} type="button" aria-pressed={option === filter}
        onClick={() => { select(option) }}>{t(`history.${option}`)}</button>)}
    </div>
    <div className={css.list}>
      {(failed || links === undefined) && <p role="alert">{t('history.storage')}</p>}
      {pending && <p role="status">{t('search.pending')}</p>}
      {result?.failed && <p role="status">{t('history.limited')}</p>}
      {rows.map(({ row, snippet }) => {
        const name = row.blank ? t('history.draft') : row.title || t('session.untitled')
        const linked = links?.has(row.id) === true
        return <article key={row.id} aria-label={name} data-current={row.id === current || undefined}>
          <div className={css.line}>
            <button type="button" className={css.open} disabled={row.archived}
              aria-current={row.id === current || undefined} onClick={() => { open(row.id); returnToChat() }}>
              {name}
              {snippet && <span>{snippet}</span>}
            </button>
            {!row.blank && renderFactorySlot('contextMenu.button', {
              target: { kind: 'session', value: { sessionId: row.id, displayTitle: row.title } },
              label: t('actions.session.aria', { name }), size: 'row', opener: 'history-' + row.id,
            })}
          </div>
          <div className={css.info}>
            {row.id === current && <span>{t('history.current')}</span>}
            {row.pinned && <span>{t('history.pinned')}</span>}
            {row.pendingInteraction && <span>{t('history.waiting')}</span>}
            {row.running && <span>{t('history.running')}</span>}
            <time>{new Date(row.updatedAt).toLocaleDateString()}</time>
            {row.archived && <Restore session={row.id} t={t} useSessionAccess={useSessionAccess} unarchiveSession={unarchiveSession} />}
            {!row.archived && workId && <button type="button" aria-pressed={linked}
              title={linked ? t('history.detach') : t('history.attach')} onClick={() => { link(row.id, !linked) }}>
              {linked ? t('history.linked') : t('history.attach')}
            </button>}
          </div>
        </article>
      })}
      {list.phase !== 'ready' && <p role="status">{t('history.loading')}</p>}
      {!pending && list.phase === 'ready' && !rows.length && <div className={css.empty}>
        <p>{query && !messages ? t('history.noTitle') : t('search.noMatches')}</p>
        <button type="button" onClick={() => { select('all'); change('') }}>{t('history.clear')}</button>
      </div>}
      {matches?.hasMore && <p>{t('search.more')}</p>}
    </div>
    <small>{t('history.note')}</small>
  </section>
}
