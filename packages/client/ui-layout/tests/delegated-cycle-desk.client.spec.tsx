// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DelegatedCycleDesk } from '../src/client/DelegatedCycleDesk.tsx'
import { EventDesk } from '../src/client/EventDesk.tsx'
import { emptyCycleQueueSnapshot, runMemoryCycleOp, type CycleQueueResult, type CycleQueueSnapshot } from '../src/client/delegated-cycle.ts'

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ duration: 20, audio: true, video: true, silences: [] })),
  transcribe: vi.fn(async () => ''),
  scenes: vi.fn(async () => []),
  visual: vi.fn(async () => []),
  frame: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  frameAvailable: vi.fn(() => false),
  align: vi.fn(async () => []),
  channels: vi.fn(async () => []),
  render: vi.fn(async () => ({ name: '采访.wav', url: 'blob:render' })),
  cancel: vi.fn(async () => true),
  cycleQueueAvailable: vi.fn(() => false),
  cycleQueue: vi.fn(async (_scope: string, _payload: unknown): Promise<CycleQueueResult> => {
    throw Error('persistent queue mock not configured')
  }),
}))
vi.mock('../src/client/event-bridge.ts', () => bridge)

let persistentStores: Map<string, CycleQueueSnapshot>

beforeEach(() => {
  persistentStores = new Map()
  bridge.cycleQueueAvailable.mockImplementation(() => false)
  bridge.cycleQueue.mockImplementation(async (scope: string, payload: unknown) => {
    const snapshot = persistentStores.get(scope) ?? emptyCycleQueueSnapshot()
    const result = runMemoryCycleOp(snapshot, payload)
    persistentStores.set(scope, result.snapshot)
    return result
  })
  URL.createObjectURL = vi.fn(() => 'blob:cycle')
  URL.revokeObjectURL = vi.fn()
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

const gateSteps = [
  { id: 'hero', label: '3D 单帧定妆', durationSec: 20, gpuSec: 18, requiresHeroGate: true },
  { id: 'render', label: '多端成片渲染', durationSec: 45, gpuSec: 12 },
]
const plainSteps = [
  { id: 'render-1', label: '渲染一', durationSec: 10, gpuSec: 5 },
  { id: 'render-2', label: '导出二', durationSec: 10, gpuSec: 5 },
]

function feedbackPayload(records: unknown[], overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ source: '授权问卷', date: '2026-12-30', records, ...overrides })
}

function uploadFeedback(text: string) {
  const checkbox = screen.getByLabelText<HTMLInputElement>('我有权使用这份反馈')
  if (!checkbox.checked) fireEvent.click(checkbox)
  const file = Object.assign(new File([text], 'feedback.json', { type: 'application/json' }), {
    text: async () => text,
  })
  fireEvent.change(screen.getByLabelText('选择反馈 JSON'), { target: { files: [file] } })
}

describe('M46 EventDesk fifth mode', () => {
  it('exposes 持续委托 as the fifth mode while keeping 粗剪与三端 as default', async () => {
    render(<EventDesk scope="mode" onClose={vi.fn()} onDraft={vi.fn()} />)
    expect(screen.getByRole('button', { name: '粗剪与三端' }).getAttribute('aria-pressed')).toBe('true')
    for (const name of ['广播节目', '专业续剪', '多端交付']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    expect(screen.getByLabelText('添加素材')).toBeTruthy()
    click('持续委托')
    expect(screen.getByRole('button', { name: '持续委托' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByRole('region', { name: '持续委托制作台' })).toBeTruthy()
    expect(screen.queryByLabelText('添加素材')).toBeNull()
    for (const name of ['持续委托计划与预算停点', '按账号记忆控制', '授权反馈导入与复盘', '后台委托队列']) {
      expect(screen.getByRole('region', { name })).toBeTruthy()
    }
    expect(screen.getByText('内存回退队列（未连接桌面持久化）')).toBeTruthy()
    click('粗剪与三端')
    expect(screen.getByLabelText('添加素材')).toBeTruthy()
  })
})

describe('M46 delegation plan, budget stop and lifecycle', () => {
  it('validates budgets and steps, saves the plan and pauses, resumes and takes over', async () => {
    render(<DelegatedCycleDesk scope="plan" title="湖畔拍摄课" />)
    fill('预算最大步骤', '0')
    click('保存委托计划')
    expect(screen.getByRole('alert').textContent).toContain('预算')
    fill('预算最大步骤', '4')

    fill('委托步骤 JSON', '{bad')
    click('保存委托计划')
    expect(screen.getByRole('alert').textContent).toContain('JSON')
    fill('委托步骤 JSON', '[]')
    click('保存委托计划')
    expect(screen.getByRole('alert').textContent).toContain('步骤')
    fill('委托步骤 JSON', JSON.stringify(gateSteps))

    fill('委托计划标识', 'bad id')
    click('保存委托计划')
    expect(screen.getByRole('alert').textContent).toContain('标识')
    fill('委托计划标识', 'plan-main')
    fill('委托计划名称', '湖畔持续委托')

    click('保存委托计划')
    await screen.findByText('已保存持续委托计划：湖畔持续委托（plan-main）。')
    expect(screen.getAllByText('运行中').length).toBeGreaterThan(0)
    expect(screen.getByText(/3D 静图停点：3D 单帧定妆（hero）/)).toBeTruthy()
    expect(screen.getByText(/预算已用 0\/4 步 · 0\/300 秒 · GPU 0\/240 秒/)).toBeTruthy()

    click('暂停委托')
    await screen.findByText('已暂停持续委托计划。')
    expect(screen.getAllByText('已暂停').length).toBeGreaterThan(0)
    click('继续委托')
    await screen.findByText('已继续持续委托计划。')
    click('人工接管')
    await screen.findByText('已人工接管，自动执行已停止。')
    expect(screen.getAllByText('已人工接管').length).toBeGreaterThan(0)
    fill('事件标识', 'event-t')
    click('入队事件')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('人工接管') })
    expect(screen.queryByRole('table', { name: '委托队列任务' })).toBeNull()
  })

  it('holds at the 3D hero gate, executes one step per tick after approval, dedups events', async () => {
    render(<DelegatedCycleDesk scope="queue" title="湖畔拍摄课" />)
    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)

    click('入队事件')
    expect(screen.getByRole('alert').textContent).toContain('事件标识')

    fill('事件标识', 'event-001')
    click('入队事件')
    await screen.findByText('已入队事件：event-001。')
    const queueTable = screen.getByRole('table', { name: '委托队列任务' })
    expect(within(queueTable).getAllByRole('row')).toHaveLength(2)
    expect(within(queueTable).getByText('排队中')).toBeTruthy()

    fill('事件标识', 'event-001')
    click('入队事件')
    await screen.findByText('重复事件已去重，未重复入队。')
    expect(within(queueTable).getAllByRole('row')).toHaveLength(2)
    expect(screen.getByText(/去重键 1 个/)).toBeTruthy()

    click('执行下一步')
    await screen.findByText('遇到 3D 静图停点：等待人工批准后才能继续推进。')
    expect(within(queueTable).getByText('等待 3D 静图确认')).toBeTruthy()
    expect(within(queueTable).getByText('未批准')).toBeTruthy()
    expect(screen.getByText(/待确认任务 1 个/)).toBeTruthy()
    expect(screen.getByText(/预算已用 0\/4 步/)).toBeTruthy()
    expect(screen.queryByRole('table', { name: '副作用记录' })).toBeNull()

    click('执行下一步')
    await waitFor(() => { expect(screen.getByRole('table', { name: '委托队列任务' })).toBeTruthy() })
    expect(within(queueTable).getByText('等待 3D 静图确认')).toBeTruthy()
    expect(screen.getByText(/预算已用 0\/4 步/)).toBeTruthy()

    click('批准 3D 静图')
    await screen.findByText('已批准 3D 静图定妆，任务回到队列。')
    expect(within(queueTable).getByText('已批准')).toBeTruthy()
    expect(within(queueTable).getByText('排队中')).toBeTruthy()

    click('执行下一步')
    await waitFor(() => { expect(within(queueTable).getByText('1/2')).toBeTruthy() })
    expect(screen.getByText('已推进一个步骤并记录副作用。')).toBeTruthy()
    expect(screen.getByText(/预算已用 1\/4 步 · 20\/300 秒 · GPU 18\/240 秒/)).toBeTruthy()
    expect(screen.getByRole('table', { name: '副作用记录' })).toBeTruthy()

    click('执行下一步')
    await waitFor(() => { expect(within(queueTable).getByText('已完成')).toBeTruthy() })
    expect(within(queueTable).getByText('2/2')).toBeTruthy()
    expect(screen.getByText(/预算已用 2\/4 步 · 65\/300 秒 · GPU 30\/240 秒/)).toBeTruthy()
    const logTable = screen.getByRole('table', { name: '副作用记录' })
    expect(within(logTable).getAllByRole('row')).toHaveLength(3)
    expect(within(logTable).getAllByText('event-001')).toHaveLength(2)
    expect(screen.getByText(/副作用记录 2 条/)).toBeTruthy()
  })

  it('stops at budget exhaustion before executing a step with zero new side effects and rejects further enqueue', async () => {
    render(<DelegatedCycleDesk scope="budget" title="湖畔拍摄课" />)
    fill('委托步骤 JSON', JSON.stringify(plainSteps))
    fill('预算最大步骤', '1')
    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)

    fill('事件标识', 'event-a')
    click('入队事件')
    await screen.findByText('已入队事件：event-a。')
    click('执行下一步')
    await screen.findByText('已推进一个步骤并记录副作用。')
    expect(screen.getByText(/预算已用 1\/1 步/)).toBeTruthy()

    click('执行下一步')
    await screen.findByText('预算已耗尽：已停机，未新增副作用记录。')
    expect(screen.getAllByText('预算已耗尽').length).toBeGreaterThan(0)
    expect(screen.getByText('停机原因：预算已耗尽')).toBeTruthy()
    const logTable = screen.getByRole('table', { name: '副作用记录' })
    expect(within(logTable).getAllByRole('row')).toHaveLength(2)

    fill('事件标识', 'event-b')
    click('入队事件')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('预算已耗尽') })
    expect(within(screen.getByRole('table', { name: '副作用记录' })).getAllByRole('row')).toHaveLength(2)
    click('暂停委托')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('预算已耗尽') })
    click('继续委托')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('预算已耗尽') })
  })
})

describe('M46 queue failures, retries, takeover and tombstones', () => {
  it('counts simulated failures up to maxRetries and keeps pause, takeover and rejected ticks zero-side-effect', async () => {
    render(<DelegatedCycleDesk scope="fail" title="湖畔拍摄课" />)
    fill('委托步骤 JSON', JSON.stringify([{ id: 'render', label: '渲染', durationSec: 10, gpuSec: 5 }]))
    fill('预算最大重试次数', '2')
    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)

    fill('事件标识', 'event-f')
    click('入队事件')
    await screen.findByText('已入队事件：event-f。')
    const queueTable = screen.getByRole('table', { name: '委托队列任务' })

    click('模拟失败执行')
    await screen.findByText('模拟执行失败：已按重试上限记录，未新增副作用。')
    expect(within(queueTable).getByText('失败可重试')).toBeTruthy()
    expect(screen.queryByRole('table', { name: '副作用记录' })).toBeNull()

    click('重试失败项')
    await screen.findByText('已将失败或中断任务放回队列。')
    expect(within(queueTable).getByText('排队中')).toBeTruthy()

    click('模拟失败执行')
    await waitFor(() => { expect(within(queueTable).getByText('失败已达上限')).toBeTruthy() })
    expect(within(queueTable).getByText('失败已达上限')).toBeTruthy()
    click('重试失败项')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('重试上限') })
    expect(screen.queryByRole('table', { name: '副作用记录' })).toBeNull()

    fill('事件标识', 'event-g')
    click('入队事件')
    await screen.findByText('已入队事件：event-g。')
    click('执行下一步')
    await waitFor(() => { expect(screen.getByText(/副作用记录 1 条/)).toBeTruthy() })
    expect(within(queueTable).getByText('已完成')).toBeTruthy()

    click('暂停委托')
    await screen.findByText('已暂停持续委托计划。')
    click('执行下一步')
    await screen.findByText('当前计划不在运行状态，未执行步骤。')
    expect(screen.getByText(/副作用记录 1 条/)).toBeTruthy()

    click('继续委托')
    await screen.findByText('已继续持续委托计划。')
    click('人工接管')
    await screen.findByText('已人工接管，自动执行已停止。')
    click('执行下一步')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('人工接管') })
    click('取消委托')
    await screen.findByText('已取消委托并建立永久墓碑。')
    expect(screen.getByText(/永久墓碑：已取消/)).toBeTruthy()
    expect(screen.getByText(/副作用记录 1 条/)).toBeTruthy()
  })

  it('establishes a permanent tombstone on cancel and revoke-consent with zero new side effects', async () => {
    render(<DelegatedCycleDesk scope="cancel" title="湖畔拍摄课" />)
    fill('委托步骤 JSON', JSON.stringify(plainSteps))
    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)

    fill('事件标识', 'event-c')
    click('入队事件')
    await screen.findByText('已入队事件：event-c。')
    click('执行下一步')
    await screen.findByText('已推进一个步骤并记录副作用。')
    const logRows = () => within(screen.getByRole('table', { name: '副作用记录' })).getAllByRole('row').length
    expect(logRows()).toBe(2)

    click('取消委托')
    await screen.findByText('已取消委托并建立永久墓碑。')
    expect(screen.getAllByText('已取消（永久墓碑）').length).toBeGreaterThan(0)
    expect(screen.getByText(/永久墓碑：已取消/)).toBeTruthy()

    fill('事件标识', 'event-d')
    click('入队事件')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('取消') })
    click('执行下一步')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('取消') })
    click('重试失败项')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('取消') })
    click('批准 3D 静图')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('取消') })
    click('恢复中断任务')
    await screen.findByText('没有需要恢复的中断任务。')
    expect(logRows()).toBe(2)
    expect(screen.getByText(/去重键 1 个/)).toBeTruthy()

    cleanup()
    localStorage.clear()
    render(<DelegatedCycleDesk scope="revoke" title="湖畔拍摄课" />)
    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)
    click('撤销授权')
    await screen.findByText('已撤销授权并建立永久墓碑。')
    expect(screen.getAllByText('已撤销授权（永久墓碑）').length).toBeGreaterThan(0)
    fill('事件标识', 'event-v')
    click('入队事件')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('撤销授权') })
    click('执行下一步')
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('撤销授权') })
  })
})

describe('M46 per-account memory control', () => {
  it('isolates rules strictly by platform and account, rejects private text and persists across remount', () => {
    const view = render(<DelegatedCycleDesk scope="memory" title="湖畔拍摄课" />)
    fill('记忆平台', '小红书')
    fill('记忆账号', 'default')
    fill('记忆类别', 'stance')
    fill('记忆文本', '保持克制语气')
    click('新增记忆规则')
    expect(screen.getByText('已新增按账号记忆规则。')).toBeTruthy()
    expect(screen.getByText('小红书 · default 生效记忆（1 条）')).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/保持克制语气/)).toBeTruthy()

    fill('记忆账号', 'brand')
    fill('记忆类别', 'language')
    fill('记忆文本', '品牌需简短句')
    click('新增记忆规则')
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/品牌需简短句/)).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).queryByText(/保持克制语气/)).toBeNull()

    fill('记忆账号', 'default')
    fill('记忆类别', 'visual')
    fill('记忆文本', '竖屏大字幕')
    click('新增记忆规则')
    fill('记忆平台', '抖音')
    expect(screen.getByText('该账号暂无生效记忆。')).toBeTruthy()
    fill('记忆平台', '小红书')
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/竖屏大字幕/)).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/保持克制语气/)).toBeTruthy()

    for (const secret of ['sk-abcdef123456', '联系 a@b.co', '手机 13800138000']) {
      fill('记忆文本', secret)
      click('新增记忆规则')
      expect(screen.getByRole('alert').textContent).toContain('私密信息')
    }
    const rulesList = screen.getByLabelText('当前账号记忆规则')
    expect(within(rulesList).getAllByRole('listitem')).toHaveLength(2)
    const firstId = within(rulesList).getAllByRole('listitem')[0]!.getAttribute('data-rule') ?? ''

    fireEvent.click(screen.getByRole('button', { name: '纠正记忆 ' + firstId }))
    fill('修正记忆文本', '改为平实语气')
    click('保存记忆纠正')
    expect(screen.getByText('已纠正记忆规则。')).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/改为平实语气/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '停用记忆 ' + firstId }))
    expect(screen.getByText('已停用记忆规则。')).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).queryByText(/改为平实语气/)).toBeNull()
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/竖屏大字幕/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '恢复记忆 ' + firstId }))
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/改为平实语气/)).toBeTruthy()

    const secondId = within(screen.getByLabelText('当前账号记忆规则')).getAllByRole('listitem')[1]!.getAttribute('data-rule') ?? ''
    fireEvent.click(screen.getByRole('button', { name: '删除记忆 ' + secondId }))
    expect(screen.getByText('已删除记忆规则。')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '删除记忆 ' + secondId })).toBeNull()
    expect(within(screen.getByLabelText('当前账号生效记忆')).queryByText(/竖屏大字幕/)).toBeNull()

    const saved = localStorage.getItem('alca.cycle.1.memory') ?? ''
    expect(saved).toContain('改为平实语气')
    expect(saved).toContain('品牌需简短句')
    expect(saved).not.toContain('sk-abcdef123456')
    expect(saved).not.toContain('a@b.co')
    expect(saved).not.toContain('13800138000')

    view.unmount()
    render(<DelegatedCycleDesk scope="memory" title="湖畔拍摄课" />)
    expect(screen.getByText('小红书 · default 生效记忆（1 条）')).toBeTruthy()
    expect(within(screen.getByLabelText('当前账号生效记忆')).getByText(/改为平实语气/)).toBeTruthy()
  })
})

describe('M46 authorized feedback import and review', () => {
  it('requires consent and registered refs, marks views-only comprehension unknown, separates inferences and revokes batches', async () => {
    render(<DelegatedCycleDesk scope="feedback" title="湖畔拍摄课" />)
    expect(screen.getByText('隔离样本仅证明流程，不能替代真实反馈。')).toBeTruthy()
    expect(screen.getByText('暂无授权反馈观测。')).toBeTruthy()
    expect(screen.getByLabelText('选择反馈 JSON')).toHaveProperty('disabled', true)

    click('登记作品版本引用')
    expect(screen.getByText('已登记作品版本引用：小红书 · post-1。')).toBeTruthy()
    expect(within(screen.getByLabelText('已登记作品版本引用')).getByText(/小红书 · default · work-lake v1 · 帖子 post-1/)).toBeTruthy()

    fill('引用平台', '抖音')
    fill('引用帖子标识', 'post-2')
    fill('引用版本号', '2')
    click('登记作品版本引用')
    expect(screen.getByText('已登记作品版本引用：抖音 · post-2。')).toBeTruthy()

    fireEvent.click(screen.getByLabelText('我有权使用这份反馈'))
    expect(screen.getByLabelText('选择反馈 JSON')).toHaveProperty('disabled', false)

    uploadFeedback(feedbackPayload([
      { platform: '小红书', accountId: 'default', workId: 'work-lake', version: 9, postId: 'post-1', views: 10 },
    ]))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('未匹配到已登记') })

    uploadFeedback(feedbackPayload([
      { platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1', views: 1200, attempts: 0, successes: 0 },
    ]))
    await screen.findByText('已导入 1 条授权反馈。')
    let obsTable = screen.getByRole('table', { name: '反馈观察' })
    expect(within(obsTable).getAllByRole('row')).toHaveLength(2)
    expect(within(obsTable).getByText('1200')).toBeTruthy()
    expect(within(obsTable).getByText('0/0')).toBeTruthy()
    expect(within(obsTable).getByText(/未知 · 仅凭播放量无法判断受众理解程度，结论为未知。/)).toBeTruthy()
    expect(screen.getByText(/暂无可支持的推断：仅有播放量无法支持因果推断，理解程度保持未知。/)).toBeTruthy()
    expect(screen.getByText('隔离样本仅证明流程，不能替代真实反馈。')).toBeTruthy()
    expect(within(screen.getByLabelText('已导入反馈批次')).getByText(/隔离样本/)).toBeTruthy()

    uploadFeedback(feedbackPayload([
      { platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1', views: 9999, attempts: 0, successes: 0 },
    ]))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toContain('冲突') })

    uploadFeedback(feedbackPayload([
      { platform: '小红书', accountId: 'default', workId: 'work-lake', version: 1, postId: 'post-1', views: 1200, attempts: 0, successes: 0 },
    ]))
    await screen.findByText('记录已存在，未重复导入。')

    uploadFeedback(feedbackPayload([
      { platform: '抖音', accountId: 'default', workId: 'work-lake', version: 2, postId: 'post-2', views: 800, attempts: 4, successes: 3 },
    ], { isolatedSample: false }))
    await screen.findByText('已导入 1 条授权反馈。')
    obsTable = screen.getByRole('table', { name: '反馈观察' })
    expect(within(obsTable).getAllByRole('row')).toHaveLength(3)
    expect(within(obsTable).getByText('3/4')).toBeTruthy()
    expect(within(obsTable).getByText('75%')).toBeTruthy()
    expect(within(obsTable).getByText(/已测量 · 有 4 次理解尝试记录/)).toBeTruthy()
    expect(within(obsTable).getByText(/未知 · 仅凭播放量无法判断受众理解程度，结论为未知。/)).toBeTruthy()

    const inferenceList = screen.getByLabelText('反馈推断')
    expect(within(inferenceList).getByText(/下轮选题建议：/)).toBeTruthy()
    expect(within(inferenceList).getByText(/依据观察：obs-2/)).toBeTruthy()
    expect(within(inferenceList).getByText(/推断待验证，不代表因果结论/)).toBeTruthy()
    const batches = screen.getByLabelText('已导入反馈批次')
    expect(within(batches).getAllByRole('listitem')).toHaveLength(2)
    expect(within(batches).getByText(/隔离样本/)).toBeTruthy()
    expect(within(batches).getByText(/真实授权样本/)).toBeTruthy()

    const secondBatch = within(batches).getAllByRole('listitem')[1]!
    const batchId = secondBatch.getAttribute('data-batch') ?? ''
    fireEvent.click(within(secondBatch).getByRole('button', { name: '撤回整批反馈 ' + batchId }))
    expect(screen.getByText(/已整批撤回该批次反馈/)).toBeTruthy()
    expect(within(screen.getByRole('table', { name: '反馈观察' })).getAllByRole('row')).toHaveLength(2)
    expect(screen.queryByLabelText('反馈推断')).toBeNull()
    expect(screen.getByText(/暂无可支持的推断/)).toBeTruthy()
    expect(within(screen.getByLabelText('已登记作品版本引用')).getAllByRole('listitem')).toHaveLength(2)
    expect(within(screen.getByLabelText('已导入反馈批次')).getAllByRole('listitem')).toHaveLength(1)
  })
})

describe('M46 persisted desktop queue bridge', () => {
  it('routes queue operations through window.alcaEvent.cycleQueue and restores state across remount', async () => {
    bridge.cycleQueueAvailable.mockImplementation(() => true)
    const first = render(<DelegatedCycleDesk scope="persist" title="湖畔拍摄课" />)
    expect(await screen.findByText('持久化队列（userData/cycle-queues）')).toBeTruthy()
    await waitFor(() => { expect(bridge.cycleQueue).toHaveBeenCalled() })
    expect(bridge.cycleQueue.mock.calls.some(call => call[0] === 'persist' && JSON.stringify(call[1]) === JSON.stringify({ op: 'status' }))).toBe(true)

    click('保存委托计划')
    await screen.findByText(/已保存持续委托计划/)
    expect(bridge.cycleQueue).toHaveBeenCalledWith('persist', expect.objectContaining({ op: 'configure' }))
    expect(persistentStores.get('persist')?.plan?.planId).toBe('plan-main')

    fill('事件标识', 'event-p')
    click('入队事件')
    await screen.findByText('已入队事件：event-p。')
    expect(bridge.cycleQueue).toHaveBeenCalledWith('persist', { op: 'enqueue', eventKey: 'event-p' })
    expect(persistentStores.get('persist')?.items[0]?.status).toBe('queued')

    click('执行下一步')
    await screen.findByText('遇到 3D 静图停点：等待人工批准后才能继续推进。')
    expect(persistentStores.get('persist')?.items[0]?.status).toBe('awaiting_hero_gate')
    first.unmount()

    render(<DelegatedCycleDesk scope="persist" title="湖畔拍摄课" />)
    await waitFor(() => {
      expect(within(screen.getByRole('table', { name: '委托队列任务' })).getByText('event-p')).toBeTruthy()
    })
    expect(within(screen.getByRole('table', { name: '委托队列任务' })).getByText('等待 3D 静图确认')).toBeTruthy()
    expect(screen.queryByText('内存回退队列（未连接桌面持久化）')).toBeNull()
  })
})

describe('M46 desk layout rules', () => {
  it('has no second sticky header, uses break-word tables and fits 360px and 920px containers', () => {
    const cssPath = [
      resolve(process.cwd(), 'packages/client/ui-layout/src/client/DelegatedCycleDesk.module.css'),
      resolve(process.cwd(), 'src/client/DelegatedCycleDesk.module.css'),
    ].find(existsSync)
    expect(cssPath).toBeTruthy()
    const cssText = readFileSync(cssPath!, 'utf8')
    expect(cssText).not.toContain('sticky')
    expect(cssText).not.toContain('break-all')
    expect(cssText).toContain('overflow-wrap: break-word')
    for (const width of [360, 920]) {
      const view = render(<div style={{ width: `${String(width)}px` }}>
        <DelegatedCycleDesk scope={'width-' + String(width)} title="湖畔拍摄课" />
      </div>)
      const root = screen.getByRole('region', { name: '持续委托制作台' })
      expect(root.style.width).toBe('')
      expect(root.style.minWidth).toBe('')
      expect(root.getAttribute('style')).toBeNull()
      expect(root.querySelectorAll('header')).toHaveLength(1)
      for (const name of ['持续委托计划与预算停点', '按账号记忆控制', '授权反馈导入与复盘', '后台委托队列']) {
        expect(screen.getByRole('region', { name })).toBeTruthy()
      }
      for (const label of [
        '委托计划标识', '委托计划名称', '委托目标', '委托频率', '素材范围', '委托账号清单', '委托步骤 JSON',
        '预算最大步骤', '预算最大时长 秒', '预算最大 GPU 秒', '预算最大重试次数', '停止条件',
        '记忆平台', '记忆账号', '记忆类别', '记忆文本',
        '引用平台', '引用账号', '引用作品标识', '引用版本号', '引用帖子标识', '选择反馈 JSON',
        '事件标识',
      ]) {
        expect(screen.getByLabelText(label)).toBeTruthy()
      }
      for (const name of [
        '保存委托计划', '暂停委托', '继续委托', '人工接管', '取消委托', '撤销授权',
        '新增记忆规则', '登记作品版本引用',
        '入队事件', '执行下一步', '模拟失败执行', '批准 3D 静图', '重试失败项', '恢复中断任务', '刷新队列状态',
      ]) {
        expect(screen.getByRole('button', { name })).toBeTruthy()
      }
      view.unmount()
    }
  })
})
