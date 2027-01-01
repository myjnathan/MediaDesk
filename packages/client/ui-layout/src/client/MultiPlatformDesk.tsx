import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as eventBridge from './event-bridge.ts'
import type { MultiPlatform, MultiRenderResult, MultiVariantResult } from './event-bridge.ts'
import type { Ticket } from './event-reconnect.ts'
import type { Cue } from './event-plan.ts'
import type { Channel } from './studio-store.ts'
import {
  MULTI_PLATFORMS, PLATFORM_SUPPORT_MATRIX, addAccount, buildCompositionVariablesHtml, buildDeliveryManifest,
  buildFactMaster, defaultAccounts, derivePlatformEdition, editEdition, parseVariantRows, prepareLocalEdition,
  retryAffectedEditions, serializeVariantRows, setAccountStatus, updateMasterFacts,
  type AccountStatus, type FactMaster, type FactMasterSourceInput, type MasterFact, type MasterMediaItem,
  type MasterViewpoint, type MultiAccount, type MultiAspect, type MultiPlatformState, type PlatformEdition,
  type StaleReason, type VariantRow, type VerifiedAccount,
} from './multi-platform.ts'
import css from './MultiPlatformDesk.module.css'

/** Minimal source shape the multi-platform desk needs from EventDesk. */
export type MultiDeskSource = { name: string; media?: { audio: boolean; video: boolean } | undefined; cues: Cue[] }

/** Linked original file or restored ticket with its playback url. */
export type MultiDeskLink = { file: File | Ticket; url: string }

/** Properties supplied by EventDesk for the multi-platform delivery mode. */
export type MultiPlatformDeskProps = {
  scope: string
  title: string
  sources: MultiDeskSource[]
  links: ReadonlyMap<string, MultiDeskLink>
  cuts: Cue[]
  onDraft: (channel: Channel, title: string, body: string, photos: File[], movie?: File) => void | Promise<void>
}

type SavedMulti = {
  master: FactMaster | null
  accounts: MultiAccount[]
  editions: PlatformEdition[]
  viewpointsText: string
  rowsText: string
  sourceName: string
  start: number
  end: number
}

type VariantOutput = { url: string; result: MultiVariantResult }
type VariantState = { items: VariantOutput[]; manifestJson: string; elapsedMs: number }
type RunContext = {
  signal: AbortSignal
  request: <T>(invoke: (requestId: string) => Promise<T>) => Promise<T>
}

const CANCELLED = '已取消当前操作。'
const DEFAULT_ROWS_TEXT = JSON.stringify([
  {
    rowId: 'row-16x9', platform: '小红书', accountId: 'default', aspect: '16:9',
    variables: { title: '事件现场：一句原话', badge: '活动现场', hook: '听听他们怎么说', cta: '关注看完整记录' },
  },
  {
    rowId: 'row-9x16', platform: '抖音', accountId: 'default', aspect: '9:16',
    variables: { title: '竖屏开场', badge: '精选片段', hook: '先看这句原话', cta: '点开看完整版' },
  },
], null, 2)
function platformReceivedLabel(value: boolean): string {
  return value ? '是' : '否（默认）'
}
const STATUS_LABELS: Record<PlatformEdition['status'], string> = {
  draft: '草稿',
  stale: '待重试',
  failed: '失败（待重试）',
  prepared_local: '已本地准备（未上传）',
  paused_expired: '已暂停（账号过期）',
}
const STALE_LABELS: Record<StaleReason, string> = {
  master_updated: '母版已更新，需重试',
  edition_modified: '本端改稿，需重试',
}

function cancelledError() {
  return Error(CANCELLED)
}

function storageKey(scope: string) {
  return 'alca.multi.1.' + scope
}

function defaultSaved(): SavedMulti {
  return {
    master: null, accounts: defaultAccounts(), editions: [],
    viewpointsText: '', rowsText: DEFAULT_ROWS_TEXT, sourceName: '', start: 0, end: 2,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPlatform(value: unknown): value is MultiPlatform {
  return typeof value === 'string' && MULTI_PLATFORMS.includes(value as MultiPlatform)
}

function restoreFact(value: unknown): MasterFact | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.cueId !== 'string' || typeof value.source !== 'string' ||
    typeof value.start !== 'number' || typeof value.end !== 'number' ||
    typeof value.speaker !== 'string' || typeof value.text !== 'string' || typeof value.license !== 'string') return undefined
  return {
    cueId: value.cueId, source: value.source, start: value.start, end: value.end,
    speaker: value.speaker, text: value.text, license: value.license,
  }
}

function restoreViewpoint(value: unknown): MasterViewpoint | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.text !== 'string') return undefined
  return { id: value.id, text: value.text }
}

function restoreMediaItem(value: unknown): MasterMediaItem | undefined {
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.license !== 'string') return undefined
  if (value.kind !== 'video' && value.kind !== 'audio' && value.kind !== 'photo') return undefined
  return { name: value.name, kind: value.kind, license: value.license }
}

function restoreMaster(value: unknown): FactMaster | null {
  if (!isRecord(value)) return null
  if (typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || typeof value.hash !== 'string' ||
    typeof value.title !== 'string' || !Array.isArray(value.facts) || !Array.isArray(value.viewpoints) || !Array.isArray(value.mediaManifest)) return null
  const facts: MasterFact[] = []
  for (const item of value.facts) {
    const fact = restoreFact(item)
    if (!fact) return null
    facts.push(fact)
  }
  const viewpoints: MasterViewpoint[] = []
  for (const item of value.viewpoints) {
    const viewpoint = restoreViewpoint(item)
    if (!viewpoint) return null
    viewpoints.push(viewpoint)
  }
  const mediaManifest: MasterMediaItem[] = []
  for (const item of value.mediaManifest) {
    const media = restoreMediaItem(item)
    if (!media) return null
    mediaManifest.push(media)
  }
  return { version: value.version, hash: value.hash, title: value.title, facts, viewpoints, mediaManifest }
}

function restoreAccount(value: unknown): MultiAccount | undefined {
  if (!isRecord(value) || !isPlatform(value.platform) || typeof value.accountId !== 'string' ||
    typeof value.accountName !== 'string' || (value.status !== 'active' && value.status !== 'expired')) return undefined
  return { platform: value.platform, accountId: value.accountId, accountName: value.accountName, status: value.status }
}

function restoreEdition(value: unknown): PlatformEdition | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || !isPlatform(value.platform) || typeof value.accountId !== 'string' ||
    typeof value.accountName !== 'string' || (value.aspect !== '16:9' && value.aspect !== '9:16') ||
    typeof value.title !== 'string' || typeof value.body !== 'string' || typeof value.tags !== 'string' ||
    !Array.isArray(value.mediaOrder) || !value.mediaOrder.every(item => typeof item === 'string') ||
    typeof value.masterVersion !== 'number' || typeof value.masterHash !== 'string' ||
    typeof value.editionVersion !== 'number') return undefined
  const status = value.status
  if (status !== 'draft' && status !== 'stale' && status !== 'failed' && status !== 'prepared_local' && status !== 'paused_expired') return undefined
  const edition: PlatformEdition = {
    id: value.id, masterVersion: value.masterVersion, masterHash: value.masterHash,
    platform: value.platform, accountId: value.accountId, accountName: value.accountName,
    aspect: value.aspect, title: value.title, body: value.body, tags: value.tags,
    mediaOrder: value.mediaOrder.filter((item): item is string => typeof item === 'string'),
    editionVersion: value.editionVersion,
    status, platformReceived: false,
  }
  if (value.staleReason === 'master_updated' || value.staleReason === 'edition_modified') edition.staleReason = value.staleReason
  if (isRecord(value.preparation) && typeof value.preparation.masterHash === 'string' &&
    typeof value.preparation.masterVersion === 'number' && typeof value.preparation.editionVersion === 'number' &&
    typeof value.preparation.accountId === 'string') {
    edition.preparation = {
      masterHash: value.preparation.masterHash,
      masterVersion: value.preparation.masterVersion,
      editionVersion: value.preparation.editionVersion,
      accountId: value.preparation.accountId,
    }
  }
  return edition
}

function restoreSaved(scope: string): SavedMulti {
  const fallback = defaultSaved()
  let raw: string | null = null
  try {
    raw = localStorage.getItem(storageKey(scope))
  } catch {
    return fallback
  }
  if (!raw) return fallback
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return fallback
  }
  if (!isRecord(value)) return fallback
  const accounts: MultiAccount[] = []
  if (Array.isArray(value.accounts)) {
    for (const item of value.accounts) {
      const account = restoreAccount(item)
      if (account) accounts.push(account)
    }
  }
  const editions: PlatformEdition[] = []
  if (Array.isArray(value.editions)) {
    for (const item of value.editions) {
      const edition = restoreEdition(item)
      if (edition) editions.push(edition)
    }
  }
  const start = typeof value.start === 'number' && Number.isFinite(value.start) && value.start >= 0 ? value.start : fallback.start
  const end = typeof value.end === 'number' && Number.isFinite(value.end) && value.end > start ? value.end : fallback.end
  return {
    master: restoreMaster(value.master),
    accounts: accounts.length ? accounts : fallback.accounts,
    editions,
    viewpointsText: typeof value.viewpointsText === 'string' && value.viewpointsText.length <= 4000 ? value.viewpointsText : '',
    rowsText: typeof value.rowsText === 'string' && value.rowsText.length <= 20_000 ? value.rowsText : fallback.rowsText,
    sourceName: typeof value.sourceName === 'string' && value.sourceName.length <= 256 ? value.sourceName : '',
    start, end,
  }
}

function stamp(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const pad = (value: number) => String(value).padStart(2, '0')
  return (total >= 3600 ? pad(Math.floor(total / 3600)) + ':' : '') + pad(Math.floor(total / 60) % 60) + ':' + pad(total % 60)
}

function codePointLength(value: string): number {
  return Array.from(value).length
}

function saveText(name: string, body: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => { URL.revokeObjectURL(link.href) }, 1000)
}

function picker({ label, accept, pick }: { label: string; accept: string; pick: (file: File) => void }) {
  return <label className={css.picker}>{label}
    <input type="file" accept={accept} aria-label={label} onChange={(event) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) pick(file)
    }} />
  </label>
}

/**
 * Renders the local multi-platform delivery workspace: fact master, honest seven-platform support matrix,
 * isolated account and edition management, local preparation before publish, and parameterized variant rendering.
 * @param props - Scope, activity title, sources, linked files, cuts and studio draft handoff callback.
 * @returns The multi-platform delivery region.
 */
export function MultiPlatformDesk(props: MultiPlatformDeskProps) {
  return <MultiWorkspace key={props.scope} {...props} />
}

function MultiWorkspace({ scope, title, sources, links, cuts, onDraft }: MultiPlatformDeskProps) {
  const key = storageKey(scope)
  const initial = useMemo(() => restoreSaved(scope), [scope])
  const [master, setMaster] = useState<FactMaster | null>(initial.master)
  const [accounts, setAccounts] = useState<MultiAccount[]>(initial.accounts)
  const [editions, setEditions] = useState<PlatformEdition[]>(initial.editions)
  const [viewpointsText, setViewpointsText] = useState(initial.viewpointsText)
  const [rowsText, setRowsText] = useState(initial.rowsText)
  const [sourceName, setSourceName] = useState(initial.sourceName)
  const [start, setStart] = useState(initial.start)
  const [end, setEnd] = useState(initial.end)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const [derivePlatform, setDerivePlatform] = useState<MultiPlatform>('小红书')
  const [deriveAccountId, setDeriveAccountId] = useState('default')
  const [deriveAspect, setDeriveAspect] = useState<MultiAspect>('16:9')
  const [newPlatform, setNewPlatform] = useState<MultiPlatform>('小红书')
  const [newAccountId, setNewAccountId] = useState('')
  const [newAccountName, setNewAccountName] = useState('')
  const [verifiedInputs, setVerifiedInputs] = useState<Record<string, string>>({})
  const [variants, setVariants] = useState<VariantState | undefined>(undefined)

  const alive = useRef(true)
  const runAbort = useRef<AbortController | undefined>(undefined)
  const runToken = useRef(0)
  const requestControllers = useRef(new Map<string, AbortController>())
  const variantUrls = useRef(new Set<string>())

  const state: MultiPlatformState = { master, accounts, editions }

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({
        master, accounts, editions, viewpointsText, rowsText, sourceName, start, end,
      }))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }, [key, master, accounts, editions, viewpointsText, rowsText, sourceName, start, end])

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      runAbort.current?.abort()
      runAbort.current = undefined
      runToken.current += 1
      for (const [id, controller] of requestControllers.current) {
        if (!controller.signal.aborted) {
          controller.abort()
          cancelRemote(id)
        }
      }
      requestControllers.current.clear()
      for (const url of variantUrls.current) URL.revokeObjectURL(url)
      variantUrls.current.clear()
    }
  }, [])

  function cancelRemote(id: string) {
    void Promise.resolve().then(() => eventBridge.cancel(id)).catch(() => undefined)
  }

  function applyState(next: MultiPlatformState) {
    setMaster(next.master)
    setAccounts(next.accounts)
    setEditions(next.editions)
  }

  function runRequest<T>(signal: AbortSignal, invoke: (requestId: string) => Promise<T>): Promise<T> {
    if (signal.aborted) return Promise.reject(cancelledError())
    const id = randomUUID()
    const stop = new AbortController()
    requestControllers.current.set(id, stop)
    const onAbort = () => {
      stop.abort()
      cancelRemote(id)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    const invocation = Promise.resolve().then(() => invoke(id))
    void invocation.then(() => undefined, () => undefined)
    const interrupted = new Promise<never>((_, reject) => {
      stop.signal.addEventListener('abort', () => { reject(cancelledError()) }, { once: true })
    })
    return (async () => {
      try {
        return await Promise.race([invocation, interrupted])
      } catch (cause) {
        if (signal.aborted || stop.signal.aborted) throw cancelledError()
        if (cause instanceof Error) throw cause
        throw Error(String(cause))
      } finally {
        signal.removeEventListener('abort', onAbort)
        requestControllers.current.delete(id)
      }
    })()
  }

  async function run(message: string, action: (context: RunContext) => Promise<void>) {
    const controller = new AbortController()
    runAbort.current = controller
    const token = ++runToken.current
    setBusy(message)
    setError('')
    setNotice('')
    try {
      const aborted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => { reject(cancelledError()) }, { once: true })
      })
      await Promise.race([
        action({
          signal: controller.signal,
          request: <T,>(invoke: (requestId: string) => Promise<T>) => runRequest(controller.signal, invoke),
        }),
        aborted,
      ])
    } catch (cause) {
      if (alive.current && token === runToken.current) {
        const text = String(cause instanceof Error ? cause.message : cause)
        if (controller.signal.aborted || text.includes('已取消当前操作')) setNotice('已取消当前操作，已保留现有编辑与成片。')
        else setError(text)
      }
    } finally {
      if (runAbort.current === controller) runAbort.current = undefined
      if (alive.current && token === runToken.current) setBusy('')
    }
  }

  function cancelRunning() {
    runAbort.current?.abort()
  }

  function fail(cause: unknown) {
    setNotice('')
    setError(String(cause instanceof Error ? cause.message : cause))
  }

  function noticeOf(message: string) {
    setError('')
    setNotice(message)
  }

  function viewpointsList(text: string): string[] {
    return text.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  }

  function freezeMaster() {
    if (!cuts.length) {
      fail(Error('请先在「粗剪与三端」选入至少一段原话。'))
      return
    }
    try {
      const sourcesInput: FactMasterSourceInput[] = sources.map(source => ({
        name: source.name,
        license: '本机授权素材',
        kind: source.media ? (source.media.video ? 'video' : 'audio') : 'photo',
        cues: source.cues.map(cue => ({
          id: cue.id, source: cue.source, start: cue.start, end: cue.end, speaker: cue.speaker, text: cue.text,
        })),
      }))
      const next = buildFactMaster({
        title,
        sources: sourcesInput,
        cuts: cuts.map(cue => cue.id),
        viewpoints: viewpointsList(viewpointsText),
      })
      setMaster(next)
      setViewpointsText(next.viewpoints.map(item => item.text).join('\n'))
      noticeOf(`已冻结事实母版 v${String(next.version)}。`)
    } catch (cause) {
      fail(cause)
    }
  }

  function updateMaster() {
    try {
      const next = updateMasterFacts(state, { viewpoints: viewpointsList(viewpointsText) })
      applyState(next)
      noticeOf(`已更新母版到 v${String(next.master?.version ?? master?.version ?? 1)}；绑定旧母版的本地准备已标记为待重试。`)
    } catch (cause) {
      fail(cause)
    }
  }

  function submitAccount() {
    try {
      const next = addAccount(state, { platform: newPlatform, accountId: newAccountId, accountName: newAccountName })
      applyState(next)
      setNewAccountId('')
      setNewAccountName('')
      noticeOf(`已添加账号：${newPlatform} · ${newAccountId.trim() || '未命名'}。`)
    } catch (cause) {
      fail(cause)
    }
  }

  function toggleAccount(account: MultiAccount) {
    try {
      const status: AccountStatus = account.status === 'active' ? 'expired' : 'active'
      const next = setAccountStatus(state, account.platform, account.accountId, status)
      applyState(next)
      if (status === 'expired') {
        noticeOf(`已暂停 ${account.platform} · ${account.accountName} 的本地任务，其他账号与平台不受影响。`)
      } else {
        noticeOf(`已恢复 ${account.platform} · ${account.accountName}；暂停任务已回到草稿或待重试。`)
      }
    } catch (cause) {
      fail(cause)
    }
  }

  function deriveEdition() {
    if (!master) {
      fail(Error('请先冻结事实母版。'))
      return
    }
    const account = accounts.find(item => item.platform === derivePlatform && item.accountId === effectiveAccountId)
    if (!account) {
      fail(Error('请先为该平台添加账号。'))
      return
    }
    try {
      const edition = derivePlatformEdition(master, derivePlatform, account, deriveAspect)
      if (editions.some(item => item.id === edition.id)) {
        noticeOf('该平台、账号与画幅的派生稿已存在，未重复生成。')
        return
      }
      applyState({ ...state, editions: [...editions, edition] })
      noticeOf(`已派生独立稿件：${derivePlatform} · ${account.accountName} · ${deriveAspect}。`)
    } catch (cause) {
      fail(cause)
    }
  }

  function editTarget(editionId: string, patch: { title?: string; body?: string; tags?: string; mediaOrder?: string[] }) {
    try {
      applyState(editEdition(state, editionId, patch))
    } catch (cause) {
      fail(cause)
    }
  }

  function moveMedia(edition: PlatformEdition, index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= edition.mediaOrder.length) return
    const next = [...edition.mediaOrder]
    const current = next[index]
    const other = next[target]
    if (current === undefined || other === undefined) return
    next[index] = other
    next[target] = current
    editTarget(edition.id, { mediaOrder: next })
  }

  function prepare(edition: PlatformEdition) {
    try {
      const next = prepareLocalEdition(state, edition.id, verifiedInputs[edition.id] ?? '')
      applyState(next)
      noticeOf(`已标记本地准备：${edition.platform} · ${edition.accountName}（仅本地，未上传发布）。`)
    } catch (cause) {
      fail(cause)
    }
  }

  function retryAffected() {
    const verifiedAccounts: VerifiedAccount[] = []
    for (const edition of editions) {
      const verified = verifiedInputs[edition.id]
      if (verified) verifiedAccounts.push({ platform: edition.platform, accountId: verified })
    }
    const before = editions.map(edition => edition.status + '|' + String(edition.editionVersion))
    const next = retryAffectedEditions(state, verifiedAccounts)
    applyState(next)
    const changed = next.editions.filter((edition, index) =>
      edition.status + '|' + String(edition.editionVersion) !== before[index]).length
    noticeOf(changed ? `已仅重试受影响项（${String(changed)} 项），其余稿件保持原状。` : '没有符合条件的受影响项可重试。')
  }

  function handOffDraft(edition: PlatformEdition) {
    if (edition.platform === '广播') {
      fail(Error('广播仅本机成品与串词，不转入创作台草稿。'))
      return
    }
    const channel = edition.platform
    const body = [edition.body, edition.tags].filter(Boolean).join('\n\n')
    void run('正在转入创作台草稿…', async () => {
      await onDraft(channel, edition.title, body, [])
      if (alive.current) noticeOf('已转入创作台本地草稿，仍未上传或发布。')
    })
  }

  function downloadEdition(edition: PlatformEdition) {
    saveText((edition.title.trim() || edition.platform) + '.txt', [edition.title, edition.body, edition.tags].filter(Boolean).join('\n\n'))
  }

  function downloadManifest() {
    saveText('交付清单.json', buildDeliveryManifest(state))
  }

  function importRows(file: File) {
    void (async () => {
      try {
        if (file.size > 1_000_000) throw Error('rows.json 为空或过大。')
        const text = await file.text()
        if (!alive.current) return
        setRowsText(text)
        parseVariantRows(text)
        setError('')
        setNotice('已导入 rows.json 变体模板。')
      } catch (cause) {
        fail(cause)
      }
    })()
  }

  const platformAccounts = accounts.filter(account => account.platform === derivePlatform)
  const effectiveAccountId = platformAccounts.some(account => account.accountId === deriveAccountId)
    ? deriveAccountId
    : (platformAccounts[0]?.accountId ?? 'default')
  const rowParse = useMemo(() => {
    try {
      return { rows: parseVariantRows(rowsText), error: '' }
    } catch (cause) {
      return { rows: [] as VariantRow[], error: String(cause instanceof Error ? cause.message : cause) }
    }
  }, [rowsText])
  const compositionHtml = useMemo(() => {
    if (!master || !rowParse.rows.length) return ''
    try {
      return buildCompositionVariablesHtml(master, rowParse.rows)
    } catch {
      return ''
    }
  }, [master, rowParse.rows])
  const clipSources = sources.filter(source => links.has(source.name) && (source.media?.video || source.media?.audio))
  const effectiveSourceName = clipSources.some(source => source.name === sourceName)
    ? sourceName
    : (clipSources[0]?.name ?? '')
  const effectiveLink = effectiveSourceName ? links.get(effectiveSourceName) : undefined

  function renderVariants() {
    if (!master) {
      fail(Error('请先冻结事实母版。'))
      return
    }
    if (rowParse.error || !rowParse.rows.length) {
      fail(Error(rowParse.error || 'rows.json 无效。'))
      return
    }
    if (!effectiveLink) {
      fail(Error('请先关联可渲染的原片素材。'))
      return
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      fail(Error('选段超出原片范围，请调整起止时间。'))
      return
    }
    const clipFile = effectiveLink.file
    const rows = rowParse.rows
    const masterHash = master.hash
    void run('正在渲染参数化变体 MP4…', async ({ signal, request }) => {
      const result: MultiRenderResult = await request(id => eventBridge.multiRenderBatch({
        masterHash, sourceClip: { file: clipFile, start, end }, rows,
      }, id))
      if (signal.aborted || !alive.current) return
      for (const url of variantUrls.current) URL.revokeObjectURL(url)
      variantUrls.current.clear()
      const items: VariantOutput[] = result.variants.map((variant) => {
        const url = URL.createObjectURL(new Blob([variant.video], { type: 'video/mp4' }))
        variantUrls.current.add(url)
        return { url, result: variant }
      })
      setVariants({ items, manifestJson: result.manifestJson, elapsedMs: result.elapsedMs })
      setNotice(`已渲染 ${String(items.length)} 个独立变体 MP4。`)
    })
  }

  const verifiedAccountOptions = (platform: MultiPlatform) => accounts.filter(account => account.platform === platform)

  return <section className={css.multi} aria-label="多端交付制作台">
    <header className={css.bar}>
      <strong>多端交付制作台</strong>
      {busy && <button type="button" onClick={cancelRunning}>取消</button>}
      {busy && <span role="status">{busy}</span>}
      {notice && <span role="status">{notice}</span>}
      {unsaved && <span role="alert">本机保存失败，请先下载交付清单与 rows.json 再离开。</span>}
      {error && <span role="alert">{error}</span>}
    </header>
    <fieldset disabled={!!busy} className={css.stack}>
      <section className={css.card} aria-label="事实母版">
        <div className={css.row}>
          <strong>事实母版</strong>
          <button type="button" disabled={!cuts.length} onClick={freezeMaster}>从当前选段冻结事实母版</button>
          <button type="button" disabled={!master} onClick={updateMaster}>更新母版</button>
          {master && <small>母版 v{master.version} · {master.hash}</small>}
        </div>
        <small>唯一事实来源：保留逐句原话时间码、说话人与来源许可；修改母版会提升版本与哈希，不覆盖已手改的派生稿正文。</small>
        {!master && <small>尚未冻结母版。请在「粗剪与三端」选段后冻结，默认包含当前选入的全部原话。</small>}
        {master && <>
          <div className={css.table}>
            <table aria-label="事实母版原话与许可">
              <thead><tr><th>时间码</th><th>说话人</th><th>原话</th><th>来源</th><th>许可</th></tr></thead>
              <tbody>{master.facts.map(fact => <tr key={fact.cueId}>
                <td>{stamp(fact.start)}–{stamp(fact.end)}</td>
                <td>{fact.speaker || '未标注'}</td>
                <td>{fact.text}</td>
                <td>{fact.source}</td>
                <td>{fact.license}</td>
              </tr>)}</tbody>
            </table>
          </div>
          <label className={css.field}>作者观点（每行一条）
            <textarea rows={3} aria-label="作者观点" value={viewpointsText}
              onChange={(event) => { setViewpointsText(event.target.value) }} />
          </label>
          <small>观点编辑后点击「更新母版」提升版本与哈希；旧母版绑定的本地准备会变为待重试。</small>
        </>}
      </section>

      <section className={css.card} aria-label="七端支持层级矩阵与多账号隔离">
        <strong>七端支持层级矩阵与多账号隔离管理</strong>
        <div className={css.table}>
          <table aria-label="七端支持层级矩阵">
            <thead><tr><th>平台</th><th>本地生成</th><th>可填稿</th><th>平台已接收</th><th>未验证缺口</th></tr></thead>
            <tbody>{PLATFORM_SUPPORT_MATRIX.map(row => <tr key={row.platform}>
              <td>{row.platform}</td>
              <td>{row.localGenerated ? '是' : '否'}</td>
              <td>{row.fillableDraft ? '是' : '否（仅本机）'}</td>
              <td>{platformReceivedLabel(row.platformReceived)}</td>
              <td>{row.unverifiedGaps.join('、')}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <small>平台已接收始终为否：本模式默认止于发布前，不执行真实登录、上传或发布，也不宣称平台已接收。</small>
        <div className={css.row}>
          <select aria-label="新增账号平台" value={newPlatform}
            onChange={(event) => { setNewPlatform(event.target.value as MultiPlatform) }}>
            {MULTI_PLATFORMS.map(platform => <option key={platform} value={platform}>{platform}</option>)}
          </select>
          <input aria-label="新账号标识" placeholder="账号标识（如 brand）" value={newAccountId}
            onChange={(event) => { setNewAccountId(event.target.value) }} />
          <input aria-label="新账号名称" placeholder="显示名称" value={newAccountName}
            onChange={(event) => { setNewAccountName(event.target.value) }} />
          <button type="button" onClick={submitAccount}>添加账号</button>
        </div>
        <ul className={css.list} aria-label="多账号隔离管理">
          {accounts.map(account => <li key={account.platform + '|' + account.accountId}
            data-platform={account.platform} data-account={account.accountId} data-status={account.status}>
            <span>{account.platform} · {account.accountName}（{account.accountId}） · {account.status === 'active' ? '有效' : '已过期'}</span>
            <button type="button" aria-label={(account.status === 'active' ? '设为已过期 ' : '恢复为有效 ') + account.platform + ' ' + account.accountId}
              onClick={() => { toggleAccount(account) }}>
              {account.status === 'active' ? '设为已过期' : '恢复为有效'}
            </button>
          </li>)}
        </ul>
        <small>过期只暂停同一平台同一账号下的任务，同平台其他账号与其他平台不受影响。</small>
      </section>

      <section className={css.card} aria-label="独立派生稿与发布前准备">
        <div className={css.row}>
          <strong>独立派生稿与发布前准备</strong>
          <button type="button" onClick={downloadManifest}>下载交付清单 JSON</button>
          <button type="button" onClick={retryAffected}>仅重试受影响项</button>
        </div>
        <small>默认止于发布前，未执行真实上传与发布。每端独立改稿与核对实际账号后才可标记本地准备。</small>
        <div className={css.row}>
          <select aria-label="派生平台" value={derivePlatform}
            onChange={(event) => { setDerivePlatform(event.target.value as MultiPlatform) }}>
            {MULTI_PLATFORMS.map(platform => <option key={platform} value={platform}>{platform}</option>)}
          </select>
          <select aria-label="派生账号" value={effectiveAccountId}
            onChange={(event) => { setDeriveAccountId(event.target.value) }}>
            {platformAccounts.map(account => <option key={account.platform + '|' + account.accountId} value={account.accountId}>
              {account.accountName}（{account.accountId}）
            </option>)}
          </select>
          <select aria-label="派生画幅" value={deriveAspect}
            onChange={(event) => { setDeriveAspect(event.target.value === '9:16' ? '9:16' : '16:9') }}>
            <option value="16:9">16:9 · 1280×720</option>
            <option value="9:16">9:16 · 720×1280</option>
          </select>
          <button type="button" disabled={!master || !platformAccounts.length} onClick={deriveEdition}>派生独立稿件</button>
        </div>
        {!editions.length && <small>尚未派生任何稿件。冻结母版并选择平台、账号与画幅后派生。</small>}
        {editions.map((edition) => {
          const label = edition.platform + ' ' + edition.accountId + ' ' + edition.aspect
          return <section className={css.edition} key={edition.id} aria-label={'派生稿 ' + label}
            data-status={edition.status} data-platform={edition.platform} data-account={edition.accountId}>
            <div className={css.row}>
              <strong>{edition.platform} · {edition.accountName} · {edition.aspect}</strong>
              <span className={css.badge} data-status={edition.status}>{STATUS_LABELS[edition.status]}</span>
              <small>母版 v{edition.masterVersion} · {edition.masterHash}</small>
              <small>稿件 v{edition.editionVersion}</small>
            </div>
            <small>
              账号 {edition.accountId} · 平台已接收：否（默认）·
              {edition.staleReason ? STALE_LABELS[edition.staleReason] : '未上传与发布'}
            </small>
            <label className={css.field}>标题
              <input aria-label={'稿件标题 ' + label} value={edition.title}
                onChange={(event) => { editTarget(edition.id, { title: event.target.value }) }} />
            </label>
            <label className={css.field}>正文
              <textarea rows={6} aria-label={'稿件正文 ' + label} value={edition.body}
                onChange={(event) => { editTarget(edition.id, { body: event.target.value }) }} />
            </label>
            <label className={css.field}>话题
              <input aria-label={'稿件话题 ' + label} value={edition.tags}
                onChange={(event) => { editTarget(edition.id, { tags: event.target.value }) }} />
            </label>
            <small>
              {edition.platform === 'X 英文'
                ? `当前合计 ${String(codePointLength([edition.title, edition.body, edition.tags].filter(Boolean).join('\n')))} / 280 码点`
                : `${edition.mediaOrder.length} 项素材顺序 · 媒体顺序仅本端独立生效`}
            </small>
            <ol className={css.list} aria-label={'素材顺序 ' + label}>
              {edition.mediaOrder.map((name, index) => <li key={name + '|' + String(index)}>
                <span>{index + 1}. {name}</span>
                <button type="button" disabled={index === 0} aria-label={'上移 ' + label + ' 素材 ' + String(index + 1)}
                  onClick={() => { moveMedia(edition, index, -1) }}>上移</button>
                <button type="button" disabled={index === edition.mediaOrder.length - 1}
                  aria-label={'下移 ' + label + ' 素材 ' + String(index + 1)}
                  onClick={() => { moveMedia(edition, index, 1) }}>下移</button>
              </li>)}
            </ol>
            <div className={css.row}>
              <select aria-label={'核对实际账号 ' + label} value={verifiedInputs[edition.id] ?? ''}
                onChange={(event) => { setVerifiedInputs(previous => ({ ...previous, [edition.id]: event.target.value })) }}>
                <option value="">请选择实际账号</option>
                {verifiedAccountOptions(edition.platform).map(account =>
                  <option key={account.accountId} value={account.accountId}>
                    {account.accountName}（{account.accountId}）
                  </option>)}
              </select>
              <button type="button" aria-label={'标记本地准备 ' + label} onClick={() => { prepare(edition) }}>标记本地准备</button>
              {edition.status === 'prepared_local' && edition.platform !== '广播' &&
                <button type="button" aria-label={'转入创作台草稿 ' + label} onClick={() => { handOffDraft(edition) }}>转入创作台草稿</button>}
              {(edition.platform === '广播' || edition.status !== 'prepared_local') &&
                <button type="button" aria-label={'下载本端稿件 ' + label} onClick={() => { downloadEdition(edition) }}>下载本端稿件</button>}
            </div>
            {edition.platform === '广播' && <small>广播仅本机成品与串词，不转入创作台草稿；不执行台方上传或播出。</small>}
          </section>
        })}
      </section>

      <section className={css.card} aria-label="参数化批量变体模板">
        <div className={css.row}>
          <strong>参数化批量变体模板（rows.json）</strong>
          {picker({ label: '导入 rows.json', accept: '.json,application/json', pick: importRows })}
          <button type="button" disabled={!!rowParse.error || !rowParse.rows.length}
            onClick={() => { saveText('rows.json', serializeVariantRows(rowParse.rows)) }}>下载 rows.json</button>
        </div>
        <label className={css.field}>rows.json（1–8 行，唯一 rowId 与 (platform, accountId, rowId)，16:9 / 9:16，X 英文 ≤ 280 码点）
          <textarea className={css.rows} rows={10} aria-label="变体模板 rows.json" value={rowsText}
            onChange={(event) => { setRowsText(event.target.value) }} />
        </label>
        {rowParse.error
          ? <span role="alert">{rowParse.error}</span>
          : <small className={css.pass}>模板有效：{rowParse.rows.length} 行</small>}
        {compositionHtml && <>
          <pre className={css.code} aria-label="data-composition-variables">{compositionHtml}</pre>
          <div className={css.row}>
            <button type="button" onClick={() => { saveText('composition-variables.html', compositionHtml) }}>下载 data-composition-variables</button>
          </div>
        </>}
        <div className={css.row}>
          <select aria-label="变体原片" value={effectiveSourceName}
            onChange={(event) => { setSourceName(event.target.value) }}>
            {!clipSources.length && <option value="">请先在粗剪与三端关联原片</option>}
            {clipSources.map(source => <option key={source.name} value={source.name}>{source.name}</option>)}
          </select>
          <label className={css.inline}>起点 秒
            <input type="number" step={0.1} min={0} aria-label="变体起点 秒" value={start}
              onChange={(event) => {
                if (event.target.value === '') return
                const value = Number(event.target.value)
                if (Number.isFinite(value)) setStart(Math.max(0, value))
              }} />
          </label>
          <label className={css.inline}>终点 秒
            <input type="number" step={0.1} min={0} aria-label="变体终点 秒" value={end}
              onChange={(event) => {
                if (event.target.value === '') return
                const value = Number(event.target.value)
                if (Number.isFinite(value)) setEnd(Math.max(0, value))
              }} />
          </label>
          <button type="button" disabled={!master || !rowParse.rows.length || !!rowParse.error || !effectiveLink || end <= start}
            onClick={renderVariants}>渲染变体 MP4</button>
        </div>
        <small>逐行在独立临时目录渲染 16:9（1280×720）或 9:16（720×1280）成片；沿用 M42 音频完整性约束与 CJK textfile 描边（borderw=2）。</small>
        {variants && <>
          <div className={css.row}>
            <strong>已渲染 {variants.items.length} 个独立变体 · {variants.elapsedMs} ms</strong>
            <button type="button" onClick={() => { saveText('variants-manifest.json', variants.manifestJson) }}>下载变体清单 JSON</button>
          </div>
          {variants.items.map(item => <div className={css.player} key={item.result.rowId} aria-label={'变体 ' + item.result.rowId}>
            <strong>{item.result.rowId} · {item.result.platform} · {item.result.aspect}</strong>
            <video controls src={item.url} aria-label={'变体预览 ' + item.result.rowId} />
            <small>
              实测 {item.result.probe.width}×{item.result.probe.height} · {item.result.probe.videoDuration.toFixed(2)} 秒 ·
              音频 {item.result.probe.hasAudio ? '保留' : '无'} · sha256 {item.result.sha256}
            </small>
            <a href={item.url} download={item.result.rowId + '.mp4'}>下载 {item.result.rowId}.mp4</a>
          </div>)}
        </>}
      </section>
    </fieldset>
  </section>
}
