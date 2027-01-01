/** Pure delegated-cycle planning, per-account memory isolation, authorized feedback review and in-memory queue fallback. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'

/** Budget ceilings for one delegation plan. */
export type DelegationBudget = {
  maxSteps: number
  maxDurationSec: number
  maxGpuSeconds: number
  maxRetries: number
}

/** One ordered delegation step with an optional 3D hero still gate. */
export type DelegationStep = {
  id: string
  label: string
  durationSec: number
  gpuSec: number
  requiresHeroGate?: boolean
}

/** Validated, pauseable delegation plan. */
export type DelegationPlan = {
  planId: string
  name: string
  goal: string
  cadence: string
  sourceScope: string
  accounts: string[]
  steps: DelegationStep[]
  budget: DelegationBudget
  stopConditions: string[]
}

/** Input accepted by `createDelegationPlan`; `planId` defaults to a fresh identifier. */
export type DelegationPlanInput = {
  planId?: string
  name: string
  goal: string
  cadence: string
  sourceScope: string
  accounts: string[]
  steps: DelegationStep[]
  budget: DelegationBudget
  stopConditions: string[]
}

/** Patch accepted by `updateDelegationPlan`; `planId` cannot change. */
export type DelegationPlanPatch = {
  name?: string
  goal?: string
  cadence?: string
  sourceScope?: string
  accounts?: string[]
  steps?: DelegationStep[]
  budget?: DelegationBudget
  stopConditions?: string[]
}

/** Memory categories isolated per platform and account. */
export type AccountMemoryCategory = 'stance' | 'language' | 'visual' | 'content'

/** Supported memory categories in display order. */
export const ACCOUNT_MEMORY_CATEGORIES: readonly AccountMemoryCategory[] = Object.freeze([
  'stance', 'language', 'visual', 'content',
])

/** One account-scoped memory rule. */
export type AccountMemoryRule = {
  id: string
  platform: string
  accountId: string
  category: AccountMemoryCategory
  text: string
  enabled: boolean
  sourceWorkId?: string
  sourceVersion?: number
  updatedAt: number
}

/** Input accepted by `addMemoryRule`. */
export type AccountMemoryInput = {
  platform: string
  accountId: string
  category: AccountMemoryCategory
  text: string
  sourceWorkId?: string
  sourceVersion?: number
}

/** Correction input accepted by `correctMemoryRule`. */
export type AccountMemoryCorrection = {
  text: string
  sourceWorkId?: string
  sourceVersion?: number
}

/** One registered work-version reference bound to a platform post. */
export type EditionRef = {
  platform: string
  accountId: string
  workId: string
  version: number
  postId: string
}

/** One authorized feedback row bound to a registered work version. */
export type FeedbackRecord = {
  platform: string
  accountId: string
  workId: string
  version: number
  postId: string
  views?: number
  attempts: number
  successes: number
}

/** One revocable feedback import batch. */
export type FeedbackBatch = {
  id: string
  source: string
  date: string
  isolatedSampleOnly: boolean
  importedAt: number
  records: FeedbackRecord[]
}

/** Complete local feedback ledger. */
export type FeedbackState = {
  editionRefs: EditionRef[]
  batches: FeedbackBatch[]
}

/** Result of `importAuthorizedFeedback`. */
export type FeedbackImportResult = {
  state: FeedbackState
  batch: FeedbackBatch | null
  deduplicated: boolean
}

/** Honest comprehension verdict for one observation. */
export type FeedbackComprehension = {
  status: 'measured' | 'unknown'
  reason: string
}

/** One observation cited to an exact batch and post. */
export type FeedbackObservation = {
  id: string
  citation: string
  platform: string
  accountId: string
  workId: string
  version: number
  postId: string
  date: string
  source: string
  views?: number
  attempts: number
  successes: number
  rate?: number
  comprehension: FeedbackComprehension
}

/** One hypothesis linked to the observations that support it. */
export type FeedbackInference = {
  id: string
  basedOnObservationIds: string[]
  hypothesis: string
  alternativeExplanation: string
  nextTopicSuggestion: string
  disclaimer: string
}

/** Optional observation filter for `buildFeedbackReview`. */
export type FeedbackReviewFilter = {
  platform?: string
  accountId?: string
  workId?: string
  version?: number
  postId?: string
}

/** Separated observations and inferences plus the isolated-sample notice. */
export type FeedbackReview = {
  observations: FeedbackObservation[]
  inferences: FeedbackInference[]
  isolatedSampleOnly: boolean
  isolatedSampleNotice: string
}

/** Constant notice shown whenever isolated samples are reviewed. */
export const ISOLATED_SAMPLE_NOTICE = '隔离样本仅证明流程，不能替代真实反馈。'

/** Exact reason reported when only view counts are available. */
export const UNKNOWN_COMPREHENSION_REASON = '仅凭播放量无法判断受众理解程度，结论为未知。'

/** Explicit disclaimer attached to every inference. */
export const INFERENCE_DISCLAIMER = '推断待验证，不代表因果结论'

/** Queue plan lifecycle status mirrored from the desktop engine. */
export type CycleQueuePlanStatus = 'idle' | 'active' | 'paused' | 'awaiting_hero_gate' | 'budget_exhausted' | 'taken_over' | 'cancelled' | 'consent_revoked'

/** Queue item lifecycle status mirrored from the desktop engine. */
export type CycleQueueItemStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed_retryable'
  | 'failed_exhausted'
  | 'awaiting_hero_gate'
  | 'cancelled'
  | 'interrupted_recoverable'

/** One queue task. */
export type CycleQueueItem = {
  id: string
  eventKey: string
  dedupKey: string
  status: CycleQueueItemStatus
  stepIndex: number
  attempts: number
  lastError: string | null
  heroApproved: boolean
  enqueuedAt: number
  updatedAt: number
}

/** One auditable automated side effect. */
export type CycleSideEffectEntry = {
  id: string
  at: number
  eventKey: string
  stepId: string
  action: string
  note: string
}

/** Accumulated budget usage. */
export type CycleBudgetUsage = {
  stepsUsed: number
  durationSecUsed: number
  gpuSecondsUsed: number
}

/** Permanent cancellation or consent-revocation tombstone. */
export type CycleQueueTombstone = {
  planId: string
  kind: 'cancelled' | 'consent_revoked'
  at: number
  reason: string
}

/** Complete queue snapshot mirrored from the desktop engine. */
export type CycleQueueSnapshot = {
  plan: DelegationPlan | null
  planStatus: CycleQueuePlanStatus
  stopReason: string | null
  items: CycleQueueItem[]
  dedupKeys: string[]
  budgetUsed: CycleBudgetUsage
  sideEffectLog: CycleSideEffectEntry[]
  recoveredCount: number
  tombstone: CycleQueueTombstone | null
}

/** Result shape returned by both the desktop bridge and the memory fallback. */
export type CycleQueueResult = {
  ok: true
  deduplicated?: boolean
  skipped?: boolean
  snapshot: CycleQueueSnapshot
}

/** Operation payloads accepted by the queue engine. */
export type CycleQueuePayload =
  | { op: 'status' }
  | { op: 'configure'; plan: DelegationPlan }
  | { op: 'enqueue'; eventKey: string }
  | { op: 'tick'; simulateFail?: boolean }
  | { op: 'approve-hero' }
  | { op: 'pause' }
  | { op: 'resume' }
  | { op: 'retry'; itemId?: string }
  | { op: 'takeover' }
  | { op: 'cancel' }
  | { op: 'revoke-consent' }
  | { op: 'recover' }

const PLAN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const STEP_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,96}$/
const SOURCE_PATTERN = /^[\p{L}\p{N} ·_\-（）()]{1,60}$/u
const PRIVATE_TEXT_MESSAGE = '请勿在记忆中填写密钥、令牌、Cookie、邮箱或手机号等私密信息。'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function boundedText(value: unknown, min: number, max: number, message: string): string {
  if (typeof value !== 'string') throw Error(message)
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) throw Error(message)
  return trimmed
}

function rejectUnknownKeys(record: Record<string, unknown>, allowed: readonly string[], message: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw Error(message + '：' + key)
  }
}

/**
 * Validates budget ceilings; zero, negative and non-finite values are rejected.
 * @param budget - Candidate budget object.
 * @returns Normalized positive budget ceilings.
 */
export function validateBudget(budget: unknown): DelegationBudget {
  if (!isRecord(budget)) throw Error('预算无效：请填写步骤、时长、GPU 与重试上限。')
  rejectUnknownKeys(budget, ['maxSteps', 'maxDurationSec', 'maxGpuSeconds', 'maxRetries'], '预算包含未知字段')
  const { maxSteps, maxDurationSec, maxGpuSeconds, maxRetries } = budget
  if (typeof maxSteps !== 'number' || !Number.isInteger(maxSteps) || maxSteps < 1) {
    throw Error('预算无效：最大步骤数必须为正整数。')
  }
  if (typeof maxDurationSec !== 'number' || !Number.isFinite(maxDurationSec) || maxDurationSec <= 0) {
    throw Error('预算无效：最大时长必须大于 0 秒。')
  }
  if (typeof maxGpuSeconds !== 'number' || !Number.isFinite(maxGpuSeconds) || maxGpuSeconds <= 0) {
    throw Error('预算无效：最大 GPU 秒数必须大于 0。')
  }
  if (typeof maxRetries !== 'number' || !Number.isInteger(maxRetries) || maxRetries < 1) {
    throw Error('预算无效：最大重试次数必须为正整数。')
  }
  return { maxSteps, maxDurationSec, maxGpuSeconds, maxRetries }
}

function validateSteps(value: unknown): DelegationStep[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20) {
    throw Error('委托步骤无效：需要 1 至 20 个有序步骤。')
  }
  const list: unknown[] = value
  const seen = new Set<string>()
  const steps: DelegationStep[] = []
  for (const raw of list) {
    if (!isRecord(raw)) throw Error('委托步骤无效。')
    rejectUnknownKeys(raw, ['id', 'label', 'durationSec', 'gpuSec', 'requiresHeroGate'], '委托步骤包含未知字段')
    if (typeof raw.id !== 'string' || !STEP_ID_PATTERN.test(raw.id)) throw Error('委托步骤标识无效。')
    if (seen.has(raw.id)) throw Error('委托步骤标识不能重复：' + raw.id + '。')
    seen.add(raw.id)
    const label = boundedText(raw.label, 1, 120, '委托步骤缺少名称。')
    if (typeof raw.durationSec !== 'number' || !Number.isFinite(raw.durationSec) || raw.durationSec <= 0 || raw.durationSec > 86_400) {
      throw Error('委托步骤时长必须大于 0 秒。')
    }
    if (typeof raw.gpuSec !== 'number' || !Number.isFinite(raw.gpuSec) || raw.gpuSec < 0 || raw.gpuSec > 86_400) {
      throw Error('委托步骤 GPU 秒数必须为非负数。')
    }
    if (raw.requiresHeroGate !== undefined && typeof raw.requiresHeroGate !== 'boolean') {
      throw Error('委托步骤 3D 静图停点必须为布尔值。')
    }
    steps.push({
      id: raw.id,
      label,
      durationSec: raw.durationSec,
      gpuSec: raw.gpuSec,
      ...(raw.requiresHeroGate !== undefined ? { requiresHeroGate: raw.requiresHeroGate } : {}),
    })
  }
  return steps
}

function validateAccounts(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 16) {
    throw Error('委托账号清单需要 1 至 16 个账号。')
  }
  const list: unknown[] = value
  const accounts: string[] = []
  for (const item of list) {
    const account = boundedText(item, 1, 64, '委托账号清单包含无效账号。')
    if (!accounts.includes(account)) accounts.push(account)
  }
  return accounts
}

function validateStopConditions(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) throw Error('停止条件最多 20 条。')
  const list: unknown[] = value
  return list.map(item => boundedText(item, 1, 200, '停止条件不能为空。'))
}

/**
 * Validates and normalizes a complete delegation plan, including its planId.
 * @param value - Untrusted plan record.
 * @returns Fresh validated delegation plan.
 */
export function normalizeDelegationPlan(value: unknown): DelegationPlan {
  if (!isRecord(value)) throw Error('委托计划无效。')
  rejectUnknownKeys(value, ['planId', 'name', 'goal', 'cadence', 'sourceScope', 'accounts', 'steps', 'budget', 'stopConditions'], '委托计划包含未知字段')
  if (typeof value.planId !== 'string' || !PLAN_ID_PATTERN.test(value.planId)) {
    throw Error('委托计划标识无效：仅支持字母、数字、短横线和下划线（1–64 位）。')
  }
  return {
    planId: value.planId,
    name: boundedText(value.name, 1, 120, '请填写委托计划名称。'),
    goal: boundedText(value.goal, 1, 500, '请填写委托目标。'),
    cadence: boundedText(value.cadence, 1, 80, '请填写委托频率。'),
    sourceScope: boundedText(value.sourceScope, 1, 200, '请填写素材范围。'),
    accounts: validateAccounts(value.accounts),
    steps: validateSteps(value.steps),
    budget: validateBudget(value.budget),
    stopConditions: validateStopConditions(value.stopConditions),
  }
}

/**
 * Creates a validated delegation plan, minting a fresh planId when omitted.
 * @param input - Plan fields and optional planId.
 * @returns Fresh validated delegation plan.
 */
export function createDelegationPlan(input: DelegationPlanInput): DelegationPlan {
  if (!isRecord(input)) throw Error('委托计划无效。')
  const provided = input.planId
  const planId = typeof provided === 'string' && provided.trim() !== ''
    ? provided.trim()
    : 'plan-' + randomUUID().slice(0, 8)
  return normalizeDelegationPlan({ ...input, planId })
}

/**
 * Applies a partial patch to an existing plan and re-validates the whole result.
 * @param plan - Current delegation plan.
 * @param patch - Fields to replace; `planId` cannot change.
 * @returns Fresh validated delegation plan.
 */
export function updateDelegationPlan(plan: DelegationPlan, patch: DelegationPlanPatch): DelegationPlan {
  const base = normalizeDelegationPlan(plan)
  if (!isRecord(patch)) throw Error('委托计划更新无效。')
  if ('planId' in patch && patch.planId !== base.planId) throw Error('不能修改 planId，请新建委托计划。')
  return normalizeDelegationPlan({
    planId: base.planId,
    name: patch.name !== undefined ? patch.name : base.name,
    goal: patch.goal !== undefined ? patch.goal : base.goal,
    cadence: patch.cadence !== undefined ? patch.cadence : base.cadence,
    sourceScope: patch.sourceScope !== undefined ? patch.sourceScope : base.sourceScope,
    accounts: patch.accounts !== undefined ? patch.accounts : base.accounts,
    steps: patch.steps !== undefined ? patch.steps : base.steps,
    budget: patch.budget !== undefined ? patch.budget : base.budget,
    stopConditions: patch.stopConditions !== undefined ? patch.stopConditions : base.stopConditions,
  })
}

/**
 * Parses the steps JSON textarea into validated ordered steps.
 * @param jsonText - Raw JSON text describing an array of steps.
 * @returns Validated steps with unique identifiers.
 */
export function parseDelegationStepsJson(jsonText: string): DelegationStep[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw Error('委托步骤 JSON 无效，请检查格式。')
  }
  return validateSteps(parsed)
}

const PRIVATE_PATTERNS: readonly RegExp[] = [
  /sk-[-a-z0-9_]{6,}/i,
  /Bearer\s+/i,
  /\bcookie\b/i,
  /password|passwd|密码|密钥/i,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/,
  /(?<!\d)\d{11}(?!\d)/,
]

/**
 * Detects secrets, tokens, cookies, passwords, email addresses and 11-digit phone numbers.
 * @param text - Candidate memory rule text.
 * @returns Whether the text contains private information that must not be stored.
 */
export function containsPrivateInfo(text: string): boolean {
  return PRIVATE_PATTERNS.some(pattern => pattern.test(text))
}

function memoryCategory(value: unknown): AccountMemoryCategory {
  if (value === 'stance' || value === 'language' || value === 'visual' || value === 'content') return value
  throw Error('记忆类别无效：仅支持立场、语言、视觉与内容。')
}

function cloneRule(rule: AccountMemoryRule): AccountMemoryRule {
  return {
    ...rule,
    ...(rule.sourceWorkId !== undefined ? { sourceWorkId: rule.sourceWorkId } : {}),
    ...(rule.sourceVersion !== undefined ? { sourceVersion: rule.sourceVersion } : {}),
  }
}

function validSource(value: unknown): { sourceWorkId?: string; sourceVersion?: number } {
  const result: { sourceWorkId?: string; sourceVersion?: number } = {}
  if (value !== undefined) {
    result.sourceWorkId = boundedText(value, 1, 120, '来源作品标识无效。')
  }
  return result
}

function validSourceVersion(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw Error('来源版本号无效。')
  return value
}

/**
 * Adds one enabled memory rule scoped to a single platform and account.
 * @param rules - Existing memory rules.
 * @param input - Platform, account, category, text and optional provenance.
 * @returns Fresh rule list with the new rule appended.
 */
export function addMemoryRule(rules: readonly AccountMemoryRule[], input: AccountMemoryInput): AccountMemoryRule[] {
  if (!isRecord(input)) throw Error('记忆规则无效。')
  const platform = boundedText(input.platform, 1, 64, '请选择记忆平台。')
  const accountId = boundedText(input.accountId, 1, 64, '请填写记忆账号。')
  const category = memoryCategory(input.category)
  const text = boundedText(input.text, 1, 200, '请填写记忆文本（1–200 字）。')
  if (containsPrivateInfo(text)) throw Error(PRIVATE_TEXT_MESSAGE)
  const existing = rules.find(rule => rule.platform === platform && rule.accountId === accountId && rule.text === text)
  if (existing) throw Error('该账号已存在相同的记忆规则。')
  const source = validSource(input.sourceWorkId)
  const sourceVersion = validSourceVersion(input.sourceVersion)
  const rule: AccountMemoryRule = {
    id: 'mem-' + randomUUID().slice(0, 8),
    platform,
    accountId,
    category,
    text,
    enabled: true,
    ...source,
    ...(sourceVersion !== undefined ? { sourceVersion } : {}),
    updatedAt: Date.now(),
  }
  return [...rules.map(cloneRule), rule]
}

/**
 * Corrects the text of one memory rule without changing its account scope.
 * @param rules - Existing memory rules.
 * @param id - Target rule identifier.
 * @param correction - Replacement text and optional provenance.
 * @returns Fresh rule list with the corrected rule.
 */
export function correctMemoryRule(
  rules: readonly AccountMemoryRule[],
  id: string,
  correction: AccountMemoryCorrection,
): AccountMemoryRule[] {
  const target = rules.find(rule => rule.id === id)
  if (!target) throw Error('未找到记忆规则。')
  if (!isRecord(correction)) throw Error('记忆纠正无效。')
  const text = boundedText(correction.text, 1, 200, '请填写修正后的记忆文本（1–200 字）。')
  if (containsPrivateInfo(text)) throw Error(PRIVATE_TEXT_MESSAGE)
  const duplicate = rules.some(rule => rule.id !== id &&
    rule.platform === target.platform && rule.accountId === target.accountId && rule.text === text)
  if (duplicate) {
    throw Error('该账号已存在相同的记忆规则。')
  }
  const source = validSource(correction.sourceWorkId)
  const sourceVersion = validSourceVersion(correction.sourceVersion)
  const updatedAt = Date.now()
  return rules.map((rule) => {
    if (rule.id !== id) return cloneRule(rule)
    return {
      ...cloneRule(rule),
      text,
      ...source,
      ...(sourceVersion !== undefined ? { sourceVersion } : {}),
      updatedAt,
    }
  })
}

/**
 * Toggles or explicitly sets one rule's enabled flag.
 * @param rules - Existing memory rules.
 * @param id - Target rule identifier.
 * @param enabled - Optional explicit flag; omitted flips the current value.
 * @returns Fresh rule list with the toggled rule.
 */
export function toggleMemoryRule(rules: readonly AccountMemoryRule[], id: string, enabled?: boolean): AccountMemoryRule[] {
  const target = rules.find(rule => rule.id === id)
  if (!target) throw Error('未找到记忆规则。')
  const nextEnabled = enabled === undefined ? !target.enabled : enabled
  const updatedAt = Date.now()
  return rules.map(rule => rule.id === id ? { ...cloneRule(rule), enabled: nextEnabled, updatedAt } : cloneRule(rule))
}

/**
 * Deletes one memory rule; deleting an unknown identifier leaves the list unchanged.
 * @param rules - Existing memory rules.
 * @param id - Target rule identifier.
 * @returns Fresh rule list without the deleted rule.
 */
export function deleteMemoryRule(rules: readonly AccountMemoryRule[], id: string): AccountMemoryRule[] {
  return rules.filter(rule => rule.id !== id).map(cloneRule)
}

/**
 * Resolves only enabled rules for the exact platform and account pair.
 * @param rules - All stored memory rules.
 * @param platform - Exact target platform.
 * @param accountId - Exact target account identifier.
 * @returns Enabled rules belonging to that single account, never other accounts or disabled rules.
 */
export function resolveAccountMemory(
  rules: readonly AccountMemoryRule[],
  platform: string,
  accountId: string,
): AccountMemoryRule[] {
  return rules
    .filter(rule => rule.platform === platform && rule.accountId === accountId && rule.enabled)
    .map(cloneRule)
}

/**
 * @returns An empty feedback ledger.
 */
export function emptyFeedbackState(): FeedbackState {
  return { editionRefs: [], batches: [] }
}

/**
 * Registers one platform post bound to a work version; conflicts never overwrite.
 * @param state - Current feedback ledger.
 * @param ref - Platform, account, work, version and post identifiers.
 * @returns Fresh ledger with the reference appended, or the same ledger for an exact replay.
 */
export function registerEditionRef(state: FeedbackState, ref: EditionRef): FeedbackState {
  if (!isRecord(ref)) throw Error('作品版本引用无效。')
  const platform = boundedText(ref.platform, 1, 64, '请选择引用平台。')
  const accountId = boundedText(ref.accountId, 1, 64, '请填写引用账号。')
  const workId = boundedText(ref.workId, 1, 64, '请填写引用作品标识。')
  if (typeof ref.version !== 'number' || !Number.isSafeInteger(ref.version) || ref.version < 1) throw Error('引用版本号必须为正整数。')
  const postId = typeof ref.postId === 'string' ? ref.postId.trim() : ''
  if (!POST_ID_PATTERN.test(postId)) throw Error('只填平台帖子 ID，请勿粘贴网址。')
  const samePost = state.editionRefs.find(item => item.platform === platform && item.postId === postId)
  if (samePost) {
    if (samePost.accountId === accountId && samePost.workId === workId && samePost.version === ref.version) return state
    throw Error('该平台帖子已登记到其他作品版本，未覆盖。')
  }
  const sameVersion = state.editionRefs.find(item =>
    item.platform === platform && item.accountId === accountId && item.workId === workId && item.version === ref.version)
  if (sameVersion) throw Error('该作品版本已登记其他帖子，未覆盖。')
  return {
    editionRefs: [...state.editionRefs.map(item => ({ ...item })), { platform, accountId, workId, version: ref.version, postId }],
    batches: state.batches.map(batch => ({ ...batch, records: batch.records.map(record => ({ ...record })) })),
  }
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000
}

function findExistingRecord(batches: readonly FeedbackBatch[], platform: string, postId: string) {
  for (const batch of batches) {
    const record = batch.records.find(item => item.platform === platform && item.postId === postId)
    if (record) return { batch, record }
  }
  return undefined
}

/**
 * Imports authorized feedback JSON bound to registered work-version references.
 * Requires `consent === true`, a UTF-8 payload up to 64 KB with 1–100 rows, exact
 * `(platform, accountId, workId, version, postId)` matches, no duplicate post conflicts
 * and no conflicting snapshots against earlier batches.
 * @param state - Current feedback ledger.
 * @param rawJson - Raw JSON text supplied by the author.
 * @param consent - Explicit authorization checkbox state.
 * @returns Fresh ledger plus the created batch, or a deduplicated replay result.
 */
export function importAuthorizedFeedback(state: FeedbackState, rawJson: string, consent: boolean): FeedbackImportResult {
  if (!consent) throw Error('请先确认你有权使用这份反馈。')
  if (typeof rawJson !== 'string') throw Error('反馈内容必须是 JSON 文本。')
  if (new TextEncoder().encode(rawJson).length > 64 * 1024) throw Error('反馈 JSON 超过 64 KB 上限。')
  let parsed: unknown
  try {
    parsed = JSON.parse(rawJson)
  } catch {
    throw Error('反馈 JSON 不是有效 JSON。')
  }
  if (!isRecord(parsed)) throw Error('请检查来源、日期与记录格式，每次导入 1 至 100 条。')
  rejectUnknownKeys(parsed, ['source', 'date', 'records', 'isolatedSample'], '反馈 JSON 包含未知字段')
  if (typeof parsed.source !== 'string' || !SOURCE_PATTERN.test(parsed.source.trim()) ||
    !validDate(parsed.date) || !Array.isArray(parsed.records) || parsed.records.length < 1 || parsed.records.length > 100) {
    throw Error('请检查来源、日期与记录格式，每次导入 1 至 100 条。')
  }
  if (parsed.isolatedSample !== undefined && typeof parsed.isolatedSample !== 'boolean') {
    throw Error('隔离样本标记必须为布尔值。')
  }
  const source = parsed.source.trim()
  const date = parsed.date
  const isolatedSampleOnly = parsed.isolatedSample !== false
  const rows: unknown[] = parsed.records
  const seen = new Set<string>()
  const records: FeedbackRecord[] = []
  for (const [index, raw] of rows.entries()) {
    const line = '第 ' + String(index + 1) + ' 条'
    if (!isRecord(raw)) throw Error(line + '格式无效。')
    rejectUnknownKeys(raw, ['platform', 'accountId', 'workId', 'version', 'postId', 'views', 'attempts', 'successes'], line + '包含无效字段')
    const platform = boundedText(raw.platform, 1, 64, line + '缺少有效平台。')
    const accountId = boundedText(raw.accountId, 1, 64, line + '缺少有效账号。')
    const workId = boundedText(raw.workId, 1, 64, line + '缺少有效作品标识。')
    if (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1) throw Error(line + '版本号无效。')
    const version = raw.version
    const postId = boundedText(raw.postId, 1, 96, line + '缺少有效帖子标识。')
    if (!POST_ID_PATTERN.test(postId)) throw Error(line + '帖子标识无效。')
    let views: number | undefined
    if (raw.views !== undefined) {
      if (!count(raw.views)) throw Error(line + '播放量无效。')
      views = raw.views
    }
    const rawAttempts = raw.attempts
    const rawSuccesses = raw.successes
    let attempts: number
    let successes: number
    if (rawAttempts === undefined && rawSuccesses === undefined) {
      if (views === undefined) throw Error(line + '缺少可核实的统计数字。')
      attempts = 0
      successes = 0
    } else {
      if (!count(rawAttempts) || !count(rawSuccesses)) throw Error(line + '理解尝试与成功数量无效。')
      if (rawSuccesses > rawAttempts) throw Error(line + '成功次数不能超过尝试次数。')
      attempts = rawAttempts
      successes = rawSuccesses
    }
    const matched = state.editionRefs.find(ref =>
      ref.platform === platform && ref.accountId === accountId && ref.workId === workId &&
      ref.version === version && ref.postId === postId)
    if (!matched) throw Error(line + '未匹配到已登记的作品版本引用，请先登记平台、账号、作品、版本与帖子。')
    const identity = platform + ' ' + postId
    if (seen.has(identity)) throw Error(line + '帖子重复。')
    seen.add(identity)
    const existing = findExistingRecord(state.batches, platform, postId)
    if (existing) {
      const same = existing.batch.source === source && existing.batch.date === date &&
        existing.record.accountId === accountId && existing.record.workId === workId &&
        existing.record.version === version && existing.record.attempts === attempts &&
        existing.record.successes === successes && existing.record.views === views
      if (!same) throw Error(line + '与已有反馈快照冲突，请先撤回原批次。')
      continue
    }
    records.push({
      platform,
      accountId,
      workId,
      version,
      postId,
      ...(views !== undefined ? { views } : {}),
      attempts,
      successes,
    })
  }
  if (records.length === 0) return { state, batch: null, deduplicated: true }
  const batch: FeedbackBatch = {
    id: randomUUID(),
    source,
    date,
    isolatedSampleOnly,
    importedAt: Date.now(),
    records,
  }
  return {
    state: {
      editionRefs: state.editionRefs.map(ref => ({ ...ref })),
      batches: [...state.batches.map(item => ({ ...item, records: item.records.map(record => ({ ...record })) })), batch],
    },
    batch,
    deduplicated: false,
  }
}

/**
 * Atomically revokes one batch and every derived metric or inference while keeping edition references.
 * @param state - Current feedback ledger.
 * @param batchId - Batch identifier to revoke.
 * @returns Fresh ledger without the revoked batch.
 */
export function revokeFeedbackBatch(state: FeedbackState, batchId: string): FeedbackState {
  return {
    editionRefs: state.editionRefs.map(ref => ({ ...ref })),
    batches: state.batches
      .filter(batch => batch.id !== batchId)
      .map(batch => ({ ...batch, records: batch.records.map(record => ({ ...record })) })),
  }
}

function formatRate(rate: number): string {
  return String(Math.round(rate * 10) / 10)
}

/**
 * Builds a review that separates cited observations from hypotheses and marks view-only comprehension unknown.
 * @param state - Current feedback ledger.
 * @param filter - Optional platform, account, work or post filter.
 * @returns Observations, inferences with disclaimers, and the isolated-sample notice.
 */
export function buildFeedbackReview(state: FeedbackState, filter?: FeedbackReviewFilter): FeedbackReview {
  const observations: FeedbackObservation[] = []
  for (const batch of state.batches) {
    for (const record of batch.records) {
      if (filter !== undefined) {
        if (filter.platform !== undefined && record.platform !== filter.platform) continue
        if (filter.accountId !== undefined && record.accountId !== filter.accountId) continue
        if (filter.workId !== undefined && record.workId !== filter.workId) continue
        if (filter.version !== undefined && record.version !== filter.version) continue
        if (filter.postId !== undefined && record.postId !== filter.postId) continue
      }
      const id = 'obs-' + String(observations.length + 1)
      const measured = record.attempts > 0
      observations.push({
        id,
        citation: batch.source + ' · ' + batch.date + ' · ' + record.platform + ' ' + record.postId + '（批次 ' + batch.id.slice(0, 8) + '）',
        platform: record.platform,
        accountId: record.accountId,
        workId: record.workId,
        version: record.version,
        postId: record.postId,
        date: batch.date,
        source: batch.source,
        ...(record.views !== undefined ? { views: record.views } : {}),
        attempts: record.attempts,
        successes: record.successes,
        ...(measured ? { rate: 100 * record.successes / record.attempts } : {}),
        comprehension: measured
          ? {
            status: 'measured' as const,
            reason: '有 ' + String(record.attempts) + ' 次理解尝试记录，可计算理解成功率。',
          }
          : { status: 'unknown' as const, reason: UNKNOWN_COMPREHENSION_REASON },
      })
    }
  }
  const groups = new Map<string, FeedbackObservation[]>()
  for (const observation of observations) {
    if (observation.attempts <= 0) continue
    const key = JSON.stringify([observation.platform, observation.accountId, observation.workId, observation.version])
    const existing = groups.get(key)
    if (existing) existing.push(observation)
    else groups.set(key, [observation])
  }
  const inferences: FeedbackInference[] = []
  let inferenceIndex = 0
  for (const group of groups.values()) {
    const first = group[0]
    if (!first) continue
    inferenceIndex += 1
    const attempts = group.reduce((sum, item) => sum + item.attempts, 0)
    const successes = group.reduce((sum, item) => sum + item.successes, 0)
    const rate = 100 * successes / attempts
    const high = rate >= 50
    inferences.push({
      id: 'inf-' + String(inferenceIndex),
      basedOnObservationIds: group.map(item => item.id),
      hypothesis: high
        ? first.platform + ' 账号 ' + first.accountId + ' 的 ' + first.workId + ' v' + String(first.version) + ' 理解成功率 ' + formatRate(rate) + '%，提示当前表达可能较易被理解。'
        : first.platform + ' 账号 ' + first.accountId + ' 的 ' + first.workId + ' v' + String(first.version) + ' 理解成功率仅 ' + formatRate(rate) + '%，提示当前表达可能存在理解门槛。',
      alternativeExplanation: '也可能是样本规模、受众构成、发布时段或题目难度差异导致，不能排除其他原因。',
      nextTopicSuggestion: high
        ? '下一轮围绕「' + first.workId + '」同类主题更换素材与开头再复测理解率。'
        : '下一轮把「' + first.workId + '」的主旨拆成单一知识点，先降低门槛再复测。',
      disclaimer: INFERENCE_DISCLAIMER,
    })
  }
  return {
    observations,
    inferences,
    isolatedSampleOnly: state.batches.some(batch => batch.isolatedSampleOnly),
    isolatedSampleNotice: ISOLATED_SAMPLE_NOTICE,
  }
}

/**
 * @returns Empty queue snapshot used before any plan is configured.
 */
export function emptyCycleQueueSnapshot(): CycleQueueSnapshot {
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

function copyPlan(plan: DelegationPlan | null): DelegationPlan | null {
  if (!plan) return null
  return {
    ...plan,
    accounts: [...plan.accounts],
    steps: plan.steps.map(step => ({ ...step })),
    budget: { ...plan.budget },
    stopConditions: [...plan.stopConditions],
  }
}

function copySnapshot(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  return {
    plan: copyPlan(snapshot.plan),
    planStatus: snapshot.planStatus,
    stopReason: snapshot.stopReason,
    items: snapshot.items.map(item => ({ ...item })),
    dedupKeys: [...snapshot.dedupKeys],
    budgetUsed: { ...snapshot.budgetUsed },
    sideEffectLog: snapshot.sideEffectLog.map(entry => ({ ...entry })),
    recoveredCount: snapshot.recoveredCount,
    tombstone: snapshot.tombstone ? { ...snapshot.tombstone } : null,
  }
}

function queueTerminalError(snapshot: CycleQueueSnapshot): Error | undefined {
  if (snapshot.tombstone?.kind === 'cancelled' || snapshot.planStatus === 'cancelled') {
    return Error('持续委托已取消并建立永久墓碑，后续入队、执行、重试与批准均零副作用。')
  }
  if (snapshot.tombstone?.kind === 'consent_revoked' || snapshot.planStatus === 'consent_revoked') {
    return Error('持续委托已撤销授权并建立永久墓碑，后续入队、执行、重试与批准均零副作用。')
  }
  if (snapshot.planStatus === 'taken_over') return Error('持续委托已由人工接管，自动队列执行已停止。')
  return undefined
}

function queueRequirePlan(snapshot: CycleQueueSnapshot): DelegationPlan {
  if (!snapshot.plan) throw Error('请先配置持续委托计划。')
  return snapshot.plan
}

function queueStepFits(plan: DelegationPlan, used: CycleBudgetUsage, step: DelegationStep | undefined): boolean {
  if (!step) return false
  return used.stepsUsed + 1 <= plan.budget.maxSteps &&
    used.durationSecUsed + step.durationSec <= plan.budget.maxDurationSec &&
    used.gpuSecondsUsed + step.gpuSec <= plan.budget.maxGpuSeconds
}

function queueTombstone(snapshot: CycleQueueSnapshot, kind: 'cancelled' | 'consent_revoked', reason: string): CycleQueueSnapshot {
  const plan = queueRequirePlan(snapshot)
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

function queueConfigure(snapshot: CycleQueueSnapshot, plan: DelegationPlan): CycleQueueSnapshot {
  if (snapshot.tombstone && snapshot.plan?.planId === plan.planId) {
    throw Error('该委托计划已进入永久墓碑，不能重新配置；可使用新的 planId 新建委托。')
  }
  if (snapshot.plan && snapshot.plan.planId === plan.planId) {
    const awaiting = snapshot.items.some(item => item.status === 'awaiting_hero_gate')
    return {
      ...snapshot,
      plan: copyPlan(plan) ?? plan,
      planStatus: awaiting ? 'awaiting_hero_gate' : 'active',
      stopReason: awaiting ? '等待 3D 静图定妆确认' : null,
    }
  }
  return { ...emptyCycleQueueSnapshot(), plan: copyPlan(plan) ?? plan, planStatus: 'active' }
}

function queueEnqueue(snapshot: CycleQueueSnapshot, eventKey: string): { snapshot: CycleQueueSnapshot; deduplicated: boolean } {
  const plan = queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能继续入队；请调整预算后重试。')
  const dedupKey = plan.planId + ':' + eventKey
  if (snapshot.dedupKeys.includes(dedupKey)) return { snapshot: copySnapshot(snapshot), deduplicated: true }
  const now = Date.now()
  const item: CycleQueueItem = {
    id: 'mem-' + randomUUID().slice(0, 8),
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

function queueTick(snapshot: CycleQueueSnapshot, simulateFail: boolean): CycleQueueSnapshot {
  const plan = queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus !== 'active') return copySnapshot(snapshot)
  if (snapshot.items.some(item => item.status === 'running')) throw Error('存在上次未完成的运行中任务，请先执行崩溃恢复。')
  const next = snapshot.items.find(item => item.status === 'queued')
  if (!next) return copySnapshot(snapshot)
  const now = Date.now()
  const step = plan.steps[next.stepIndex]
  if (!step) {
    return {
      ...snapshot,
      items: snapshot.items.map(item => item.id === next.id ? { ...item, status: 'completed' as const, updatedAt: now } : item),
    }
  }
  if (step.requiresHeroGate === true && !next.heroApproved) {
    return {
      ...snapshot,
      items: snapshot.items.map(item => item.id === next.id ? { ...item, status: 'awaiting_hero_gate' as const, updatedAt: now } : item),
      planStatus: 'awaiting_hero_gate',
      stopReason: '等待 3D 静图定妆确认：' + step.label,
    }
  }
  if (!queueStepFits(plan, snapshot.budgetUsed, step)) {
    return { ...snapshot, planStatus: 'budget_exhausted', stopReason: '预算已耗尽' }
  }
  if (simulateFail) {
    const attempts = next.attempts + 1
    const exhausted = attempts >= plan.budget.maxRetries
    return {
      ...snapshot,
      items: snapshot.items.map(item => item.id === next.id
        ? {
          ...item,
          status: exhausted ? 'failed_exhausted' as const : 'failed_retryable' as const,
          attempts,
          lastError: '模拟执行失败（第 ' + String(attempts) + ' 次）',
          updatedAt: now,
        }
        : item),
    }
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

function queueApproveHero(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能批准继续执行。')
  const target = snapshot.items.find(item => item.status === 'awaiting_hero_gate')
  if (!target) throw Error('当前没有等待 3D 静图定妆确认的任务。')
  const now = Date.now()
  return {
    ...snapshot,
    items: snapshot.items.map(item => item.id === target.id
      ? { ...item, status: 'queued' as const, heroApproved: true, updatedAt: now }
      : item),
    planStatus: 'active',
    stopReason: null,
  }
}

function queuePause(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，计划已停机，不能暂停。')
  if (snapshot.planStatus === 'paused') return copySnapshot(snapshot)
  if (snapshot.planStatus !== 'active') throw Error('只有运行中的委托计划可以暂停。')
  return { ...snapshot, planStatus: 'paused', stopReason: '已暂停' }
}

function queueResume(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，请调整预算并重新保存计划后再继续。')
  if (snapshot.planStatus === 'active') return copySnapshot(snapshot)
  if (snapshot.planStatus !== 'paused') throw Error('只有已暂停的委托计划可以继续。')
  return { ...snapshot, planStatus: 'active', stopReason: null }
}

function queueRetry(snapshot: CycleQueueSnapshot, itemId: string | undefined): CycleQueueSnapshot {
  const plan = queueRequirePlan(snapshot)
  const terminal = queueTerminalError(snapshot)
  if (terminal) throw terminal
  if (snapshot.planStatus === 'budget_exhausted') throw Error('持续委托预算已耗尽，不能重试。')
  const target = itemId !== undefined
    ? snapshot.items.find(item => item.id === itemId)
    : snapshot.items.find(item => item.status === 'failed_retryable' || item.status === 'interrupted_recoverable')
  if (!target) {
    if (itemId !== undefined) throw Error('未找到委托队列任务。')
    if (snapshot.items.some(item => item.status === 'failed_exhausted')) throw Error('已达到重试上限，任务不能继续重试。')
    throw Error('没有可重试的失败或中断任务。')
  }
  if (target.status !== 'failed_retryable' && target.status !== 'interrupted_recoverable') {
    if (target.attempts >= plan.budget.maxRetries) throw Error('已达到重试上限，任务不能继续重试。')
    throw Error('只有失败可重试或中断可恢复任务才能重试。')
  }
  if (target.attempts >= plan.budget.maxRetries) throw Error('已达到重试上限，任务不能继续重试。')
  if (target.stepIndex >= plan.steps.length) throw Error('任务步骤已全部完成，无需重试。')
  if (!queueStepFits(plan, snapshot.budgetUsed, plan.steps[target.stepIndex])) throw Error('持续委托预算已耗尽，不能重试。')
  const now = Date.now()
  return {
    ...snapshot,
    items: snapshot.items.map(item => item.id === target.id
      ? { ...item, status: 'queued' as const, lastError: null, updatedAt: now }
      : item),
  }
}

function queueTakeover(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  queueRequirePlan(snapshot)
  if (snapshot.planStatus === 'cancelled' || snapshot.planStatus === 'consent_revoked') {
    const terminal = queueTerminalError(snapshot)
    if (terminal) throw terminal
  }
  if (snapshot.planStatus === 'taken_over') return copySnapshot(snapshot)
  return { ...snapshot, planStatus: 'taken_over', stopReason: '已由人工接管，自动执行已停止' }
}

function queueRecover(snapshot: CycleQueueSnapshot): CycleQueueSnapshot {
  if (!snapshot.plan) return copySnapshot(snapshot)
  if (snapshot.tombstone) return copySnapshot(snapshot)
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
  if (converted === 0) return copySnapshot(snapshot)
  return { ...snapshot, items, recoveredCount: snapshot.recoveredCount + converted }
}

/**
 * Runs one queue operation against an in-memory snapshot when the desktop bridge is unavailable.
 * Mirrors the desktop engine's pause, hero gate, budget, retry, recovery and tombstone rules.
 * @param snapshot - Current in-memory queue snapshot.
 * @param request - Untrusted operation payload.
 * @returns Result with the next snapshot; throws on rejected operations.
 */
export function runMemoryCycleOp(snapshot: CycleQueueSnapshot, request: unknown): CycleQueueResult {
  if (!isRecord(request) || typeof request.op !== 'string') throw Error('委托队列操作无效。')
  switch (request.op) {
    case 'status':
      return { ok: true, snapshot: copySnapshot(snapshot) }
    case 'configure': {
      const plan = normalizeDelegationPlan(request.plan)
      const next = queueConfigure(snapshot, plan)
      return { ok: true, snapshot: next }
    }
    case 'enqueue': {
      if (typeof request.eventKey !== 'string') throw Error('请填写事件标识。')
      const eventKey = request.eventKey.trim()
      if (!eventKey || eventKey.length > 200) throw Error('事件标识无效。')
      const { snapshot: next, deduplicated } = queueEnqueue(snapshot, eventKey)
      return deduplicated
        ? { ok: true, deduplicated: true, skipped: true, snapshot: next }
        : { ok: true, snapshot: next }
    }
    case 'tick': {
      if (request.simulateFail !== undefined && typeof request.simulateFail !== 'boolean') throw Error('委托队列操作无效。')
      return { ok: true, snapshot: queueTick(snapshot, request.simulateFail === true) }
    }
    case 'approve-hero':
      return { ok: true, snapshot: queueApproveHero(snapshot) }
    case 'pause':
      return { ok: true, snapshot: queuePause(snapshot) }
    case 'resume':
      return { ok: true, snapshot: queueResume(snapshot) }
    case 'retry': {
      if (request.itemId !== undefined && typeof request.itemId !== 'string') throw Error('委托队列操作无效。')
      const itemId = request.itemId === undefined ? undefined : request.itemId
      return { ok: true, snapshot: queueRetry(snapshot, itemId) }
    }
    case 'takeover':
      return { ok: true, snapshot: queueTakeover(snapshot) }
    case 'cancel': {
      const next = snapshot.tombstone ? copySnapshot(snapshot) : queueTombstone(snapshot, 'cancelled', '已取消委托')
      return { ok: true, snapshot: next }
    }
    case 'revoke-consent': {
      const next = snapshot.tombstone ? copySnapshot(snapshot) : queueTombstone(snapshot, 'consent_revoked', '已撤销授权')
      return { ok: true, snapshot: next }
    }
    case 'recover':
      return { ok: true, snapshot: queueRecover(snapshot) }
    default:
      throw Error('委托队列操作无效。')
  }
}
