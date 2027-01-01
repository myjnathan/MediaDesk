import { useEffect, useMemo, useRef, useState } from 'react'
import * as eventBridge from './event-bridge.ts'
import {
  ACCOUNT_MEMORY_CATEGORIES, addMemoryRule, buildFeedbackReview, correctMemoryRule, createDelegationPlan,
  deleteMemoryRule, emptyCycleQueueSnapshot, emptyFeedbackState, importAuthorizedFeedback, normalizeDelegationPlan,
  parseDelegationStepsJson, registerEditionRef, resolveAccountMemory, revokeFeedbackBatch, runMemoryCycleOp,
  toggleMemoryRule, updateDelegationPlan,
  type AccountMemoryCategory, type AccountMemoryRule, type CycleQueueItemStatus, type CycleQueuePayload,
  type CycleQueuePlanStatus, type CycleQueueResult, type CycleQueueSnapshot, type DelegationPlan,
  type EditionRef, type FeedbackBatch, type FeedbackRecord, type FeedbackState,
} from './delegated-cycle.ts'
import { MULTI_PLATFORMS, type MultiPlatform } from './multi-platform.ts'
import css from './DelegatedCycleDesk.module.css'

/** Properties supplied by EventDesk for the delegated-cycle mode. */
export type DelegatedCycleDeskProps = {
  scope: string
  title: string
}

type SavedCycle = {
  plan: DelegationPlan | null
  memoryRules: AccountMemoryRule[]
  feedback: FeedbackState
}

type PlanDraft = {
  planId: string
  name: string
  goal: string
  cadence: string
  sourceScope: string
  accountsText: string
  stepsText: string
  maxSteps: string
  maxDurationSec: string
  maxGpuSeconds: string
  maxRetries: string
  stopConditionsText: string
}

const CATEGORY_LABELS: Record<AccountMemoryCategory, string> = {
  stance: '立场',
  language: '语言',
  visual: '视觉',
  content: '内容',
}

const PLAN_STATUS_LABELS: Record<CycleQueuePlanStatus, string> = {
  idle: '未配置',
  active: '运行中',
  paused: '已暂停',
  awaiting_hero_gate: '等待 3D 静图确认',
  budget_exhausted: '预算已耗尽',
  taken_over: '已人工接管',
  cancelled: '已取消（永久墓碑）',
  consent_revoked: '已撤销授权（永久墓碑）',
}

const ITEM_STATUS_LABELS: Record<CycleQueueItemStatus, string> = {
  queued: '排队中',
  running: '运行中',
  completed: '已完成',
  failed_retryable: '失败可重试',
  failed_exhausted: '失败已达上限',
  awaiting_hero_gate: '等待 3D 静图确认',
  cancelled: '已取消',
  interrupted_recoverable: '中断可恢复',
}

const DEFAULT_STEPS_TEXT = JSON.stringify([
  { id: 'hero', label: '3D 单帧定妆', durationSec: 20, gpuSec: 18, requiresHeroGate: true },
  { id: 'render', label: '多端成片渲染', durationSec: 45, gpuSec: 12 },
], null, 2)

function defaultDraft(): PlanDraft {
  return {
    planId: 'plan-main',
    name: '湖畔持续委托',
    goal: '持续发布活动原话短视频并复盘理解度',
    cadence: '每日 1 次',
    sourceScope: '活动原片与选段',
    accountsText: '小红书/default, 抖音/default',
    stepsText: DEFAULT_STEPS_TEXT,
    maxSteps: '4',
    maxDurationSec: '300',
    maxGpuSeconds: '240',
    maxRetries: '2',
    stopConditionsText: '人工取消\n撤销授权\n预算耗尽\n3D 定妆未通过',
  }
}

function draftFromPlan(plan: DelegationPlan | null): PlanDraft {
  if (!plan) return defaultDraft()
  return {
    planId: plan.planId,
    name: plan.name,
    goal: plan.goal,
    cadence: plan.cadence,
    sourceScope: plan.sourceScope,
    accountsText: plan.accounts.join(', '),
    stepsText: JSON.stringify(plan.steps, null, 2),
    maxSteps: String(plan.budget.maxSteps),
    maxDurationSec: String(plan.budget.maxDurationSec),
    maxGpuSeconds: String(plan.budget.maxGpuSeconds),
    maxRetries: String(plan.budget.maxRetries),
    stopConditionsText: plan.stopConditions.join('\n'),
  }
}

function storageKey(scope: string): string {
  return 'alca.cycle.1.' + scope
}

function isRecordLocal(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function platformOf(value: string): MultiPlatform {
  return MULTI_PLATFORMS.find(item => item === value) ?? '小红书'
}

function categoryOf(value: string): AccountMemoryCategory {
  return ACCOUNT_MEMORY_CATEGORIES.find(item => item === value) ?? 'stance'
}

function restorePlan(value: unknown): DelegationPlan | null {
  if (value === null || value === undefined) return null
  try {
    return normalizeDelegationPlan(value)
  } catch {
    return null
  }
}

function restoreMemoryRule(value: unknown): AccountMemoryRule | undefined {
  if (!isRecordLocal(value)) return undefined
  if (typeof value.id !== 'string' || !value.id || typeof value.platform !== 'string' || !value.platform ||
    typeof value.accountId !== 'string' || !value.accountId || typeof value.text !== 'string' || !value.text ||
    typeof value.enabled !== 'boolean' || typeof value.updatedAt !== 'number' || !Number.isFinite(value.updatedAt)) return undefined
  const category = ACCOUNT_MEMORY_CATEGORIES.find(item => item === value.category)
  if (!category) return undefined
  const rule: AccountMemoryRule = {
    id: value.id, platform: value.platform, accountId: value.accountId, category, text: value.text,
    enabled: value.enabled, updatedAt: value.updatedAt,
  }
  if (typeof value.sourceWorkId === 'string' && value.sourceWorkId) rule.sourceWorkId = value.sourceWorkId
  if (typeof value.sourceVersion === 'number' && Number.isSafeInteger(value.sourceVersion) && value.sourceVersion > 0) {
    rule.sourceVersion = value.sourceVersion
  }
  return rule
}

function restoreEditionRef(value: unknown): EditionRef | undefined {
  if (!isRecordLocal(value)) return undefined
  if (typeof value.platform !== 'string' || typeof value.accountId !== 'string' || typeof value.workId !== 'string' ||
    typeof value.postId !== 'string' || typeof value.version !== 'number') return undefined
  return { platform: value.platform, accountId: value.accountId, workId: value.workId, version: value.version, postId: value.postId }
}

function restoreFeedbackRecord(value: unknown): FeedbackRecord | undefined {
  if (!isRecordLocal(value)) return undefined
  if (typeof value.platform !== 'string' || typeof value.accountId !== 'string' || typeof value.workId !== 'string' ||
    typeof value.postId !== 'string' || typeof value.version !== 'number' ||
    typeof value.attempts !== 'number' || typeof value.successes !== 'number') return undefined
  const record: FeedbackRecord = {
    platform: value.platform, accountId: value.accountId, workId: value.workId, version: value.version, postId: value.postId,
    attempts: value.attempts, successes: value.successes,
  }
  if (typeof value.views === 'number') record.views = value.views
  return record
}

function restoreBatch(value: unknown): FeedbackBatch | undefined {
  if (!isRecordLocal(value)) return undefined
  if (typeof value.id !== 'string' || typeof value.source !== 'string' || typeof value.date !== 'string' ||
    typeof value.isolatedSampleOnly !== 'boolean' || typeof value.importedAt !== 'number' || !Array.isArray(value.records)) return undefined
  const records: FeedbackRecord[] = []
  for (const item of value.records) {
    const record = restoreFeedbackRecord(item)
    if (record) records.push(record)
  }
  return {
    id: value.id, source: value.source, date: value.date,
    isolatedSampleOnly: value.isolatedSampleOnly, importedAt: value.importedAt, records,
  }
}

function restoreFeedback(value: unknown): FeedbackState {
  if (!isRecordLocal(value)) return emptyFeedbackState()
  const editionRefs: EditionRef[] = []
  if (Array.isArray(value.editionRefs)) {
    for (const item of value.editionRefs) {
      const ref = restoreEditionRef(item)
      if (ref) editionRefs.push(ref)
    }
  }
  const batches: FeedbackBatch[] = []
  if (Array.isArray(value.batches)) {
    for (const item of value.batches) {
      const batch = restoreBatch(item)
      if (batch) batches.push(batch)
    }
  }
  return { editionRefs, batches }
}

function restoreSaved(scope: string): SavedCycle {
  const fallback: SavedCycle = { plan: null, memoryRules: [], feedback: emptyFeedbackState() }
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
  if (!isRecordLocal(value)) return fallback
  const memoryRules: AccountMemoryRule[] = []
  if (Array.isArray(value.memoryRules)) {
    for (const item of value.memoryRules) {
      const rule = restoreMemoryRule(item)
      if (rule) memoryRules.push(rule)
    }
  }
  return { plan: restorePlan(value.plan), memoryRules, feedback: restoreFeedback(value.feedback) }
}

function persistentQueue(): boolean {
  return typeof eventBridge.cycleQueueAvailable === 'function' && eventBridge.cycleQueueAvailable()
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(Error('无法读取反馈文件。'))
    }
    reader.onerror = () => { reject(Error('无法读取反馈文件。')) }
    reader.readAsText(file)
  })
}

/**
 * Renders the delegated-cycle workspace: budgeted delegation plans with 3D hero gates,
 * strictly isolated per-account memory, authorized feedback review and the persisted queue.
 * @param props - Event scope and activity title.
 * @returns The delegated-cycle region.
 */
export function DelegatedCycleDesk(props: DelegatedCycleDeskProps) {
  return <CycleWorkspace key={props.scope} {...props} />
}

function CycleWorkspace({ scope, title }: DelegatedCycleDeskProps) {
  const key = storageKey(scope)
  const initial = useMemo(() => restoreSaved(scope), [scope])
  const seeded = useMemo<CycleQueueSnapshot>(() => {
    const empty = emptyCycleQueueSnapshot()
    if (initial.plan && !persistentQueue()) return { ...empty, plan: initial.plan, planStatus: 'active' }
    return empty
  }, [initial])
  const memoryRef = useRef<CycleQueueSnapshot>(seeded)
  const [queue, setQueue] = useState<CycleQueueSnapshot>(seeded)
  const [savedPlan, setSavedPlan] = useState<DelegationPlan | null>(initial.plan)
  const [draft, setDraft] = useState<PlanDraft>(() => draftFromPlan(initial.plan))
  const [memoryRules, setMemoryRules] = useState<AccountMemoryRule[]>(initial.memoryRules)
  const [feedback, setFeedback] = useState<FeedbackState>(initial.feedback)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [unsaved, setUnsaved] = useState(false)
  const [memPlatform, setMemPlatform] = useState<MultiPlatform>('小红书')
  const [memAccountId, setMemAccountId] = useState('default')
  const [memCategory, setMemCategory] = useState<AccountMemoryCategory>('stance')
  const [memText, setMemText] = useState('')
  const [editingMemory, setEditingMemory] = useState<{ id: string; text: string }>()
  const [refPlatform, setRefPlatform] = useState<MultiPlatform>('小红书')
  const [refAccountId, setRefAccountId] = useState('default')
  const [refWorkId, setRefWorkId] = useState('work-lake')
  const [refVersion, setRefVersion] = useState('1')
  const [refPostId, setRefPostId] = useState('post-1')
  const [consent, setConsent] = useState(false)
  const [eventKeyInput, setEventKeyInput] = useState('')
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    if (!persistentQueue()) return
    let cancelled = false
    void Promise.resolve().then(() => eventBridge.cycleQueue(scope, { op: 'status' })).then((result) => {
      if (cancelled || !alive.current) return
      memoryRef.current = result.snapshot
      setQueue(result.snapshot)
      const nextPlan = result.snapshot.plan
      if (nextPlan) {
        setSavedPlan(previous => previous && JSON.stringify(previous) === JSON.stringify(nextPlan) ? previous : nextPlan)
      }
    }, (cause: unknown) => {
      if (!cancelled && alive.current) fail(cause)
    })
    return () => { cancelled = true }
  }, [scope])

  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify({ plan: savedPlan, memoryRules, feedback }))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }, [key, savedPlan, memoryRules, feedback])

  function fail(cause: unknown) {
    setNotice('')
    setError(String(cause instanceof Error ? cause.message : cause))
  }

  function noticeOf(message: string) {
    setError('')
    setNotice(message)
  }

  const displayPlan = queue.plan ?? savedPlan
  const used = queue.budgetUsed
  const gateSteps = displayPlan ? displayPlan.steps.filter(step => step.requiresHeroGate === true) : []
  const awaitingItems = queue.items.filter(item => item.status === 'awaiting_hero_gate')
  const planStepCount = displayPlan ? displayPlan.steps.length : 0
  const selectedAccount = memAccountId.trim()
  const accountRules = memoryRules.filter(rule => rule.platform === memPlatform && rule.accountId === selectedAccount)
  const effectiveMemory = resolveAccountMemory(memoryRules, memPlatform, selectedAccount)
  const review = useMemo(() => buildFeedbackReview(feedback), [feedback])
  const persistent = persistentQueue()

  async function queueAction(payload: CycleQueuePayload): Promise<CycleQueueResult | undefined> {
    setError('')
    try {
      let result: CycleQueueResult
      if (persistentQueue()) {
        result = await eventBridge.cycleQueue(scope, payload)
      } else {
        result = runMemoryCycleOp(memoryRef.current, payload)
        memoryRef.current = result.snapshot
      }
      if (!alive.current) return undefined
      setQueue(result.snapshot)
      const nextPlan = result.snapshot.plan
      if (nextPlan) {
        setSavedPlan(previous => previous && previous.planId === nextPlan.planId &&
          JSON.stringify(previous) === JSON.stringify(nextPlan) ? previous : nextPlan)
      }
      return result
    } catch (cause) {
      if (alive.current) fail(cause)
      return undefined
    }
  }

  function submitPlan() {
    try {
      const steps = parseDelegationStepsJson(draft.stepsText)
      const accounts = draft.accountsText.split(/[,\n，]+/).map(item => item.trim()).filter(Boolean)
      const budget = {
        maxSteps: Number(draft.maxSteps),
        maxDurationSec: Number(draft.maxDurationSec),
        maxGpuSeconds: Number(draft.maxGpuSeconds),
        maxRetries: Number(draft.maxRetries),
      }
      const stopConditions = draft.stopConditionsText.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
      const fields = {
        name: draft.name,
        goal: draft.goal,
        cadence: draft.cadence,
        sourceScope: draft.sourceScope,
        accounts,
        steps,
        budget,
        stopConditions,
      }
      const planIdText = draft.planId.trim()
      const plan = savedPlan && savedPlan.planId === planIdText
        ? updateDelegationPlan(savedPlan, fields)
        : createDelegationPlan({ planId: planIdText, ...fields })
      setSavedPlan(plan)
      void queueAction({ op: 'configure', plan }).then((result) => {
        if (result) noticeOf(`已保存持续委托计划：${plan.name}（${plan.planId}）。`)
      })
    } catch (cause) {
      fail(cause)
    }
  }

  function lifecycle(op: 'pause' | 'resume' | 'takeover' | 'cancel' | 'revoke-consent', message: string) {
    void queueAction({ op }).then((result) => {
      if (result) noticeOf(message)
    })
  }

  function submitMemory() {
    try {
      const next = addMemoryRule(memoryRules, {
        platform: memPlatform, accountId: memAccountId, category: memCategory, text: memText,
      })
      setMemoryRules(next)
      setMemText('')
      noticeOf('已新增按账号记忆规则。')
    } catch (cause) {
      fail(cause)
    }
  }

  function saveMemoryCorrection() {
    if (!editingMemory) return
    try {
      const next = correctMemoryRule(memoryRules, editingMemory.id, { text: editingMemory.text })
      setMemoryRules(next)
      setEditingMemory(undefined)
      noticeOf('已纠正记忆规则。')
    } catch (cause) {
      fail(cause)
    }
  }

  function toggleMemory(rule: AccountMemoryRule) {
    try {
      setMemoryRules(toggleMemoryRule(memoryRules, rule.id))
      noticeOf(rule.enabled ? '已停用记忆规则。' : '已恢复记忆规则。')
    } catch (cause) {
      fail(cause)
    }
  }

  function removeMemory(rule: AccountMemoryRule) {
    setMemoryRules(deleteMemoryRule(memoryRules, rule.id))
    if (editingMemory?.id === rule.id) setEditingMemory(undefined)
    noticeOf('已删除记忆规则。')
  }

  function submitEditionRef() {
    try {
      const next = registerEditionRef(feedback, {
        platform: refPlatform,
        accountId: refAccountId,
        workId: refWorkId,
        version: Number(refVersion),
        postId: refPostId,
      })
      setFeedback(next)
      noticeOf(`已登记作品版本引用：${refPlatform} · ${refPostId}。`)
    } catch (cause) {
      fail(cause)
    }
  }

  async function importFeedback(file: File) {
    setError('')
    try {
      if (file.size > 64 * 1024) throw Error('反馈 JSON 超过 64 KB 上限。')
      const text = await readFileText(file)
      if (!alive.current) return
      const result = importAuthorizedFeedback(feedback, text, consent)
      setFeedback(result.state)
      if (result.deduplicated) noticeOf('记录已存在，未重复导入。')
      else noticeOf(`已导入 ${String(result.batch?.records.length ?? 0)} 条授权反馈。`)
    } catch (cause) {
      if (alive.current) fail(cause)
    } finally {
      if (alive.current) setConsent(false)
    }
  }

  function revokeBatch(batchId: string) {
    setFeedback(revokeFeedbackBatch(feedback, batchId))
    noticeOf('已整批撤回该批次反馈及其派生指标与推断，作品版本引用保持完整。')
  }

  function enqueueEvent() {
    const eventKey = eventKeyInput.trim()
    if (!eventKey) {
      fail(Error('请填写事件标识。'))
      return
    }
    setError('')
    void queueAction({ op: 'enqueue', eventKey }).then((result) => {
      if (!result) return
      if (result.deduplicated) {
        noticeOf('重复事件已去重，未重复入队。')
      } else {
        setEventKeyInput('')
        noticeOf(`已入队事件：${eventKey}。`)
      }
    })
  }

  function runTick(simulateFail: boolean) {
    const beforeLog = queue.sideEffectLog.length
    const beforeSteps = queue.budgetUsed.stepsUsed
    void queueAction({ op: 'tick', ...(simulateFail ? { simulateFail: true } : {}) }).then((result) => {
      if (!result) return
      const next = result.snapshot
      if (next.planStatus === 'awaiting_hero_gate') {
        noticeOf('遇到 3D 静图停点：等待人工批准后才能继续推进。')
        return
      }
      if (next.planStatus === 'budget_exhausted') {
        noticeOf('预算已耗尽：已停机，未新增副作用记录。')
        return
      }
      if (next.planStatus !== 'active') {
        noticeOf('当前计划不在运行状态，未执行步骤。')
        return
      }
      if (simulateFail && next.sideEffectLog.length === beforeLog) {
        noticeOf('模拟执行失败：已按重试上限记录，未新增副作用。')
        return
      }
      if (next.sideEffectLog.length > beforeLog && next.budgetUsed.stepsUsed > beforeSteps) {
        noticeOf('已推进一个步骤并记录副作用。')
        return
      }
      noticeOf('队列中没有可执行的排队任务。')
    })
  }

  function approveHero() {
    void queueAction({ op: 'approve-hero' }).then((result) => {
      if (result) noticeOf('已批准 3D 静图定妆，任务回到队列。')
    })
  }

  function retryFailed() {
    void queueAction({ op: 'retry' }).then((result) => {
      if (result) noticeOf('已将失败或中断任务放回队列。')
    })
  }

  function recoverInterrupted() {
    const before = queue.recoveredCount
    void queueAction({ op: 'recover' }).then((result) => {
      if (!result) return
      const recovered = result.snapshot.recoveredCount - before
      if (recovered > 0) noticeOf(`已恢复中断任务 ${String(recovered)} 个为可恢复状态，不会静默重放。`)
      else noticeOf('没有需要恢复的中断任务。')
    })
  }

  function refreshQueue() {
    void queueAction({ op: 'status' }).then((result) => {
      if (result) noticeOf('已刷新队列状态。')
    })
  }

  return <section className={css.cycle} aria-label="持续委托制作台">
    <header className={css.bar}>
      <strong>持续委托制作台</strong>
      {notice && <span role="status">{notice}</span>}
      {unsaved && <span role="alert">本机保存失败，请先下载计划与复盘内容再离开。</span>}
      {error && <span role="alert">{error}</span>}
    </header>
    <div className={css.stack}>
      <section className={css.card} aria-label="持续委托计划与预算停点">
        <div className={css.row}>
          <strong>持续委托计划与预算停点</strong>
          <span className={css.badge} data-status={queue.planStatus}>{PLAN_STATUS_LABELS[queue.planStatus]}</span>
          {queue.stopReason && <small>停机原因：{queue.stopReason}</small>}
        </div>
        <small>
          {`活动：${title} · 计划 ${displayPlan ? displayPlan.planId : '未配置'} · 预算已用 ${used.stepsUsed}/${displayPlan ? displayPlan.budget.maxSteps : '-'} 步 · ${used.durationSecUsed}/${displayPlan ? displayPlan.budget.maxDurationSec : '-'} 秒 · GPU ${used.gpuSecondsUsed}/${displayPlan ? displayPlan.budget.maxGpuSeconds : '-'} 秒`}
        </small>
        <small>
          {`3D 静图停点：${gateSteps.length ? gateSteps.map(step => step.label + '（' + step.id + '）').join('、') : '无'} · 待确认任务 ${awaitingItems.length} 个`}
        </small>
        {queue.tombstone && <p className={css.warn}>
          永久墓碑：{queue.tombstone.kind === 'consent_revoked' ? '已撤销授权' : '已取消'} ·
          后续入队、执行、重试与批准零副作用。
        </p>}
        <div className={css.row}>
          <label className={css.inline}>计划标识
            <input aria-label="委托计划标识" value={draft.planId}
              onChange={(event) => { setDraft({ ...draft, planId: event.target.value }) }} />
          </label>
          <label className={css.inline}>计划名称
            <input aria-label="委托计划名称" value={draft.name}
              onChange={(event) => { setDraft({ ...draft, name: event.target.value }) }} />
          </label>
          <label className={css.inline}>频率
            <input aria-label="委托频率" value={draft.cadence}
              onChange={(event) => { setDraft({ ...draft, cadence: event.target.value }) }} />
          </label>
          <label className={css.inline}>素材范围
            <input aria-label="素材范围" value={draft.sourceScope}
              onChange={(event) => { setDraft({ ...draft, sourceScope: event.target.value }) }} />
          </label>
        </div>
        <label className={css.field}>委托目标
          <input aria-label="委托目标" value={draft.goal}
            onChange={(event) => { setDraft({ ...draft, goal: event.target.value }) }} />
        </label>
        <label className={css.field}>账号清单（逗号分隔，如 小红书/default, 抖音/default）
          <input aria-label="委托账号清单" value={draft.accountsText}
            onChange={(event) => { setDraft({ ...draft, accountsText: event.target.value }) }} />
        </label>
        <label className={css.field}>委托步骤 JSON（有序；steps 含 id、label、durationSec、gpuSec 与可选 requiresHeroGate）
          <textarea rows={8} aria-label="委托步骤 JSON" value={draft.stepsText}
            onChange={(event) => { setDraft({ ...draft, stepsText: event.target.value }) }} />
        </label>
        <div className={css.row}>
          <label className={css.inline}>最大步骤
            <input type="number" min={1} aria-label="预算最大步骤" value={draft.maxSteps}
              onChange={(event) => { setDraft({ ...draft, maxSteps: event.target.value }) }} />
          </label>
          <label className={css.inline}>最大时长 秒
            <input type="number" min={1} aria-label="预算最大时长 秒" value={draft.maxDurationSec}
              onChange={(event) => { setDraft({ ...draft, maxDurationSec: event.target.value }) }} />
          </label>
          <label className={css.inline}>最大 GPU 秒
            <input type="number" min={1} aria-label="预算最大 GPU 秒" value={draft.maxGpuSeconds}
              onChange={(event) => { setDraft({ ...draft, maxGpuSeconds: event.target.value }) }} />
          </label>
          <label className={css.inline}>最大重试次数
            <input type="number" min={1} aria-label="预算最大重试次数" value={draft.maxRetries}
              onChange={(event) => { setDraft({ ...draft, maxRetries: event.target.value }) }} />
          </label>
        </div>
        <label className={css.field}>停止条件（每行一条）
          <textarea rows={3} aria-label="停止条件" value={draft.stopConditionsText}
            onChange={(event) => { setDraft({ ...draft, stopConditionsText: event.target.value }) }} />
        </label>
        <div className={css.row}>
          <button type="button" onClick={submitPlan}>保存委托计划</button>
          <button type="button" onClick={() => { lifecycle('pause', '已暂停持续委托计划。') }}>暂停委托</button>
          <button type="button" onClick={() => { lifecycle('resume', '已继续持续委托计划。') }}>继续委托</button>
          <button type="button" onClick={() => { lifecycle('takeover', '已人工接管，自动执行已停止。') }}>人工接管</button>
          <button type="button" onClick={() => { lifecycle('cancel', '已取消委托并建立永久墓碑。') }}>取消委托</button>
          <button type="button" onClick={() => { lifecycle('revoke-consent', '已撤销授权并建立永久墓碑。') }}>撤销授权</button>
        </div>
        <small>预算先查后执行：超出任一项上限即切入 budget_exhausted 停机且零副作用；3D 静图停点未批准前不会推进步骤；暂停、修改、接管、取消与撤销授权均即时生效。</small>
      </section>

      <section className={css.card} aria-label="按账号记忆控制">
        <strong>按账号记忆控制</strong>
        <small>严格按（平台, 账号）隔离：读取某账号生效记忆时绝不混入其他账号、已停用或已删除规则；密钥、令牌、Cookie、邮箱与手机号等私密文本会被拒绝。</small>
        <div className={css.row}>
          <select aria-label="记忆平台" value={memPlatform}
            onChange={(event) => { setMemPlatform(platformOf(event.target.value)) }}>
            {MULTI_PLATFORMS.map(platform => <option key={platform} value={platform}>{platform}</option>)}
          </select>
          <input aria-label="记忆账号" placeholder="账号标识" value={memAccountId}
            onChange={(event) => { setMemAccountId(event.target.value) }} />
          <select aria-label="记忆类别" value={memCategory}
            onChange={(event) => { setMemCategory(categoryOf(event.target.value)) }}>
            {ACCOUNT_MEMORY_CATEGORIES.map(category => <option key={category} value={category}>{CATEGORY_LABELS[category]}</option>)}
          </select>
          <input aria-label="记忆文本" placeholder="如 保持克制语气，先讲现场细节" maxLength={200} value={memText}
            onChange={(event) => { setMemText(event.target.value) }} />
          <button type="button" onClick={submitMemory}>新增记忆规则</button>
        </div>
        <div className={css.effective} aria-label="当前账号生效记忆">
          <strong>{memPlatform} · {selectedAccount || '未填账号'} 生效记忆（{effectiveMemory.length} 条）</strong>
          {effectiveMemory.length === 0
            ? <small>该账号暂无生效记忆。</small>
            : <ul className={css.list}>{effectiveMemory.map(rule => <li key={rule.id}>
              <span>{CATEGORY_LABELS[rule.category]} · {rule.text}</span>
            </li>)}</ul>}
        </div>
        <strong>当前账号记忆规则管理</strong>
        {accountRules.length === 0
          ? <small>该账号暂无记忆规则。</small>
          : <ul className={css.list} aria-label="当前账号记忆规则">
            {accountRules.map(rule => <li key={rule.id} data-rule={rule.id} data-enabled={rule.enabled}>
              <span>{CATEGORY_LABELS[rule.category]} · {rule.enabled ? '已启用' : '已停用'} · {rule.text}</span>
              {editingMemory?.id === rule.id
                ? <>
                  <input aria-label="修正记忆文本" maxLength={200} value={editingMemory.text}
                    onChange={(event) => { setEditingMemory({ id: rule.id, text: event.target.value }) }} />
                  <button type="button" onClick={saveMemoryCorrection}>保存记忆纠正</button>
                  <button type="button" onClick={() => { setEditingMemory(undefined) }}>取消记忆纠正</button>
                </>
                : <>
                  <button type="button" aria-label={'纠正记忆 ' + rule.id}
                    onClick={() => { setEditingMemory({ id: rule.id, text: rule.text }) }}>纠正</button>
                  <button type="button" aria-label={(rule.enabled ? '停用记忆 ' : '恢复记忆 ') + rule.id}
                    onClick={() => { toggleMemory(rule) }}>{rule.enabled ? '停用' : '恢复'}</button>
                  <button type="button" aria-label={'删除记忆 ' + rule.id}
                    onClick={() => { removeMemory(rule) }}>删除</button>
                </>}
            </li>)}
          </ul>}
      </section>

      <section className={css.card} aria-label="授权反馈导入与复盘">
        <strong>授权反馈导入与复盘</strong>
        <small>先登记作品版本引用，再显式确认授权后导入 1–100 条、≤ 64 KB 的反馈 JSON；未登记版本、冲突重复帖与未授权导入会被拒绝。</small>
        <div className={css.row}>
          <select aria-label="引用平台" value={refPlatform}
            onChange={(event) => { setRefPlatform(platformOf(event.target.value)) }}>
            {MULTI_PLATFORMS.map(platform => <option key={platform} value={platform}>{platform}</option>)}
          </select>
          <input aria-label="引用账号" placeholder="账号标识" value={refAccountId}
            onChange={(event) => { setRefAccountId(event.target.value) }} />
          <input aria-label="引用作品标识" placeholder="作品标识" value={refWorkId}
            onChange={(event) => { setRefWorkId(event.target.value) }} />
          <input type="number" min={1} aria-label="引用版本号" value={refVersion}
            onChange={(event) => { setRefVersion(event.target.value) }} />
          <input aria-label="引用帖子标识" placeholder="平台帖子 ID（非网址）" value={refPostId}
            onChange={(event) => { setRefPostId(event.target.value) }} />
          <button type="button" onClick={submitEditionRef}>登记作品版本引用</button>
        </div>
        {feedback.editionRefs.length === 0
          ? <small>尚未登记作品版本引用。</small>
          : <ul className={css.list} aria-label="已登记作品版本引用">
            {feedback.editionRefs.map(ref => <li key={ref.platform + '|' + ref.postId}>
              <span>{ref.platform} · {ref.accountId} · {ref.workId} v{ref.version} · 帖子 {ref.postId}</span>
            </li>)}
          </ul>}
        <div className={css.row}>
          <label className={css.inline}>
            <input type="checkbox" aria-label="我有权使用这份反馈" checked={consent}
              onChange={(event) => { setConsent(event.target.checked) }} />
            我有权使用这份反馈
          </label>
          <label className={css.picker}>选择反馈 JSON
            <input type="file" accept=".json,application/json" aria-label="选择反馈 JSON" disabled={!consent}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void importFeedback(file)
              }} />
          </label>
        </div>
        {feedback.batches.length > 0 && <ul className={css.list} aria-label="已导入反馈批次">
          {feedback.batches.map(batch => <li key={batch.id} data-batch={batch.id}>
            <span>
              {batch.source} · {batch.date} · {batch.records.length} 条 ·
              {batch.isolatedSampleOnly ? '隔离样本' : '真实授权样本'} · 批次 {batch.id.slice(0, 8)}
            </span>
            <button type="button" aria-label={'撤回整批反馈 ' + batch.id} onClick={() => { revokeBatch(batch.id) }}>撤回整批反馈</button>
          </li>)}
        </ul>}
        <p>{review.isolatedSampleNotice}</p>
        <strong>观察（实测数字）</strong>
        {review.observations.length === 0
          ? <small>暂无授权反馈观测。</small>
          : <div className={css.table}>
            <table aria-label="反馈观察">
              <thead><tr>
                <th>引用</th><th>平台</th><th>账号</th><th>作品版本</th><th>帖子</th>
                <th>播放</th><th>成功/尝试</th><th>成功率</th><th>理解度</th>
              </tr></thead>
              <tbody>{review.observations.map(observation => <tr key={observation.id}>
                <td>{observation.citation}</td>
                <td>{observation.platform}</td>
                <td>{observation.accountId}</td>
                <td>{observation.workId} v{observation.version}</td>
                <td>{observation.postId}</td>
                <td>{observation.views !== undefined ? String(observation.views) : '—'}</td>
                <td>{observation.successes}/{observation.attempts}</td>
                <td>{observation.rate !== undefined ? String(Math.round(observation.rate * 10) / 10) + '%' : '—'}</td>
                <td>
                  {observation.comprehension.status === 'measured'
                    ? '已测量 · ' + observation.comprehension.reason
                    : '未知 · ' + observation.comprehension.reason}
                </td>
              </tr>)}</tbody>
            </table>
          </div>}
        <strong>推断与下轮选题</strong>
        {review.inferences.length === 0
          ? <small>暂无可支持的推断：仅有播放量无法支持因果推断，理解程度保持未知。</small>
          : <ul className={css.list} aria-label="反馈推断">
            {review.inferences.map(inference => <li key={inference.id}>
              <span><strong>推断：</strong>{inference.hypothesis}</span>
              <small>其他解释：{inference.alternativeExplanation}</small>
              <small>下轮选题建议：{inference.nextTopicSuggestion}</small>
              <small>依据观察：{inference.basedOnObservationIds.join('、')}</small>
              <small>声明：{inference.disclaimer}</small>
            </li>)}
          </ul>}
      </section>

      <section className={css.card} aria-label="后台委托队列">
        <div className={css.row}>
          <strong>后台委托队列</strong>
          <span className={css.badge} data-mode={persistent ? 'persistent' : 'memory'}>
            {persistent ? '持久化队列（userData/cycle-queues）' : '内存回退队列（未连接桌面持久化）'}
          </span>
        </div>
        <small>
          计划状态 {PLAN_STATUS_LABELS[queue.planStatus]} · 去重键 {queue.dedupKeys.length} 个 ·
          恢复计数 {queue.recoveredCount} · 副作用记录 {queue.sideEffectLog.length} 条
        </small>
        <div className={css.row}>
          <input aria-label="事件标识" placeholder="如 event-001" value={eventKeyInput}
            onChange={(event) => { setEventKeyInput(event.target.value) }} />
          <button type="button" onClick={enqueueEvent}>入队事件</button>
          <button type="button" onClick={() => { runTick(false) }}>执行下一步</button>
          <button type="button" onClick={() => { runTick(true) }}>模拟失败执行</button>
          <button type="button" onClick={approveHero}>批准 3D 静图</button>
          <button type="button" onClick={retryFailed}>重试失败项</button>
          <button type="button" onClick={recoverInterrupted}>恢复中断任务</button>
          <button type="button" onClick={refreshQueue}>刷新队列状态</button>
        </div>
        <small>单并发逐步骤执行；重复事件按 planId:eventKey 去重；3D 停点未批准不推进；取消或撤销授权后建立永久墓碑且零新增副作用。</small>
        {queue.items.length === 0
          ? <small>暂无队列任务。</small>
          : <div className={css.table}>
            <table aria-label="委托队列任务">
              <thead><tr>
                <th>事件</th><th>状态</th><th>步骤进度</th><th>尝试</th><th>3D 定妆</th><th>去重键</th><th>最近错误</th>
              </tr></thead>
              <tbody>{queue.items.map(item => <tr key={item.id} data-status={item.status}>
                <td>{item.eventKey}</td>
                <td>{ITEM_STATUS_LABELS[item.status]}</td>
                <td>{item.stepIndex}/{planStepCount}</td>
                <td>{item.attempts}</td>
                <td>{gateSteps.length ? (item.heroApproved ? '已批准' : '未批准') : '—'}</td>
                <td>{item.dedupKey}</td>
                <td>{item.lastError ?? '—'}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        {queue.sideEffectLog.length === 0
          ? <small>暂无副作用记录。</small>
          : <div className={css.table}>
            <table aria-label="副作用记录">
              <thead><tr><th>时间</th><th>事件</th><th>步骤</th><th>动作</th><th>说明</th></tr></thead>
              <tbody>{queue.sideEffectLog.map(entry => <tr key={entry.id}>
                <td>{new Date(entry.at).toLocaleString()}</td>
                <td>{entry.eventKey}</td>
                <td>{entry.stepId}</td>
                <td>{entry.action}</td>
                <td>{entry.note}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </section>
    </div>
  </section>
}
