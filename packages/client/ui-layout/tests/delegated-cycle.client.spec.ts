import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_MEMORY_CATEGORIES, INFERENCE_DISCLAIMER, ISOLATED_SAMPLE_NOTICE, UNKNOWN_COMPREHENSION_REASON,
  addMemoryRule, buildFeedbackReview, containsPrivateInfo, correctMemoryRule, createDelegationPlan,
  deleteMemoryRule, emptyCycleQueueSnapshot, emptyFeedbackState, importAuthorizedFeedback, normalizeDelegationPlan,
  parseDelegationStepsJson, registerEditionRef, resolveAccountMemory, revokeFeedbackBatch, runMemoryCycleOp,
  toggleMemoryRule, updateDelegationPlan, validateBudget,
  type AccountMemoryRule, type CycleQueueSnapshot, type DelegationStep,
} from '../src/client/delegated-cycle.ts'

const steps: DelegationStep[] = [
  { id: 'hero', label: '3D 单帧定妆', durationSec: 20, gpuSec: 18, requiresHeroGate: true },
  { id: 'render', label: '多端成片渲染', durationSec: 45, gpuSec: 12 },
]
const budget = { maxSteps: 4, maxDurationSec: 300, maxGpuSeconds: 240, maxRetries: 2 }

function planInput(overrides: Partial<Parameters<typeof createDelegationPlan>[0]> = {}) {
  return {
    planId: 'plan-main',
    name: '湖畔持续委托',
    goal: '持续发布活动原话短视频',
    cadence: '每日 1 次',
    sourceScope: '活动原片与选段',
    accounts: ['小红书/default', '抖音/default'],
    steps,
    budget,
    stopConditions: ['人工取消', '撤销授权'],
    ...overrides,
  }
}

const refA = { platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1' }
const refB = { platform: '抖音', accountId: 'default', workId: 'work-lake', version: 2, postId: 'post-2' }
const viewsOnlyRow = {
  platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1',
  views: 1200, attempts: 0, successes: 0,
}
const measuredRow = {
  platform: '抖音', accountId: 'default', workId: 'work-lake', version: 2, postId: 'post-2',
  views: 800, attempts: 4, successes: 3,
}

function payload(records: unknown[], overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ source: '授权问卷', date: '2026-12-30', records, ...overrides })
}

function feedbackState() {
  let state = emptyFeedbackState()
  state = registerEditionRef(state, refA)
  state = registerEditionRef(state, refB)
  return state
}

describe('delegation plan and budget validation', () => {
  it('validates plans and budgets, rejects zero budgets, empty or duplicate steps and invalid planIds', () => {
    expect(validateBudget(budget)).toEqual(budget)
    for (const invalid of [
      { ...budget, maxSteps: 0 },
      { ...budget, maxSteps: -1 },
      { ...budget, maxDurationSec: 0 },
      { ...budget, maxGpuSeconds: -1 },
      { ...budget, maxRetries: 0 },
      { ...budget, maxSteps: 1.5 },
      { ...budget, maxDurationSec: Number.NaN },
      { maxSteps: 1, maxDurationSec: 1, maxGpuSeconds: 1 },
    ]) {
      expect(() => validateBudget(invalid)).toThrow(/预算/)
    }

    const created = createDelegationPlan(planInput())
    expect(created.planId).toBe('plan-main')
    expect(created.accounts).toEqual(['小红书/default', '抖音/default'])
    expect(created.steps).toEqual(steps)
    expect(created.budget).toEqual(budget)
    expect(created.stopConditions).toEqual(['人工取消', '撤销授权'])

    const withoutId = { ...planInput() }
    Reflect.deleteProperty(withoutId, 'planId')
    const auto = createDelegationPlan(withoutId)
    expect(auto.planId).toMatch(/^plan-[0-9a-f]{8}$/)

    expect(() => createDelegationPlan(planInput({ planId: 'bad id' }))).toThrow(/标识/)
    expect(() => createDelegationPlan(planInput({ steps: [] }))).toThrow(/步骤/)
    expect(() => createDelegationPlan(planInput({
      steps: [
        { id: 'same', label: '一', durationSec: 1, gpuSec: 1 },
        { id: 'same', label: '二', durationSec: 1, gpuSec: 1 },
      ],
    }))).toThrow(/不能重复/)
    expect(() => createDelegationPlan(planInput({
      steps: [{ id: 'zero', label: '零时长', durationSec: 0, gpuSec: 1 }],
    }))).toThrow(/时长/)
    expect(() => createDelegationPlan(planInput({ budget: { ...budget, maxSteps: 0 } }))).toThrow(/预算/)
    expect(() => createDelegationPlan(planInput({ accounts: [] }))).toThrow(/账号/)
    expect(() => createDelegationPlan(planInput({ name: '   ' }))).toThrow(/名称/)
    expect(() => normalizeDelegationPlan({ ...created, planId: 'bad id' })).toThrow(/标识/)

    expect(() => parseDelegationStepsJson('{bad')).toThrow(/JSON/)
    expect(parseDelegationStepsJson(JSON.stringify(steps))).toEqual(steps)

    const updated = updateDelegationPlan(created, {
      name: '湖畔持续委托 2',
      budget: { ...budget, maxSteps: 9 },
      stopConditions: ['人工接管'],
    })
    expect(updated.planId).toBe('plan-main')
    expect(updated.name).toBe('湖畔持续委托 2')
    expect(updated.budget.maxSteps).toBe(9)
    expect(updated.stopConditions).toEqual(['人工接管'])
    expect(updated.steps).toEqual(steps)
    expect(created.name).toBe('湖畔持续委托')
    expect(created.budget.maxSteps).toBe(4)
    expect(updated.steps).not.toBe(created.steps)
    expect(() => updateDelegationPlan(created, { budget: { ...budget, maxRetries: 0 } })).toThrow(/预算/)
    expect(() => updateDelegationPlan(created, { steps: [] })).toThrow(/步骤/)
  })
})

describe('per-account memory isolation and private text rejection', () => {
  it('rejects secrets, tokens, cookies, passwords, emails and phone numbers', () => {
    expect(containsPrivateInfo('语气克制，先讲现场细节')).toBe(false)
    for (const secret of [
      'sk-abcdef123456',
      'Bearer abc.def-ghi',
      'Cookie: session=abc',
      'password=hunter2',
      '我的邮箱 a@b.co',
      '联系电话 13800138000',
      '密码：演示禁止保存',
    ]) {
      expect(containsPrivateInfo(secret)).toBe(true)
    }
  })

  it('isolates rules strictly by platform and account and supports correct, toggle and delete', () => {
    expect([...ACCOUNT_MEMORY_CATEGORIES]).toEqual(['stance', 'language', 'visual', 'content'])
    let rules: AccountMemoryRule[] = []
    rules = addMemoryRule(rules, { platform: '小红书', accountId: 'default', category: 'stance', text: '保持克制语气' })
    rules = addMemoryRule(rules, { platform: '小红书', accountId: 'default', category: 'language', text: '短句优先' })
    rules = addMemoryRule(rules, { platform: '小红书', accountId: 'brand', category: 'stance', text: '品牌需稳重' })
    rules = addMemoryRule(rules, { platform: '抖音', accountId: 'default', category: 'visual', text: '竖屏大字幕' })
    expect(rules).toHaveLength(4)
    expect(resolveAccountMemory(rules, '小红书', 'default').map(rule => rule.text)).toEqual(['保持克制语气', '短句优先'])
    expect(resolveAccountMemory(rules, '小红书', 'brand').map(rule => rule.text)).toEqual(['品牌需稳重'])
    expect(resolveAccountMemory(rules, '抖音', 'default').map(rule => rule.text)).toEqual(['竖屏大字幕'])
    expect(resolveAccountMemory(rules, '抖音', 'brand')).toEqual([])
    expect(resolveAccountMemory(rules, '小红书', 'other')).toEqual([])

    expect(() => addMemoryRule(rules, {
      platform: '小红书', accountId: 'default', category: 'stance', text: '保持克制语气',
    })).toThrow(/相同/)
    expect(() => addMemoryRule(rules, {
      platform: '小红书', accountId: 'default', category: 'content', text: 'sk-abcdef123456',
    })).toThrow(/私密信息/)
    expect(() => addMemoryRule(rules, {
      platform: '小红书', accountId: 'default', category: 'content', text: '联系 a@b.co',
    })).toThrow(/私密信息/)
    expect(() => addMemoryRule(rules, {
      platform: '小红书', accountId: 'default', category: 'content', text: '手机 13800138000',
    })).toThrow(/私密信息/)
    expect(rules).toHaveLength(4)

    const stance = rules.find(rule => rule.platform === '小红书' && rule.accountId === 'default' && rule.category === 'stance')!
    expect(() => correctMemoryRule(rules, stance.id, { text: 'password=hunter2' })).toThrow(/私密信息/)
    rules = correctMemoryRule(rules, stance.id, { text: '改为平实语气', sourceWorkId: 'work-1', sourceVersion: 2 })
    const corrected = resolveAccountMemory(rules, '小红书', 'default')
    expect(corrected.map(rule => rule.text)).toEqual(['改为平实语气', '短句优先'])
    expect(corrected[0]?.sourceWorkId).toBe('work-1')
    expect(corrected[0]?.sourceVersion).toBe(2)
    expect(resolveAccountMemory(rules, '小红书', 'brand').map(rule => rule.text)).toEqual(['品牌需稳重'])

    rules = toggleMemoryRule(rules, stance.id)
    expect(resolveAccountMemory(rules, '小红书', 'default').map(rule => rule.text)).toEqual(['短句优先'])
    expect(rules.find(rule => rule.id === stance.id)?.enabled).toBe(false)
    rules = toggleMemoryRule(rules, stance.id, true)
    expect(resolveAccountMemory(rules, '小红书', 'default').map(rule => rule.text)).toEqual(['改为平实语气', '短句优先'])

    rules = deleteMemoryRule(rules, stance.id)
    expect(resolveAccountMemory(rules, '小红书', 'default').map(rule => rule.text)).toEqual(['短句优先'])
    expect(rules.find(rule => rule.id === stance.id)).toBeUndefined()
    expect(deleteMemoryRule(rules, 'missing-rule')).toHaveLength(rules.length)
    expect(() => toggleMemoryRule(rules, 'missing-rule')).toThrow(/未找到/)
  })
})

describe('authorized feedback import, observation/inference separation and batch revocation', () => {
  it('registers work-version references and rejects unregistered, duplicate or conflicting registrations', () => {
    const state = registerEditionRef(emptyFeedbackState(), refA)
    expect(state.editionRefs).toHaveLength(1)
    expect(registerEditionRef(state, refA)).toBe(state)
    expect(() => registerEditionRef(state, { ...refA, accountId: 'brand' })).toThrow(/未覆盖/)
    expect(() => registerEditionRef(state, { ...refA, postId: 'post-1-other' })).toThrow(/未覆盖/)
    expect(() => registerEditionRef(state, { ...refA, postId: 'https://example.com/p/1' })).toThrow(/网址/)
    expect(() => registerEditionRef(state, { ...refA, version: 0 })).toThrow(/版本/)
    expect(() => registerEditionRef(state, { ...refA, accountId: 'default', workId: '   ' })).toThrow(/作品/)
  })

  it('requires explicit consent, bounds the file, rows and registered version matches', () => {
    const state = feedbackState()
    expect(() => importAuthorizedFeedback(state, payload([viewsOnlyRow]), false)).toThrow(/有权/)
    const huge = JSON.stringify({ source: '授权问卷', date: '2026-12-30', records: [viewsOnlyRow], padding: 'x'.repeat(70_000) })
    expect(() => importAuthorizedFeedback(state, huge, true)).toThrow(/64 KB/)
    expect(() => importAuthorizedFeedback(state, payload([]), true)).toThrow(/1 至 100/)
    expect(() => importAuthorizedFeedback(
      state,
      payload(Array.from({ length: 101 }, (_, index) => ({ ...viewsOnlyRow, postId: 'p' + String(index) }))),
      true,
    )).toThrow(/1 至 100/)
    expect(() => importAuthorizedFeedback(state, '{bad', true)).toThrow(/JSON/)
    expect(() => importAuthorizedFeedback(state, payload([{ ...viewsOnlyRow, version: 9 }]), true)).toThrow(/未匹配到已登记/)
    expect(() => importAuthorizedFeedback(state, payload([{ ...viewsOnlyRow, accountId: 'brand' }]), true)).toThrow(/未匹配到已登记/)
    expect(() => importAuthorizedFeedback(state, payload([viewsOnlyRow, viewsOnlyRow]), true)).toThrow(/帖子重复/)
    expect(() => importAuthorizedFeedback(state, payload([{ ...viewsOnlyRow, attempts: 1, successes: 3 }]), true)).toThrow(/成功次数/)
    expect(() => importAuthorizedFeedback(state, payload([viewsOnlyRow], { date: '2026-13-40' }), true)).toThrow(/来源、日期/)
  })

  it('marks views-only comprehension unknown, keeps inferences empty and defaults isolated samples', () => {
    const state = feedbackState()
    const imported = importAuthorizedFeedback(state, payload([viewsOnlyRow]), true)
    expect(imported.deduplicated).toBe(false)
    expect(imported.batch?.isolatedSampleOnly).toBe(true)
    expect(imported.batch?.records[0]?.attempts).toBe(0)

    const replay = importAuthorizedFeedback(imported.state, payload([viewsOnlyRow]), true)
    expect(replay.deduplicated).toBe(true)
    expect(replay.batch).toBeNull()
    expect(replay.state.batches).toHaveLength(1)
    expect(() => importAuthorizedFeedback(imported.state, payload([{ ...viewsOnlyRow, views: 9999 }]), true)).toThrow(/冲突/)

    const omitted = importAuthorizedFeedback(
      state,
      payload([{ platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1', views: 50 }]),
      true,
    )
    expect(omitted.batch?.records[0]?.attempts).toBe(0)
    expect(omitted.batch?.records[0]?.successes).toBe(0)

    const review = buildFeedbackReview(imported.state)
    expect(review.observations).toHaveLength(1)
    const observation = review.observations[0]!
    expect(observation.id).toBe('obs-1')
    expect(observation.citation).toContain('授权问卷')
    expect(observation.citation).toContain('2026-12-30')
    expect(observation.citation).toContain('post-1')
    expect(observation.citation).toContain(imported.batch!.id.slice(0, 8))
    expect(observation.platform).toBe('小红书')
    expect(observation.accountId).toBe('default')
    expect(observation.workId).toBe('work-lake')
    expect(observation.version).toBe(1)
    expect(observation.views).toBe(1200)
    expect(observation.attempts).toBe(0)
    expect(observation.successes).toBe(0)
    expect(observation.rate).toBeUndefined()
    expect(observation.comprehension).toEqual({
      status: 'unknown',
      reason: '仅凭播放量无法判断受众理解程度，结论为未知。',
    })
    expect(observation.comprehension.reason).toBe(UNKNOWN_COMPREHENSION_REASON)
    expect(review.inferences).toEqual([])
    expect(review.isolatedSampleOnly).toBe(true)
    expect(review.isolatedSampleNotice).toBe(ISOLATED_SAMPLE_NOTICE)
    expect(review.isolatedSampleNotice).toBe('隔离样本仅证明流程，不能替代真实反馈。')
  })

  it('measures comprehension with attempts, links inferences to observations and revokes batches atomically', () => {
    const state = feedbackState()
    const first = importAuthorizedFeedback(state, payload([viewsOnlyRow]), true).state
    const measured = importAuthorizedFeedback(first, payload([measuredRow], { isolatedSample: false }), true)
    expect(measured.batch?.isolatedSampleOnly).toBe(false)

    const review = buildFeedbackReview(measured.state)
    expect(review.observations.map(item => item.id)).toEqual(['obs-1', 'obs-2'])
    const second = review.observations[1]!
    expect(second.platform).toBe('抖音')
    expect(second.postId).toBe('post-2')
    expect(second.attempts).toBe(4)
    expect(second.successes).toBe(3)
    expect(second.rate).toBe(75)
    expect(second.comprehension.status).toBe('measured')
    expect(second.comprehension.reason).toContain('4 次理解尝试')

    expect(review.inferences).toHaveLength(1)
    const inference = review.inferences[0]!
    expect(inference.id).toBe('inf-1')
    expect(inference.basedOnObservationIds).toEqual(['obs-2'])
    expect(inference.hypothesis).toContain('75')
    expect(inference.hypothesis).toContain('work-lake')
    expect(inference.alternativeExplanation.length).toBeGreaterThan(0)
    expect(inference.nextTopicSuggestion).toContain('work-lake')
    expect(inference.disclaimer).toBe(INFERENCE_DISCLAIMER)
    expect(inference.disclaimer).toBe('推断待验证，不代表因果结论')
    expect(review.isolatedSampleOnly).toBe(true)

    const filtered = buildFeedbackReview(measured.state, { platform: '抖音' })
    expect(filtered.observations).toHaveLength(1)
    expect(filtered.observations[0]?.postId).toBe('post-2')
    expect(buildFeedbackReview(measured.state, { version: 9 }).observations).toEqual([])

    const batchId = measured.batch!.id
    const revoked = revokeFeedbackBatch(measured.state, batchId)
    expect(revoked.batches).toHaveLength(1)
    expect(revoked.editionRefs).toHaveLength(2)
    expect(revoked.editionRefs.map(ref => ref.postId)).toEqual(['post-1', 'post-2'])
    const after = buildFeedbackReview(revoked)
    expect(after.observations.map(item => item.postId)).toEqual(['post-1'])
    expect(after.observations[0]?.comprehension.status).toBe('unknown')
    expect(after.inferences).toEqual([])
    expect(revokeFeedbackBatch(revoked, 'missing-batch')).toEqual(revoked)
  })
})

describe('in-memory queue fallback mirrors desktop semantics', () => {
  it('gates hero stills, enforces budgets, retries and tombstones with zero new side effects', () => {
    let snapshot = emptyCycleQueueSnapshot()
    const run = (request: unknown) => {
      const result = runMemoryCycleOp(snapshot, request)
      snapshot = result.snapshot
      return result
    }
    expect(() => run({ op: 'tick' })).toThrow(/请先配置/)
    expect(() => run({ op: 'unknown-op' })).toThrow(/委托队列操作无效/)

    const plan = createDelegationPlan(planInput({ planId: 'plan-mem', budget: { ...budget, maxSteps: 3 } }))
    expect(run({ op: 'configure', plan }).snapshot.planStatus).toBe('active')

    const enqueued = run({ op: 'enqueue', eventKey: 'e-1' })
    expect(enqueued.snapshot.items[0]?.status).toBe('queued')
    expect(enqueued.snapshot.dedupKeys).toEqual(['plan-mem:e-1'])
    const duplicate = run({ op: 'enqueue', eventKey: 'e-1' })
    expect(duplicate.deduplicated).toBe(true)
    expect(duplicate.skipped).toBe(true)
    expect(duplicate.snapshot.items).toHaveLength(1)

    const gated = run({ op: 'tick' })
    expect(gated.snapshot.planStatus).toBe('awaiting_hero_gate')
    expect(gated.snapshot.items[0]?.status).toBe('awaiting_hero_gate')
    expect(gated.snapshot.budgetUsed.stepsUsed).toBe(0)
    expect(gated.snapshot.sideEffectLog).toEqual([])
    expect(run({ op: 'tick' }).snapshot.sideEffectLog).toEqual([])

    expect(run({ op: 'approve-hero' }).snapshot.planStatus).toBe('active')
    const stepOne = run({ op: 'tick' })
    expect(stepOne.snapshot.items[0]?.stepIndex).toBe(1)
    expect(stepOne.snapshot.sideEffectLog).toHaveLength(1)
    expect(stepOne.snapshot.budgetUsed).toEqual({ stepsUsed: 1, durationSecUsed: 20, gpuSecondsUsed: 18 })
    const stepTwo = run({ op: 'tick' })
    expect(stepTwo.snapshot.items[0]?.status).toBe('completed')
    expect(stepTwo.snapshot.sideEffectLog).toHaveLength(2)

    expect(run({ op: 'pause' }).snapshot.planStatus).toBe('paused')
    expect(run({ op: 'tick' }).snapshot.sideEffectLog).toHaveLength(2)
    expect(run({ op: 'resume' }).snapshot.planStatus).toBe('active')

    run({ op: 'enqueue', eventKey: 'e-2' })
    expect(run({ op: 'tick' }).snapshot.planStatus).toBe('awaiting_hero_gate')
    run({ op: 'approve-hero' })
    const failed = run({ op: 'tick', simulateFail: true })
    expect(failed.snapshot.items[1]?.status).toBe('failed_retryable')
    expect(failed.snapshot.items[1]?.attempts).toBe(1)
    expect(failed.snapshot.sideEffectLog).toHaveLength(2)
    run({ op: 'retry' })
    expect(snapshot.items[1]?.status).toBe('queued')
    const third = run({ op: 'tick' })
    expect(third.snapshot.items[1]?.stepIndex).toBe(1)
    expect(third.snapshot.sideEffectLog).toHaveLength(3)
    expect(third.snapshot.budgetUsed.stepsUsed).toBe(3)
    const stopped = run({ op: 'tick' })
    expect(stopped.snapshot.planStatus).toBe('budget_exhausted')
    expect(stopped.snapshot.stopReason).toBe('预算已耗尽')
    expect(stopped.snapshot.sideEffectLog).toHaveLength(3)
    expect(() => run({ op: 'enqueue', eventKey: 'e-3' })).toThrow(/预算已耗尽/)
    expect(() => run({ op: 'pause' })).toThrow(/预算已耗尽/)
    expect(() => run({ op: 'resume' })).toThrow(/预算已耗尽/)

    const logBefore = snapshot.sideEffectLog.length
    const cancelled = run({ op: 'cancel' })
    expect(cancelled.snapshot.planStatus).toBe('cancelled')
    expect(cancelled.snapshot.tombstone?.kind).toBe('cancelled')
    expect(cancelled.snapshot.items.some(item => item.status === 'queued')).toBe(false)
    for (const request of [
      { op: 'enqueue', eventKey: 'e-9' },
      { op: 'tick' },
      { op: 'retry' },
      { op: 'approve-hero' },
      { op: 'pause' },
      { op: 'resume' },
    ]) {
      expect(() => run(request)).toThrow(/取消/)
    }
    const recovered = run({ op: 'recover' })
    expect(recovered.snapshot.sideEffectLog).toHaveLength(logBefore)
    expect(recovered.snapshot.tombstone?.kind).toBe('cancelled')
    expect(recovered.snapshot.dedupKeys).toEqual(['plan-mem:e-1', 'plan-mem:e-2'])
  })

  it('recovers running items to interrupted_recoverable without silent replay and blocks takeover ticks', () => {
    const runningSnapshot: CycleQueueSnapshot = {
      ...emptyCycleQueueSnapshot(),
      plan: createDelegationPlan(planInput({
        planId: 'plan-rec',
        steps: [{ id: 'render', label: '渲染', durationSec: 10, gpuSec: 5 }],
      })),
      planStatus: 'active',
      items: [{
        id: 'item-1', eventKey: 'crash', dedupKey: 'plan-rec:crash', status: 'running',
        stepIndex: 0, attempts: 0, lastError: null, heroApproved: false, enqueuedAt: 1, updatedAt: 1,
      }],
      dedupKeys: ['plan-rec:crash'],
    }
    expect(() => runMemoryCycleOp(runningSnapshot, { op: 'tick' })).toThrow(/崩溃恢复/)
    const recovered = runMemoryCycleOp(runningSnapshot, { op: 'recover' })
    expect(recovered.snapshot.items[0]?.status).toBe('interrupted_recoverable')
    expect(recovered.snapshot.recoveredCount).toBe(1)
    expect(recovered.snapshot.dedupKeys).toEqual(['plan-rec:crash'])
    expect(recovered.snapshot.sideEffectLog).toEqual([])
    const noReplay = runMemoryCycleOp(recovered.snapshot, { op: 'tick' })
    expect(noReplay.snapshot.items[0]?.status).toBe('interrupted_recoverable')
    expect(noReplay.snapshot.sideEffectLog).toEqual([])
    const retried = runMemoryCycleOp(recovered.snapshot, { op: 'retry' })
    expect(retried.snapshot.items[0]?.status).toBe('queued')
    const executed = runMemoryCycleOp(retried.snapshot, { op: 'tick' })
    expect(executed.snapshot.items[0]?.status).toBe('completed')
    expect(executed.snapshot.sideEffectLog).toHaveLength(1)

    const active = { ...recovered.snapshot, items: [{ ...recovered.snapshot.items[0]!, status: 'queued' as const }] }
    const taken = runMemoryCycleOp(active, { op: 'takeover' })
    expect(taken.snapshot.planStatus).toBe('taken_over')
    expect(taken.snapshot.tombstone).toBeNull()
    expect(() => runMemoryCycleOp(taken.snapshot, { op: 'tick' })).toThrow(/人工接管/)
    expect(() => runMemoryCycleOp(taken.snapshot, { op: 'enqueue', eventKey: 'later' })).toThrow(/人工接管/)
  })
})
