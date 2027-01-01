import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { runCycleQueueOp } from '../src/cycle-queue-engine.ts'
import { eventService } from '../src/event-service.ts'

function basePlan(overrides = {}) {
  return {
    planId: 'plan-main',
    name: '湖畔持续委托',
    goal: '持续发布活动原话短视频并复盘理解度',
    cadence: '每日 1 次',
    sourceScope: '活动原片与选段',
    accounts: ['小红书/default', '抖音/default'],
    steps: [
      { id: 'hero', label: '3D 单帧定妆', durationSec: 20, gpuSec: 18, requiresHeroGate: true },
      { id: 'render', label: '多端成片渲染', durationSec: 45, gpuSec: 12 },
    ],
    budget: { maxSteps: 4, maxDurationSec: 300, maxGpuSeconds: 240, maxRetries: 2 },
    stopConditions: ['人工取消', '撤销授权', '预算耗尽', '3D 定妆未通过'],
    ...overrides,
  }
}

function plainPlan(overrides = {}) {
  return {
    planId: 'plan-plain',
    name: '直出委托',
    goal: '无需 3D 停点的连续渲染',
    cadence: '每日 2 次',
    sourceScope: '活动选段',
    accounts: ['小红书/default'],
    steps: [
      { id: 'render-1', label: '渲染一', durationSec: 10, gpuSec: 5 },
      { id: 'render-2', label: '导出二', durationSec: 10, gpuSec: 5 },
    ],
    budget: { maxSteps: 6, maxDurationSec: 200, maxGpuSeconds: 200, maxRetries: 2 },
    stopConditions: ['人工取消'],
    ...overrides,
  }
}

async function workspace(t, prefix) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('M46 persists atomically under a hashed filename, isolates scopes and deduplicates repeated events', async (t) => {
  const dir = await workspace(t, 'cycle-queue-persist-')
  const project = 'proj-lake'
  const scope = 'scope-main'
  const file = createHash('sha256').update(project + '|' + scope).digest('hex').slice(0, 32) + '.json'
  const run = (payload, target = scope) => runCycleQueueOp(dir, project, target, payload)

  const before = await run({ op: 'status' })
  assert.equal(before.ok, true)
  assert.equal(before.snapshot.planStatus, 'idle')
  assert.equal(before.snapshot.plan, null)
  assert.deepEqual(await readdir(dir), [])

  const configured = await run({ op: 'configure', plan: basePlan() })
  assert.equal(configured.snapshot.planStatus, 'active')
  assert.equal(configured.snapshot.plan.planId, 'plan-main')
  assert.deepEqual(await readdir(dir), [file])

  const enqueued = await run({ op: 'enqueue', eventKey: 'event-001' })
  assert.equal(enqueued.deduplicated, undefined)
  assert.equal(enqueued.snapshot.items.length, 1)
  assert.equal(enqueued.snapshot.items[0].status, 'queued')
  assert.equal(enqueued.snapshot.items[0].eventKey, 'event-001')
  assert.equal(enqueued.snapshot.dedupKeys[0], 'plan-main:event-001')

  const again = await run({ op: 'enqueue', eventKey: 'event-001' })
  assert.equal(again.deduplicated, true)
  assert.equal(again.skipped, true)
  assert.equal(again.snapshot.items.length, 1)
  assert.deepEqual(again.snapshot.dedupKeys, ['plan-main:event-001'])

  const names = await readdir(dir)
  assert.deepEqual(names, [file])
  assert.ok(names.every(name => !name.endsWith('.tmp')), 'no temporary file remains after atomic rename')
  const stored = JSON.parse(await readFile(join(dir, file), 'utf8'))
  assert.equal(stored.items.length, 1)
  assert.equal(stored.plan.planId, 'plan-main')
  assert.equal(stored.dedupKeys.length, 1)

  const other = await run({ op: 'status' }, 'scope-other')
  assert.equal(other.snapshot.plan, null)
  assert.equal(other.snapshot.planStatus, 'idle')
  const traversal = await run({ op: 'status' }, '../../escape')
  assert.equal(traversal.snapshot.plan, null)
  assert.deepEqual(await readdir(dir), [file])
})

test('M46 rejects invalid plans, zero or negative budgets, empty steps and unknown fields', async (t) => {
  const dir = await workspace(t, 'cycle-queue-reject-')
  const run = (payload) => runCycleQueueOp(dir, 'proj', 'scope', payload)

  await run({ op: 'configure', plan: basePlan() })
  const validBudget = basePlan().budget
  const invalidPlans = [
    basePlan({ planId: '' }),
    basePlan({ planId: 'bad id' }),
    basePlan({ planId: '../escape' }),
    basePlan({ steps: [] }),
    basePlan({ steps: [{ id: 'a', label: '重复一', durationSec: 1, gpuSec: 1 }, { id: 'a', label: '重复二', durationSec: 1, gpuSec: 1 }] }),
    basePlan({ steps: [{ id: 'a', label: '零时长', durationSec: 0, gpuSec: 1 }] }),
    basePlan({ steps: [{ id: 'a', label: '负 GPU', durationSec: 1, gpuSec: -1 }] }),
    basePlan({ budget: { ...validBudget, maxSteps: 0 } }),
    basePlan({ budget: { ...validBudget, maxSteps: -2 } }),
    basePlan({ budget: { ...validBudget, maxDurationSec: 0 } }),
    basePlan({ budget: { ...validBudget, maxDurationSec: -1 } }),
    basePlan({ budget: { ...validBudget, maxGpuSeconds: 0 } }),
    basePlan({ budget: { ...validBudget, maxGpuSeconds: -5 } }),
    basePlan({ budget: { ...validBudget, maxRetries: 0 } }),
    basePlan({ budget: { ...validBudget, maxRetries: -1 } }),
    basePlan({ accounts: [] }),
    basePlan({ accounts: ['   '] }),
    basePlan({ name: '   ' }),
    { ...basePlan(), extra: true },
  ]
  for (const plan of invalidPlans) {
    await assert.rejects(run({ op: 'configure', plan }), /委托计划无效/)
  }

  const empty = await workspace(t, 'cycle-queue-empty-')
  const emptyRun = (payload) => runCycleQueueOp(empty, 'proj', 'scope', payload)
  await assert.rejects(emptyRun({ op: 'enqueue', eventKey: 'x' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'tick' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'approve-hero' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'pause' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'resume' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'retry' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'takeover' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'cancel' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'revoke-consent' }), /请先配置/)
  await assert.rejects(emptyRun({ op: 'unknown-op' }), /委托队列操作无效/)
  await assert.rejects(emptyRun({ op: 'enqueue', eventKey: '   ' }), /委托队列操作无效/)
  await assert.rejects(emptyRun({ op: 'tick', simulateFail: 'yes' }), /委托队列操作无效/)
  await assert.rejects(emptyRun({ op: 'retry', itemId: 5 }), /委托队列操作无效/)
  await assert.rejects(runCycleQueueOp('relative/dir', 'proj', 'scope', { op: 'status' }), /目录无效/)
})

test('M46 pauses and resumes the plan, holds at the 3D hero gate until approval, then executes one step per tick', async (t) => {
  const dir = await workspace(t, 'cycle-queue-gate-')
  const run = (payload) => runCycleQueueOp(dir, 'proj', 'scope', payload)

  await run({ op: 'configure', plan: basePlan() })
  const paused = await run({ op: 'pause' })
  assert.equal(paused.snapshot.planStatus, 'paused')
  assert.equal(paused.snapshot.stopReason, '已暂停')

  const enqueued = await run({ op: 'enqueue', eventKey: 'event-001' })
  assert.equal(enqueued.snapshot.items.length, 1)
  assert.equal(enqueued.snapshot.items[0].status, 'queued')

  const pausedTick = await run({ op: 'tick' })
  assert.equal(pausedTick.snapshot.planStatus, 'paused')
  assert.equal(pausedTick.snapshot.sideEffectLog.length, 0)
  assert.equal(pausedTick.snapshot.budgetUsed.stepsUsed, 0)

  const resumed = await run({ op: 'resume' })
  assert.equal(resumed.snapshot.planStatus, 'active')
  assert.equal(resumed.snapshot.stopReason, null)

  const gated = await run({ op: 'tick' })
  assert.equal(gated.snapshot.planStatus, 'awaiting_hero_gate')
  assert.equal(gated.snapshot.items[0].status, 'awaiting_hero_gate')
  assert.match(gated.snapshot.stopReason, /3D 静图定妆确认/)
  assert.deepEqual(gated.snapshot.budgetUsed, { stepsUsed: 0, durationSecUsed: 0, gpuSecondsUsed: 0 })
  assert.equal(gated.snapshot.sideEffectLog.length, 0)

  const blocked = await run({ op: 'tick' })
  assert.equal(blocked.snapshot.planStatus, 'awaiting_hero_gate')
  assert.equal(blocked.snapshot.budgetUsed.stepsUsed, 0)
  assert.equal(blocked.snapshot.sideEffectLog.length, 0)
  await assert.rejects(run({ op: 'pause' }), /暂停/)

  const approved = await run({ op: 'approve-hero' })
  assert.equal(approved.snapshot.planStatus, 'active')
  assert.equal(approved.snapshot.items[0].status, 'queued')
  assert.equal(approved.snapshot.items[0].heroApproved, true)
  assert.equal(approved.snapshot.sideEffectLog.length, 0)
  await assert.rejects(run({ op: 'approve-hero' }), /没有等待 3D 静图定妆确认/)

  const stepOne = await run({ op: 'tick' })
  assert.equal(stepOne.snapshot.items[0].status, 'queued')
  assert.equal(stepOne.snapshot.items[0].stepIndex, 1)
  assert.deepEqual(stepOne.snapshot.budgetUsed, { stepsUsed: 1, durationSecUsed: 20, gpuSecondsUsed: 18 })
  assert.equal(stepOne.snapshot.sideEffectLog.length, 1)
  assert.equal(stepOne.snapshot.sideEffectLog[0].stepId, 'hero')
  assert.equal(stepOne.snapshot.sideEffectLog[0].eventKey, 'event-001')
  assert.equal(stepOne.snapshot.sideEffectLog[0].id, 'se-1')
  assert.equal(stepOne.snapshot.sideEffectLog[0].action, 'execute-step')

  const stepTwo = await run({ op: 'tick' })
  assert.equal(stepTwo.snapshot.items[0].status, 'completed')
  assert.equal(stepTwo.snapshot.items[0].stepIndex, 2)
  assert.deepEqual(stepTwo.snapshot.budgetUsed, { stepsUsed: 2, durationSecUsed: 65, gpuSecondsUsed: 30 })
  assert.equal(stepTwo.snapshot.sideEffectLog.length, 2)
  assert.equal(stepTwo.snapshot.sideEffectLog[1].stepId, 'render')
  assert.equal(stepTwo.snapshot.sideEffectLog[1].action, 'complete-item')

  const idle = await run({ op: 'tick' })
  assert.equal(idle.snapshot.sideEffectLog.length, 2)
})

test('M46 stops at budget exhaustion before executing a step with zero new side effects', async (t) => {
  const dir = await workspace(t, 'cycle-queue-budget-')
  const run = (payload, scope = 'steps') => runCycleQueueOp(dir, 'proj', scope, payload)

  const stepsPlan = plainPlan({
    planId: 'plan-step-budget',
    budget: { maxSteps: 1, maxDurationSec: 200, maxGpuSeconds: 200, maxRetries: 2 },
  })
  await run({ op: 'configure', plan: stepsPlan })
  await run({ op: 'enqueue', eventKey: 'event-a' })
  const first = await run({ op: 'tick' })
  assert.equal(first.snapshot.items[0].stepIndex, 1)
  assert.equal(first.snapshot.sideEffectLog.length, 1)
  assert.equal(first.snapshot.budgetUsed.stepsUsed, 1)

  const exhausted = await run({ op: 'tick' })
  assert.equal(exhausted.snapshot.planStatus, 'budget_exhausted')
  assert.equal(exhausted.snapshot.stopReason, '预算已耗尽')
  assert.equal(exhausted.snapshot.items[0].status, 'queued')
  assert.equal(exhausted.snapshot.items[0].stepIndex, 1)
  assert.equal(exhausted.snapshot.sideEffectLog.length, 1)
  assert.equal(exhausted.snapshot.budgetUsed.stepsUsed, 1)

  const after = await run({ op: 'tick' })
  assert.equal(after.snapshot.sideEffectLog.length, 1)
  await assert.rejects(run({ op: 'enqueue', eventKey: 'event-b' }), /预算已耗尽/)
  await assert.rejects(run({ op: 'pause' }), /预算已耗尽/)
  await assert.rejects(run({ op: 'resume' }), /预算已耗尽/)
  await assert.rejects(run({ op: 'approve-hero' }), /预算已耗尽/)
  await assert.rejects(run({ op: 'retry' }), /预算已耗尽/)
  assert.equal((await run({ op: 'status' })).snapshot.sideEffectLog.length, 1)

  const durationRun = (payload) => run(payload, 'duration')
  await durationRun({
    op: 'configure',
    plan: plainPlan({
      planId: 'plan-duration-budget',
      steps: [{ id: 'only', label: '超时长步骤', durationSec: 40, gpuSec: 5 }],
      budget: { maxSteps: 5, maxDurationSec: 30, maxGpuSeconds: 200, maxRetries: 2 },
    }),
  })
  await durationRun({ op: 'enqueue', eventKey: 'event-d' })
  const durationStop = await durationRun({ op: 'tick' })
  assert.equal(durationStop.snapshot.planStatus, 'budget_exhausted')
  assert.equal(durationStop.snapshot.stopReason, '预算已耗尽')
  assert.equal(durationStop.snapshot.sideEffectLog.length, 0)
  assert.equal(durationStop.snapshot.budgetUsed.durationSecUsed, 0)

  const gpuRun = (payload) => run(payload, 'gpu')
  await gpuRun({
    op: 'configure',
    plan: plainPlan({
      planId: 'plan-gpu-budget',
      steps: [{ id: 'only', label: '超 GPU 步骤', durationSec: 5, gpuSec: 10 }],
      budget: { maxSteps: 5, maxDurationSec: 200, maxGpuSeconds: 8, maxRetries: 2 },
    }),
  })
  await gpuRun({ op: 'enqueue', eventKey: 'event-g' })
  const gpuStop = await gpuRun({ op: 'tick' })
  assert.equal(gpuStop.snapshot.planStatus, 'budget_exhausted')
  assert.equal(gpuStop.snapshot.sideEffectLog.length, 0)
  assert.equal(gpuStop.snapshot.budgetUsed.gpuSecondsUsed, 0)
})

test('M46 enforces retry limits with simulateFail and rejects retry when the budget or plan is unavailable', async (t) => {
  const dir = await workspace(t, 'cycle-queue-retry-')
  const run = (payload, scope = 'limit') => runCycleQueueOp(dir, 'proj', scope, payload)

  await run({
    op: 'configure',
    plan: plainPlan({
      planId: 'plan-retry',
      steps: [{ id: 'render', label: '渲染', durationSec: 10, gpuSec: 5 }],
      budget: { maxSteps: 5, maxDurationSec: 100, maxGpuSeconds: 100, maxRetries: 2 },
    }),
  })
  await run({ op: 'enqueue', eventKey: 'event-r' })
  const failedOnce = await run({ op: 'tick', simulateFail: true })
  assert.equal(failedOnce.snapshot.items[0].status, 'failed_retryable')
  assert.equal(failedOnce.snapshot.items[0].attempts, 1)
  assert.match(failedOnce.snapshot.items[0].lastError, /模拟执行失败/)
  assert.deepEqual(failedOnce.snapshot.budgetUsed, { stepsUsed: 0, durationSecUsed: 0, gpuSecondsUsed: 0 })
  assert.equal(failedOnce.snapshot.sideEffectLog.length, 0)

  const noop = await run({ op: 'tick' })
  assert.equal(noop.snapshot.items[0].status, 'failed_retryable')
  assert.equal(noop.snapshot.sideEffectLog.length, 0)

  const retried = await run({ op: 'retry' })
  assert.equal(retried.snapshot.items[0].status, 'queued')
  assert.equal(retried.snapshot.items[0].attempts, 1)
  assert.equal(retried.snapshot.items[0].lastError, null)

  const failedTwice = await run({ op: 'tick', simulateFail: true })
  assert.equal(failedTwice.snapshot.items[0].status, 'failed_exhausted')
  assert.equal(failedTwice.snapshot.items[0].attempts, 2)
  assert.equal(failedTwice.snapshot.sideEffectLog.length, 0)
  await assert.rejects(run({ op: 'retry' }), /重试上限/)
  await assert.rejects(run({ op: 'retry', itemId: failedTwice.snapshot.items[0].id }), /重试上限/)
  await assert.rejects(run({ op: 'retry', itemId: 'missing-item' }), /未找到/)

  const budgetRun = (payload) => run(payload, 'budget')
  await budgetRun({
    op: 'configure',
    plan: plainPlan({
      planId: 'plan-retry-budget',
      steps: [{ id: 'render', label: '渲染', durationSec: 10, gpuSec: 5 }],
      budget: { maxSteps: 2, maxDurationSec: 10, maxGpuSeconds: 100, maxRetries: 3 },
    }),
  })
  await budgetRun({ op: 'enqueue', eventKey: 'event-a' })
  await budgetRun({ op: 'enqueue', eventKey: 'event-b' })
  const failedA = await budgetRun({ op: 'tick', simulateFail: true })
  const itemA = failedA.snapshot.items.find(item => item.eventKey === 'event-a')
  assert.equal(itemA.status, 'failed_retryable')
  const completedB = await budgetRun({ op: 'tick' })
  assert.equal(completedB.snapshot.items.find(item => item.eventKey === 'event-b').status, 'completed')
  assert.equal(completedB.snapshot.budgetUsed.durationSecUsed, 10)
  assert.equal(completedB.snapshot.sideEffectLog.length, 1)
  await assert.rejects(budgetRun({ op: 'retry' }), /预算已耗尽/)
  assert.equal((await budgetRun({ op: 'status' })).snapshot.sideEffectLog.length, 1)
})

test('M46 recovers persisted running items to interrupted_recoverable without silent replay', async (t) => {
  const dir = await workspace(t, 'cycle-queue-recover-')
  const project = 'proj-recover'
  const scope = 'scope-recover'
  const file = join(dir, createHash('sha256').update(project + '|' + scope).digest('hex').slice(0, 32) + '.json')
  const run = (payload) => runCycleQueueOp(dir, project, scope, payload)

  await run({
    op: 'configure',
    plan: plainPlan({
      planId: 'plan-recover',
      steps: [{ id: 'render', label: '渲染', durationSec: 10, gpuSec: 5 }],
    }),
  })
  await run({ op: 'enqueue', eventKey: 'event-crash' })
  const stored = JSON.parse(await readFile(file, 'utf8'))
  stored.items[0].status = 'running'
  await writeFile(file, JSON.stringify(stored))

  await assert.rejects(run({ op: 'tick' }), /崩溃恢复/)
  const recovered = await run({ op: 'recover' })
  assert.equal(recovered.snapshot.items[0].status, 'interrupted_recoverable')
  assert.equal(recovered.snapshot.recoveredCount, 1)
  assert.deepEqual(recovered.snapshot.dedupKeys, ['plan-recover:event-crash'])
  assert.equal(recovered.snapshot.sideEffectLog.length, 0)
  assert.match(recovered.snapshot.items[0].lastError, /中断/)

  const noReplay = await run({ op: 'tick' })
  assert.equal(noReplay.snapshot.items[0].status, 'interrupted_recoverable')
  assert.equal(noReplay.snapshot.sideEffectLog.length, 0)

  const stable = await run({ op: 'recover' })
  assert.equal(stable.snapshot.recoveredCount, 1)
  assert.equal(stable.snapshot.items[0].status, 'interrupted_recoverable')

  const duplicate = await run({ op: 'enqueue', eventKey: 'event-crash' })
  assert.equal(duplicate.deduplicated, true)
  assert.equal(duplicate.snapshot.recoveredCount, 1)

  const retried = await run({ op: 'retry' })
  assert.equal(retried.snapshot.items[0].status, 'queued')
  const executed = await run({ op: 'tick' })
  assert.equal(executed.snapshot.items[0].status, 'completed')
  assert.equal(executed.snapshot.sideEffectLog.length, 1)
  assert.deepEqual(executed.snapshot.dedupKeys, ['plan-recover:event-crash'])
  assert.equal(executed.snapshot.recoveredCount, 1)
})

test('M46 keeps permanent tombstones for cancel and revoke-consent with zero new side effects', async (t) => {
  const dir = await workspace(t, 'cycle-queue-tombstone-')
  const run = (payload, scope) => runCycleQueueOp(dir, 'proj', scope, payload)

  await run({ op: 'configure', plan: plainPlan({ planId: 'plan-cancel' }) }, 'cancel')
  await run({ op: 'enqueue', eventKey: 'event-a' }, 'cancel')
  await run({ op: 'tick' }, 'cancel')
  await run({ op: 'enqueue', eventKey: 'event-b' }, 'cancel')
  const before = await run({ op: 'status' }, 'cancel')
  assert.equal(before.snapshot.sideEffectLog.length, 1)
  assert.equal(before.snapshot.items[0].status, 'queued')
  assert.equal(before.snapshot.dedupKeys.length, 2)

  const cancelled = await run({ op: 'cancel' }, 'cancel')
  assert.equal(cancelled.snapshot.planStatus, 'cancelled')
  assert.equal(cancelled.snapshot.tombstone.kind, 'cancelled')
  assert.equal(cancelled.snapshot.tombstone.planId, 'plan-cancel')
  assert.equal(cancelled.snapshot.stopReason, '已取消委托')
  assert.ok(cancelled.snapshot.items.every(item => item.status === 'cancelled'))
  assert.equal(cancelled.snapshot.sideEffectLog.length, 1)
  assert.equal(cancelled.snapshot.dedupKeys.length, 2)

  const terminalPayloads = [
    { op: 'enqueue', eventKey: 'event-c' },
    { op: 'tick' },
    { op: 'tick', simulateFail: true },
    { op: 'retry' },
    { op: 'approve-hero' },
    { op: 'pause' },
    { op: 'resume' },
    { op: 'takeover' },
  ]
  for (const payload of terminalPayloads) {
    await assert.rejects(run(payload, 'cancel'), /取消|永久墓碑/)
  }
  const recovered = await run({ op: 'recover' }, 'cancel')
  assert.equal(recovered.ok, true)
  assert.equal(recovered.snapshot.planStatus, 'cancelled')
  assert.equal(recovered.snapshot.tombstone.kind, 'cancelled')
  assert.equal(recovered.snapshot.sideEffectLog.length, 1)
  assert.equal(recovered.snapshot.dedupKeys.length, 2)
  const cancelledAgain = await run({ op: 'cancel' }, 'cancel')
  assert.equal(cancelledAgain.snapshot.sideEffectLog.length, 1)
  assert.equal(cancelledAgain.snapshot.tombstone.kind, 'cancelled')
  await assert.rejects(run({ op: 'configure', plan: plainPlan({ planId: 'plan-cancel' }) }, 'cancel'), /永久墓碑/)
  const replanned = await run({ op: 'configure', plan: plainPlan({ planId: 'plan-fresh' }) }, 'cancel')
  assert.equal(replanned.snapshot.planStatus, 'active')
  assert.equal(replanned.snapshot.tombstone, null)
  assert.equal(replanned.snapshot.items.length, 0)
  assert.equal(replanned.snapshot.sideEffectLog.length, 0)
  const persisted = await run({ op: 'status' }, 'cancel')
  assert.equal(persisted.snapshot.plan.planId, 'plan-fresh')

  await run({ op: 'configure', plan: plainPlan({ planId: 'plan-revoke' }) }, 'revoke')
  await run({ op: 'enqueue', eventKey: 'event-v' }, 'revoke')
  await run({ op: 'tick' }, 'revoke')
  await run({ op: 'enqueue', eventKey: 'event-v2' }, 'revoke')
  const revoked = await run({ op: 'revoke-consent' }, 'revoke')
  assert.equal(revoked.snapshot.planStatus, 'consent_revoked')
  assert.equal(revoked.snapshot.tombstone.kind, 'consent_revoked')
  assert.equal(revoked.snapshot.stopReason, '已撤销授权')
  assert.equal(revoked.snapshot.sideEffectLog.length, 1)
  assert.ok(revoked.snapshot.items.every(item => item.status === 'cancelled'))
  for (const payload of terminalPayloads) {
    await assert.rejects(run(payload, 'revoke'), /撤销授权|永久墓碑/)
  }
  const revokeRecovered = await run({ op: 'recover' }, 'revoke')
  assert.equal(revokeRecovered.snapshot.sideEffectLog.length, 1)
  assert.equal(revokeRecovered.snapshot.tombstone.kind, 'consent_revoked')
  const cancelledAfterRevoke = await run({ op: 'cancel' }, 'revoke')
  assert.equal(cancelledAfterRevoke.snapshot.planStatus, 'consent_revoked')
  assert.equal(cancelledAfterRevoke.snapshot.tombstone.kind, 'consent_revoked')
  assert.equal(cancelledAfterRevoke.snapshot.sideEffectLog.length, 1)

  await run({ op: 'configure', plan: plainPlan({ planId: 'plan-takeover' }) }, 'takeover')
  await run({ op: 'enqueue', eventKey: 'event-t' }, 'takeover')
  await run({ op: 'tick' }, 'takeover')
  const taken = await run({ op: 'takeover' }, 'takeover')
  assert.equal(taken.snapshot.planStatus, 'taken_over')
  assert.equal(taken.snapshot.tombstone, null)
  assert.equal(taken.snapshot.sideEffectLog.length, 1)
  for (const payload of terminalPayloads.filter(item => item.op !== 'takeover')) {
    await assert.rejects(run(payload, 'takeover'), /人工接管/)
  }
  assert.equal((await run({ op: 'status' }, 'takeover')).snapshot.sideEffectLog.length, 1)
  assert.equal((await run({ op: 'recover' }, 'takeover')).snapshot.sideEffectLog.length, 1)
})

test('M46 eventService routes cycle-queue through the host-owned state dir and rejects invalid requests', async (t) => {
  const dir = await workspace(t, 'cycle-queue-service-')
  const stateDir = join(dir, 'cycle-queues')
  const options = { cycleStateDir: stateDir, project: '/Users/demo/projects/lake' }
  const call = (payload, active = () => true, overrides = {}) =>
    eventService({ op: 'cycle-queue', scope: 'scope-1', payload, ...overrides }, active, options)

  const configured = await call({ op: 'configure', plan: basePlan() })
  assert.equal(configured.ok, true)
  assert.equal(configured.snapshot.planStatus, 'active')
  const enqueued = await call({ op: 'enqueue', eventKey: 'event-001' })
  assert.equal(enqueued.snapshot.items.length, 1)
  const files = await readdir(stateDir)
  assert.equal(files.length, 1)
  assert.match(files[0], /^[0-9a-f]{32}\.json$/)

  const status = await call({ op: 'status' })
  assert.equal(status.snapshot.items.length, 1)
  assert.equal(status.snapshot.plan.planId, 'plan-main')

  await assert.rejects(call({ op: 'configure', plan: basePlan({ planId: '' }) }), /委托计划无效/)
  await assert.rejects(call({ op: 'status', stateDir: '/tmp/renderer-chosen' }), /委托队列操作无效/)
  await assert.rejects(call({ op: 'status' }, () => false), /项目已切换/)
  await assert.rejects(eventService({ op: 'cycle-queue', scope: 'scope-1', payload: { op: 'status' } }, () => true), /宿主未启用/)
  await assert.rejects(eventService({ op: 'cycle-queue', payload: { op: 'status' } }, () => true, options), /委托范围/)
  await assert.rejects(eventService({ op: 'cycle-queue', scope: 'scope-1' }, () => true, options), /委托队列操作/)
  await assert.rejects(eventService({ op: 'cycle-queue', scope: '   ', payload: { op: 'status' } }, () => true, options), /委托范围/)
})
