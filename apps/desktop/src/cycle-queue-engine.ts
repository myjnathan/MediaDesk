import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { z } from 'zod'

/** Strict plan identifier pattern shared by configuration and stored snapshots. */
const PLAN_ID = /^[A-Za-z0-9_-]{1,64}$/

/** Maximum accepted project or scope identifier length before hashing. */
const MAX_SCOPE_TEXT = 512

const stepSchema = z.strictObject({
  id: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  label: z.string().trim().min(1).max(120),
  durationSec: z.number().positive().max(86_400),
  gpuSec: z.number().min(0).max(86_400),
  requiresHeroGate: z.boolean().optional(),
})

const budgetSchema = z.strictObject({
  maxSteps: z.number().int().min(1).max(10_000),
  maxDurationSec: z.number().positive().max(86_400_000),
  maxGpuSeconds: z.number().positive().max(86_400_000),
  maxRetries: z.number().int().min(1).max(1_000),
})

const planBaseSchema = z.strictObject({
  planId: z.string().min(1).max(64).regex(PLAN_ID),
  name: z.string().trim().min(1).max(120),
  goal: z.string().trim().min(1).max(500),
  cadence: z.string().trim().min(1).max(80),
  sourceScope: z.string().trim().min(1).max(200),
  accounts: z.array(z.string().trim().min(1).max(64)).min(1).max(16),
  steps: z.array(stepSchema).min(1).max(20),
  budget: budgetSchema,
  stopConditions: z.array(z.string().trim().min(1).max(200)).max(20),
})

const planSchema = planBaseSchema.refine(
  plan => new Set(plan.steps.map(step => step.id)).size === plan.steps.length,
  { message: '步骤标识不能重复。' },
)

/** One ordered delegation step. */
export type CycleStep = z.infer<typeof stepSchema>

/** Delegation budget ceilings. */
export type CycleBudget = z.infer<typeof budgetSchema>

/** Validated delegation plan. */
export type CyclePlan = z.infer<typeof planBaseSchema>

const itemStatusSchema = z.enum([
  'queued', 'running', 'completed', 'failed_retryable', 'failed_exhausted', 'awaiting_hero_gate', 'cancelled', 'interrupted_recoverable',
])

const planStatusSchema = z.enum([
  'idle', 'active', 'paused', 'awaiting_hero_gate', 'budget_exhausted', 'taken_over', 'cancelled', 'consent_revoked',
])

const itemSchema = z.strictObject({
  id: z.string().min(1).max(80),
  eventKey: z.string().min(1).max(200),
  dedupKey: z.string().min(1).max(300),
  status: itemStatusSchema,
  stepIndex: z.number().int().min(0).max(1_000),
  attempts: z.number().int().min(0).max(1_000),
  lastError: z.string().max(500).nullable(),
  heroApproved: z.boolean(),
  enqueuedAt: z.number(),
  updatedAt: z.number(),
})

const sideEffectSchema = z.strictObject({
  id: z.string().min(1).max(80),
  at: z.number(),
  eventKey: z.string().min(1).max(200),
  stepId: z.string().min(1).max(64),
  action: z.string().min(1).max(80),
  note: z.string().min(1).max(300),
})

const budgetUsageSchema = z.strictObject({
  stepsUsed: z.number().int().min(0).max(1_000_000),
  durationSecUsed: z.number().min(0).max(1_000_000_000),
  gpuSecondsUsed: z.number().min(0).max(1_000_000_000),
})

const tombstoneSchema = z.strictObject({
  planId: z.string().min(1).max(64),
  kind: z.enum(['cancelled', 'consent_revoked']),
  at: z.number(),
  reason: z.string().min(1).max(200),
})

const snapshotSchema = z.strictObject({
  plan: planBaseSchema.nullable(),
  planStatus: planStatusSchema,
  stopReason: z.string().max(300).nullable(),
  items: z.array(itemSchema).max(10_000),
  dedupKeys: z.array(z.string().max(300)).max(10_000),
  budgetUsed: budgetUsageSchema,
  sideEffectLog: z.array(sideEffectSchema).max(100_000),
  recoveredCount: z.number().int().min(0).max(1_000_000),
  tombstone: tombstoneSchema.nullable(),
})

/** Queue plan lifecycle status. */
export type CyclePlanStatus = z.infer<typeof planStatusSchema>

/** Queue item lifecycle status. */
export type CycleItemStatus = z.infer<typeof itemStatusSchema>

/** One persisted queue task. */
export type CycleQueueItem = z.infer<typeof itemSchema>

/** One auditable automated side effect. */
export type CycleSideEffectEntry = z.infer<typeof sideEffectSchema>

/** Accumulated budget usage across executed steps. */
export type CycleBudgetUsage = z.infer<typeof budgetUsageSchema>

/** Permanent cancellation or consent-revocation tombstone. */
export type CycleQueueTombstone = z.infer<typeof tombstoneSchema>

/** Full queue state returned in every operation result. */
export type CycleQueueSnapshot = z.infer<typeof snapshotSchema>

/** Structured result returned by `runCycleQueueOp`. */
export type CycleQueueResult = {
  ok: true
  deduplicated?: boolean
  skipped?: boolean
  snapshot: CycleQueueSnapshot
}

const requestSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('status') }),
  z.strictObject({ op: z.literal('configure'), plan: planSchema }),
  z.strictObject({ op: z.literal('enqueue'), eventKey: z.string().trim().min(1).max(200) }),
  z.strictObject({ op: z.literal('tick'), simulateFail: z.boolean().optional() }),
  z.strictObject({ op: z.literal('approve-hero') }),
  z.strictObject({ op: z.literal('pause') }),
  z.strictObject({ op: z.literal('resume') }),
  z.strictObject({ op: z.literal('retry'), itemId: z.string().min(1).max(80).optional() }),
  z.strictObject({ op: z.literal('takeover') }),
  z.strictObject({ op: z.literal('cancel') }),
  z.strictObject({ op: z.literal('revoke-consent') }),
  z.strictObject({ op: z.literal('recover') }),
])

function emptySnapshot(): CycleQueueSnapshot {
  return {
    plan: null,
    planStatus: 'idle',
    stopReason: null,
    items: [],
    dedupKeys: [],
    budgetUsed: { stepsUsed: 0, durationSecUsed: 0, gpuSecondsUsed: 0 },
    sideEffectLog: [],
    recoveredCount: 0,
    tombstone: null,
  }
}

function queueFileName(project: string, scope: string): string {
  return createHash('sha256').update(project + '|' + scope).digest('hex').slice(0, 32) + '.json'
}

function itemIdOf(dedupKey: string): string {
  return 'item-' + createHash('sha256').update(dedupKey).digest('hex').slice(0, 12)
}

function missingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

async function loadSnapshot(file: string): Promise<CycleQueueSnapshot> {
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (missingFile(error)) return emptySnapshot()
    throw Error('无法读取委托队列状态文件，请检查本机磁盘权限。')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw Error('委托队列状态文件损坏，无法读取。')
  }
  const result = snapshotSchema.safeParse(parsed)
  if (!result.success) throw Error('委托队列状态文件损坏，无法读取。')
  return result.data
}

async function saveSnapshot(target: string, snapshot: CycleQueueSnapshot): Promise<void> {
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const tmp = target + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, JSON.stringify(snapshot, null, 2), { encoding: 'utf8', mode: 0o600 })
    await rename(tmp, target)
  } catch (error) {
    await rm(tmp, { force: true }).then(() => undefined, (_cleanup: unknown) => undefined)
    throw error
  }
}

const locks = new Map<string, Promise<void>>()

async function withQueueLock<T>(file: string, action: () => Promise<T>): Promise<T> {
  const previous = locks.get(file) ?? Promise.resolve()
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => { release = resolve })
  const tail = previous.then(() => gate)
  locks.set(file, tail)
  await previous
  try {
    return await action()
  } finally {
    release()
    if (locks.get(file) === tail) locks.delete(file)
  }
}

function terminalError(snapshot: CycleQueueSnapshot): Error | undefined {
  if (snapshot.tombstone?.kind === 'cancelled' || snapshot.planStatus === 'cancelled') {
    return Error('持续委托已取消并建立永久墓碑，后续入队、执行、重试与批准均零副作用。')
  }
  if (snapshot.tombstone?.kind === 'consent_revoked' || snapshot.planStatus === 'consent_revoked') {
    return Error('持续委托已撤销授权并建立永久墓碑，后续入队、执行、重试与批准均零副作用。')
  }
  if (snapshot.planStatus === 'taken_over') {
    return Error('持续委托已由人工接管，自动队列执行已停止。')
  }
  return undefined
}

function withTombstone(snapshot: CycleQueueSnapshot, kind: 'cancelled' | 'consent_revoked', reason: string): CycleQueueSnapshot {
  const plan = requirePlan(snapshot)
  const now = Date.now()
  const items = snapshot.items.map(item => item.status === 'queued' || item.status === 'running' || item.status === 'awaiting_hero_gate'
    ? { ...item, status: 'cancelled' as const, updatedAt: now }
    : item)
  return {
    ...snapshot,
    planStatus: kind,
    stopReason: reason,
    items,
    tombstone: { planId: plan.planId, kind, at: now, reason },
  }
}

function requirePlan(snapshot: CycleQueueSnapshot): CyclePlan {
  if (!snapshot.plan) throw Error('请先配置持续委托计划。')
  return snapshot.plan
}

function stepBudgetFits(plan: CyclePlan, used: CycleBudgetUsage, step: CycleStep | undefined): boolean {
  if (!step) return false
  return used.stepsUsed + 1 <= plan.budget.maxSteps &&
    used.durationSecUsed + step.durationSec <= plan.budget.maxDurationSec &&
    used.gpuSecondsUsed + step.gpuSec <= plan.budget.maxGpuSeconds
}

type ParsedRequest = z.infer<typeof requestSchema>

function applyPlan(snapshot: CycleQueueSnapshot, plan: CyclePlan): CycleQueueSnapshot {
  if (snapshot.tombstone && snapshot.plan?.planId === plan.planId) {
    throw Error('该委托计划已进入永久墓碑，不能重新配置；可使用新的 planId 新建委托。')
  }
  if (snapshot.plan && snapshot.plan.planId === plan.planId) {
    const awaiting = snapshot.items.some(item => item.status === 'awaiting_hero_gate')
    return {
      ...snapshot,
      plan,
      planStatus: awaiting ? 'awaiting_hero_gate' : 'active',
      stopReason: awaiting ? '等待 3D 静图定妆确认' : null,
    }
  }
  return { ...emptySnapshot(), plan, planStatus: 'active' }
}

function applyEnqueue(snapshot: CycleQueueSnapshot, eventKey: string): { snapshot: CycleQueueSnapshot; deduplicated: boolean } {
  const plan = requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能继续入队；请调整预算后重试。')
  const dedupKey = plan.planId + ':' + eventKey
  if (snapshot.dedupKeys.includes(dedupKey)) return { snapshot, deduplicated: true }
  const now = Date.now()
  const item: CycleQueueItem = {
    id: itemIdOf(dedupKey),
    eventKey,
    dedupKey,
    status: 'queued',
    stepIndex: 0,
    attempts: 0,
    lastError: null,
    heroApproved: false,
    enqueuedAt: now,
    updatedAt: now,
  }
  return {
    snapshot: { ...snapshot, items: [...snapshot.items, item], dedupKeys: [...snapshot.dedupKeys, dedupKey] },
    deduplicated: false,
  }
}

function applyTick(snapshot: CycleQueueSnapshot, simulateFail: boolean): CycleQueueSnapshot {
  const plan = requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus !== 'active') return snapshot
  if (snapshot.items.some(item => item.status === 'running')) {
    throw Error('存在上次未完成的运行中任务，请先执行崩溃恢复。')
  }
  const next = snapshot.items.find(item => item.status === 'queued')
  if (!next) return snapshot
  const now = Date.now()
  const step = plan.steps[next.stepIndex]
  if (!step) {
    const items = snapshot.items.map(item => item.id === next.id
      ? { ...item, status: 'completed' as const, updatedAt: now }
      : item)
    return { ...snapshot, items }
  }
  if (step.requiresHeroGate === true && !next.heroApproved) {
    const items = snapshot.items.map(item => item.id === next.id
      ? { ...item, status: 'awaiting_hero_gate' as const, updatedAt: now }
      : item)
    return { ...snapshot, items, planStatus: 'awaiting_hero_gate', stopReason: '等待 3D 静图定妆确认：' + step.label }
  }
  if (!stepBudgetFits(plan, snapshot.budgetUsed, step)) {
    return { ...snapshot, planStatus: 'budget_exhausted', stopReason: '预算已耗尽' }
  }
  if (simulateFail) {
    const attempts = next.attempts + 1
    const exhausted = attempts >= plan.budget.maxRetries
    const items = snapshot.items.map(item => item.id === next.id
      ? {
        ...item,
        status: exhausted ? 'failed_exhausted' as const : 'failed_retryable' as const,
        attempts,
        lastError: '模拟执行失败（第 ' + String(attempts) + ' 次）',
        updatedAt: now,
      }
      : item)
    return { ...snapshot, items }
  }
  const stepIndex = next.stepIndex + 1
  const finished = stepIndex >= plan.steps.length
  const items = snapshot.items.map(item => item.id === next.id
    ? { ...item, status: finished ? 'completed' as const : 'queued' as const, stepIndex, lastError: null, updatedAt: now }
    : item)
  const effect: CycleSideEffectEntry = {
    id: 'se-' + String(snapshot.sideEffectLog.length + 1),
    at: now,
    eventKey: next.eventKey,
    stepId: step.id,
    action: finished ? 'complete-item' : 'execute-step',
    note: finished ? '已完成全部步骤：' + step.label : '已执行步骤：' + step.label,
  }
  return {
    ...snapshot,
    items,
    budgetUsed: {
      stepsUsed: snapshot.budgetUsed.stepsUsed + 1,
      durationSecUsed: snapshot.budgetUsed.durationSecUsed + step.durationSec,
      gpuSecondsUsed: snapshot.budgetUsed.gpuSecondsUsed + step.gpuSec,
    },
    sideEffectLog: [...snapshot.sideEffectLog, effect],
  }
}

function applyApproveHero(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能批准继续执行。')
  const target = snapshot.items.find(item => item.status === 'awaiting_hero_gate')
  if (!target) throw Error('当前没有等待 3D 静图定妆确认的任务。')
  const now = Date.now()
  const items = snapshot.items.map(item => item.id === target.id
    ? { ...item, status: 'queued' as const, heroApproved: true, updatedAt: now }
    : item)
  return { ...snapshot, items, planStatus: 'active', stopReason: null }
}

function applyPause(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，计划已停机，不能暂停。')
  if (snapshot.planStatus === 'paused') return snapshot
  if (snapshot.planStatus !== 'active') throw Error('只有运行中的委托计划可以暂停。')
  return { ...snapshot, planStatus: 'paused', stopReason: '已暂停' }
}

function applyResume(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，请调整预算并重新保存计划后再继续。')
  if (snapshot.planStatus === 'active') return snapshot
  if (snapshot.planStatus !== 'paused') throw Error('只有已暂停的委托计划可以继续。')
  return { ...snapshot, planStatus: 'active', stopReason: null }
}

function applyRetry(snapshot: CycleQueueSnapshot, itemId: string | undefined): CycleQueueSnapshot {
  const plan = requirePlan(snapshot)
  const terminal = terminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能重试。')
  const target = itemId !== undefined
    ? snapshot.items.find(item => item.id === itemId)
    : snapshot.items.find(item => item.status === 'failed_retryable' || item.status === 'interrupted_recoverable')
  if (!target) {
    if (itemId !== undefined) throw Error('未找到委托队列任务。')
    if (snapshot.items.some(item => item.status === 'failed_exhausted')) {
      throw Error('已达到重试上限，任务不能继续重试。')
    }
    throw Error('没有可重试的失败或中断任务。')
  }
  if (target.status !== 'failed_retryable' && target.status !== 'interrupted_recoverable') {
    if (target.attempts >= plan.budget.maxRetries) throw Error('已达到重试上限，任务不能继续重试。')
    throw Error('只有失败可重试或中断可恢复任务才能重试。')
  }
  if (target.attempts >= plan.budget.maxRetries) throw Error('已达到重试上限，任务不能继续重试。')
  if (target.stepIndex >= plan.steps.length) throw Error('任务步骤已全部完成，无需重试。')
  if (!stepBudgetFits(plan, snapshot.budgetUsed, plan.steps[target.stepIndex])) {
    throw Error('持续委托预算已耗尽，不能重试。')
  }
  const now = Date.now()
  const items = snapshot.items.map(item => item.id === target.id
    ? { ...item, status: 'queued' as const, lastError: null, updatedAt: now }
    : item)
  return { ...snapshot, items }
}

function applyTakeover(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  requirePlan(snapshot)
  if (snapshot.planStatus === 'cancelled' || snapshot.planStatus === 'consent_revoked') {
    const terminal = terminalError(snapshot)
    if (terminal) throw terminal
  }
  if (snapshot.planStatus === 'taken_over') return snapshot
  return { ...snapshot, planStatus: 'taken_over', stopReason: '已由人工接管，自动执行已停止' }
}

function applyRecover(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  if (!snapshot.plan) return snapshot
  if (snapshot.tombstone) return snapshot
  const now = Date.now()
  let converted = 0
  const items = snapshot.items.map((item) => {
    if (item.status !== 'running') return item
    converted += 1
    return {
      ...item,
      status: 'interrupted_recoverable' as const,
      lastError: '上次运行中断，需人工确认后重试',
      updatedAt: now,
    }
  })
  if (converted === 0) return snapshot
  return { ...snapshot, items, recoveredCount: snapshot.recoveredCount + converted }
}

function applyOperation(snapshot: CycleQueueSnapshot, parsed: ParsedRequest): { snapshot: CycleQueueSnapshot; result: CycleQueueResult } {
  switch (parsed.op) {
    case 'status':
      return { snapshot, result: { ok: true, snapshot } }
    case 'configure': {
      const next = applyPlan(snapshot, parsed.plan)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'enqueue': {
      const { snapshot: next, deduplicated } = applyEnqueue(snapshot, parsed.eventKey)
      const result: CycleQueueResult = deduplicated
        ? { ok: true, deduplicated: true, skipped: true, snapshot: next }
        : { ok: true, snapshot: next }
      return { snapshot: next, result }
    }
    case 'tick': {
      const next = applyTick(snapshot, parsed.simulateFail === true)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'approve-hero': {
      const next = applyApproveHero(snapshot)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'pause': {
      const next = applyPause(snapshot)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'resume': {
      const next = applyResume(snapshot)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'retry': {
      const next = applyRetry(snapshot, parsed.itemId)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'takeover': {
      const next = applyTakeover(snapshot)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'cancel': {
      const next = snapshot.tombstone ? snapshot : withTombstone(snapshot, 'cancelled', '已取消委托')
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'revoke-consent': {
      const next = snapshot.tombstone ? snapshot : withTombstone(snapshot, 'consent_revoked', '已撤销授权')
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
    case 'recover': {
      const next = applyRecover(snapshot)
      return { snapshot: next, result: { ok: true, snapshot: next } }
    }
  }
}

/**
 * Applies one validated delegation queue operation against the project-scoped state file.
 * Files are named from the SHA-256 of `project|scope` under the host-owned `stateDir`,
 * written through a temporary file and `rename`, and never accept renderer-supplied paths.
 * @param stateDir - Host-owned directory such as `userData/cycle-queues`.
 * @param project - Project identity hashed into the filename.
 * @param scope - Renderer scope string hashed into the filename.
 * @param request - Untrusted operation payload validated by strict Zod schemas.
 * @returns Structured result with the complete persisted snapshot.
 */
export async function runCycleQueueOp(
  stateDir: string,
  project: string,
  scope: string,
  request: unknown,
): Promise<CycleQueueResult> {
  if (typeof stateDir !== 'string' || !isAbsolute(stateDir)) throw Error('委托队列目录无效。')
  if (typeof project !== 'string' || !project || project.length > MAX_SCOPE_TEXT) throw Error('委托项目标识无效。')
  if (typeof scope !== 'string' || !scope.trim() || scope.length > MAX_SCOPE_TEXT) throw Error('委托范围无效。')
  const parsed = requestSchema.safeParse(request)
  if (!parsed.success) {
    const configure = typeof request === 'object' && request !== null && 'op' in request && request.op === 'configure'
    throw Error(configure
      ? '委托计划无效：请检查 planId、有序步骤、预算（步骤、时长、GPU、重试均须大于 0）与字段格式。'
      : '委托队列操作无效：请检查 op、事件标识与字段格式。')
  }
  const file = join(stateDir, queueFileName(project, scope))
  return await withQueueLock(file, async () => {
    const loaded = await loadSnapshot(file)
    const applied = applyOperation(loaded, parsed.data)
    if (parsed.data.op !== 'status' && applied.snapshot !== loaded) {
      await saveSnapshot(file, applied.snapshot)
    }
    return applied.result
  })
}
