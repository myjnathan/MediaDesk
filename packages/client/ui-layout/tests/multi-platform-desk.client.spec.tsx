// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import { MultiPlatformDesk } from '../src/client/MultiPlatformDesk.tsx'
import type { Cue } from '../src/client/event-plan.ts'
import type { MultiRenderSpec } from '../src/client/event-bridge.ts'

const bridge = vi.hoisted(() => {
  const MP4_HEAD = [0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]
  const hashOf = (rowId: string) => {
    let text = ''
    for (const char of rowId) text += char.charCodeAt(0).toString(16).padStart(4, '0')
    return (text + '0'.repeat(64)).slice(0, 64)
  }
  const variantResult = (spec: MultiRenderSpec) => {
    const variants = spec.rows.map((row) => {
      const portrait = row.aspect === '9:16'
      const video = new Uint8Array([...MP4_HEAD, ...Array.from(row.rowId).map(char => char.charCodeAt(0) & 0xff)])
      return {
        rowId: row.rowId,
        platform: row.platform,
        accountId: row.accountId,
        aspect: row.aspect,
        video,
        sha256: hashOf(row.rowId),
        probe: {
          width: portrait ? 720 : 1280,
          height: portrait ? 1280 : 720,
          videoDuration: spec.sourceClip.end - spec.sourceClip.start,
          audioDuration: spec.sourceClip.end - spec.sourceClip.start,
          hasAudio: true,
        },
        compositionVariables: {
          masterHash: spec.masterHash,
          rowId: row.rowId,
          platform: row.platform,
          accountId: row.accountId,
          aspect: row.aspect,
          variables: row.variables,
          burnOverlay: row.burnOverlay !== false,
        },
      }
    })
    return {
      variants,
      manifestJson: JSON.stringify({
        format: 'alca-variants-manifest.json', version: 1, masterHash: spec.masterHash,
        rows: variants.map(variant => ({ rowId: variant.rowId, sha256: variant.sha256 })),
      }),
      elapsedMs: 420,
    }
  }
  return {
    variantResult,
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
    multiRenderBatch: vi.fn(async (spec: MultiRenderSpec, _requestId?: string) => variantResult(spec)),
  }
})
vi.mock('../src/client/event-bridge.ts', () => bridge)

const cueA: Cue = { id: 'c1', source: 'clipA.mp4', start: 12, end: 20, text: '今天我们来到湖边，先看光线。', speaker: '主持人' }
const cueB: Cue = { id: 'c2', source: 'clipB.mp4', start: 70, end: 80, text: '留白让画面更安静。', speaker: '摄影师' }

function setup(scope = 'lake') {
  const fileA = new File(['a'], 'clipA.mp4', { type: 'video/mp4' })
  const fileB = new File(['b'], 'clipB.mp4', { type: 'video/mp4' })
  const links = new Map([
    ['clipA.mp4', { file: fileA, url: 'blob:a' }],
    ['clipB.mp4', { file: fileB, url: 'blob:b' }],
  ])
  const sources = [
    { name: 'clipA.mp4', media: { audio: true, video: true }, cues: [cueA] },
    { name: 'clipB.mp4', media: { audio: true, video: true }, cues: [cueB] },
  ]
  const cuts = [cueA, cueB]
  const onDraft = vi.fn(async () => undefined)
  const props = { scope, title: '湖畔拍摄课', sources, links, cuts, onDraft }
  return { props, onDraft, fileA, fileB }
}

let created = 0
const revoke = vi.fn()
const anchorClick = vi.fn()

function resetBridge() {
  bridge.multiRenderBatch.mockImplementation(async (spec: MultiRenderSpec) => bridge.variantResult(spec))
  bridge.cancel.mockResolvedValue(true)
}

beforeEach(() => {
  created = 0
  URL.createObjectURL = vi.fn(() => 'blob:multi-' + String(++created))
  URL.revokeObjectURL = revoke
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(anchorClick)
  resetBridge()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

function editionCard(label: string) {
  return screen.getByRole('region', { name: '派生稿 ' + label })
}

function prepareEdition(label: string, accountId = 'default') {
  const card = editionCard(label)
  fireEvent.change(within(card).getByLabelText('核对实际账号 ' + label), { target: { value: accountId } })
  fireEvent.click(within(card).getByRole('button', { name: /标记本地准备/ }))
}

function derive(label: string, platform: string, accountId = 'default', aspect = '16:9') {
  fireEvent.change(screen.getByLabelText('派生平台'), { target: { value: platform } })
  fireEvent.change(screen.getByLabelText('派生账号'), { target: { value: accountId } })
  fireEvent.change(screen.getByLabelText('派生画幅'), { target: { value: aspect } })
  click('派生独立稿件')
  return editionCard(label)
}

describe('M45 multi-platform desk wiring and EventDesk fourth mode', () => {
  it('exposes 多端交付 as the fourth EventDesk mode while keeping 粗剪与三端 as default', async () => {
    render(<EventDesk scope="mode" onClose={vi.fn()} onDraft={vi.fn()} />)
    expect(screen.getByRole('button', { name: '粗剪与三端' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: '广播节目' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '专业续剪' })).toBeTruthy()
    expect(screen.getByLabelText('添加素材')).toBeTruthy()
    click('多端交付')
    expect(screen.getByRole('button', { name: '多端交付' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByRole('region', { name: '多端交付制作台' })).toBeTruthy()
    expect(screen.queryByLabelText('添加素材')).toBeNull()
    for (const name of ['事实母版', '七端支持层级矩阵与多账号隔离', '独立派生稿与发布前准备', '参数化批量变体模板']) {
      expect(screen.getByRole('region', { name })).toBeTruthy()
    }
    click('粗剪与三端')
    expect(screen.getByLabelText('添加素材')).toBeTruthy()
  })

  it('freezes the fact master, renders the honest seven-platform matrix and isolates accounts', async () => {
    const { props } = setup('master')
    render(<MultiPlatformDesk {...props} />)
    const matrix = screen.getByRole('table', { name: '七端支持层级矩阵' })
    const rows = within(matrix).getAllByRole('row')
    expect(rows).toHaveLength(8)
    for (const row of rows.slice(1)) {
      const cells = within(row).getAllByRole('cell')
      expect(cells[0]!.textContent).toBeTruthy()
      expect(cells[1]!.textContent).toBe('是')
      expect(['是', '否（仅本机）']).toContain(cells[2]!.textContent)
      expect(cells[3]!.textContent).toBe('否（默认）')
      expect(cells[3]!.textContent).not.toBe('是')
      expect(cells[4]!.textContent).toBeTruthy()
    }
    const radioRow = within(matrix).getByText('广播').closest('tr')!
    expect(radioRow.textContent).toContain('否（仅本机）')
    expect(screen.getAllByText(/默认止于发布前，未执行真实上传与发布/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '更新母版' })).toHaveProperty('disabled', true)

    click('从当前选段冻结事实母版')
    expect(screen.getByText('已冻结事实母版 v1。')).toBeTruthy()
    const masterV1 = within(screen.getByRole('region', { name: '事实母版' })).getByText(/母版 v1 · /).textContent ?? ''
    expect(masterV1).toMatch(/母版 v1 · [0-9a-f]{64}/)
    const facts = screen.getByRole('table', { name: '事实母版原话与许可' })
    expect(within(facts).getByText('00:12–00:20')).toBeTruthy()
    expect(within(facts).getByText('主持人')).toBeTruthy()
    expect(within(facts).getByText('今天我们来到湖边，先看光线。')).toBeTruthy()
    expect(within(facts).getAllByText('本机授权素材')).toHaveLength(2)

    fireEvent.change(screen.getByLabelText('作者观点'), { target: { value: '第一观点\n第二观点' } })
    click('更新母版')
    expect(screen.getByText(/已更新母版到 v2/)).toBeTruthy()
    const masterV2 = within(screen.getByRole('region', { name: '事实母版' })).getByText(/母版 v2 · /).textContent ?? ''
    expect(masterV2).not.toBe(masterV1)
    expect(masterV2).toMatch(/母版 v2 · [0-9a-f]{64}/)

    fireEvent.change(screen.getByLabelText('新增账号平台'), { target: { value: '小红书' } })
    fireEvent.change(screen.getByLabelText('新账号标识'), { target: { value: 'brand' } })
    fireEvent.change(screen.getByLabelText('新账号名称'), { target: { value: '品牌号' } })
    click('添加账号')
    expect(screen.getByText(/小红书 · 品牌号（brand） · 有效/)).toBeTruthy()

    derive('小红书 default 16:9', '小红书', 'default')
    derive('小红书 brand 16:9', '小红书', 'brand')
    derive('抖音 default 16:9', '抖音', 'default')
    prepareEdition('小红书 default 16:9', 'default')
    prepareEdition('小红书 brand 16:9', 'brand')
    prepareEdition('抖音 default 16:9', 'default')
    expect(within(editionCard('小红书 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('小红书 brand 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '设为已过期 小红书 default' }))
    expect(within(editionCard('小红书 default 16:9')).getByText('已暂停（账号过期）')).toBeTruthy()
    expect(within(editionCard('小红书 brand 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(screen.getByText(/小红书 · 小红书 默认账号（default） · 已过期/)).toBeTruthy()
    expect(screen.getByText(/小红书 · 品牌号（brand） · 有效/)).toBeTruthy()
    expect(screen.getByText(/抖音 · 抖音 默认账号（default） · 有效/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '恢复为有效 小红书 default' }))
    expect(within(editionCard('小红书 default 16:9')).getByText('草稿')).toBeTruthy()
    expect(within(editionCard('小红书 brand 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(screen.getByText(/小红书 · 小红书 默认账号（default） · 有效/)).toBeTruthy()
  })
})

describe('M45 editions, local preparation, retry and draft handoff', () => {
  it('isolates edition edits, rejects mismatched accounts, enforces X limits and retries only affected items', async () => {
    const { props, onDraft } = setup('editions')
    render(<MultiPlatformDesk {...props} />)
    click('从当前选段冻结事实母版')
    fireEvent.change(screen.getByLabelText('新增账号平台'), { target: { value: '小红书' } })
    fireEvent.change(screen.getByLabelText('新账号标识'), { target: { value: 'brand' } })
    fireEvent.change(screen.getByLabelText('新账号名称'), { target: { value: '品牌号' } })
    click('添加账号')
    derive('小红书 default 16:9', '小红书', 'default')
    derive('抖音 default 16:9', '抖音', 'default')
    derive('X 英文 default 16:9', 'X 英文', 'default')
    prepareEdition('小红书 default 16:9', 'default')
    prepareEdition('抖音 default 16:9', 'default')
    prepareEdition('X 英文 default 16:9', 'default')
    const siblingBodyBefore = within(editionCard('抖音 default 16:9')).getByLabelText<HTMLTextAreaElement>('稿件正文 抖音 default 16:9').value

    const redCard = editionCard('小红书 default 16:9')
    fireEvent.change(within(redCard).getByLabelText('稿件正文 小红书 default 16:9'), { target: { value: '改过的正文' } })
    expect(within(editionCard('小红书 default 16:9')).getByText('待重试')).toBeTruthy()
    expect(within(editionCard('小红书 default 16:9')).getByText(/本端改稿，需重试/)).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByLabelText<HTMLTextAreaElement>('稿件正文 抖音 default 16:9').value).toBe(siblingBodyBefore)

    const redNow = editionCard('小红书 default 16:9')
    fireEvent.change(within(redNow).getByLabelText('核对实际账号 小红书 default 16:9'), { target: { value: 'brand' } })
    fireEvent.click(within(redNow).getByRole('button', { name: /标记本地准备/ }))
    expect(screen.getByRole('alert').textContent).toContain('account_mismatch')
    expect(within(editionCard('小红书 default 16:9')).getByText('待重试')).toBeTruthy()

    prepareEdition('小红书 default 16:9', 'default')
    expect(within(editionCard('小红书 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('小红书 default 16:9')).getByLabelText<HTMLTextAreaElement>('稿件正文 小红书 default 16:9').value).toBe('改过的正文')

    const xCard = editionCard('X 英文 default 16:9')
    fireEvent.change(within(xCard).getByLabelText('稿件正文 X 英文 default 16:9'), { target: { value: '长'.repeat(300) } })
    expect(within(editionCard('X 英文 default 16:9')).getByText(/\/ 280 码点/).textContent).toMatch(/3\d\d \/ 280 码点/)
    prepareEdition('X 英文 default 16:9', 'default')
    expect(screen.getByRole('alert').textContent).toContain('280')
    expect(within(editionCard('X 英文 default 16:9')).queryByText('已本地准备（未上传）')).toBeNull()
    fireEvent.change(within(editionCard('X 英文 default 16:9')).getByLabelText('稿件正文 X 英文 default 16:9'), { target: { value: 'short' } })
    fireEvent.change(within(editionCard('X 英文 default 16:9')).getByLabelText('稿件标题 X 英文 default 16:9'), { target: { value: 'Short' } })
    fireEvent.change(within(editionCard('X 英文 default 16:9')).getByLabelText('稿件话题 X 英文 default 16:9'), { target: { value: '#Live' } })
    prepareEdition('X 英文 default 16:9', 'default')
    expect(within(editionCard('X 英文 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()

    const redMedia = editionCard('小红书 default 16:9')
    fireEvent.click(within(redMedia).getByRole('button', { name: '上移 小红书 default 16:9 素材 2' }))
    expect(within(editionCard('小红书 default 16:9')).getByText('1. clipB.mp4')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('1. clipA.mp4')).toBeTruthy()
    expect(within(editionCard('小红书 default 16:9')).getByText('待重试')).toBeTruthy()

    click('仅重试受影响项')
    expect(screen.getByText(/已仅重试受影响项（1 项）/)).toBeTruthy()
    expect(within(editionCard('小红书 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(editionCard('抖音 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()

    fireEvent.change(within(editionCard('小红书 default 16:9')).getByLabelText('稿件正文 小红书 default 16:9'), { target: { value: '再次改稿' } })
    fireEvent.change(within(editionCard('小红书 default 16:9')).getByLabelText('核对实际账号 小红书 default 16:9'), { target: { value: '' } })
    click('仅重试受影响项')
    expect(screen.getByText('没有符合条件的受影响项可重试。')).toBeTruthy()
    expect(within(editionCard('小红书 default 16:9')).getByText('待重试')).toBeTruthy()
    fireEvent.change(within(editionCard('小红书 default 16:9')).getByLabelText('核对实际账号 小红书 default 16:9'), { target: { value: 'default' } })
    click('仅重试受影响项')
    expect(within(editionCard('小红书 default 16:9')).getByText('已本地准备（未上传）')).toBeTruthy()

    fireEvent.click(within(editionCard('小红书 default 16:9')).getByRole('button', { name: /转入创作台草稿/ }))
    await waitFor(() => {
      expect(onDraft).toHaveBeenCalledWith('小红书', expect.any(String), expect.stringContaining('再次改稿'), [])
    })

    derive('广播 default 16:9', '广播', 'default')
    prepareEdition('广播 default 16:9', 'default')
    const radioCard = editionCard('广播 default 16:9')
    expect(within(radioCard).getByText('已本地准备（未上传）')).toBeTruthy()
    expect(within(radioCard).queryByRole('button', { name: /转入创作台草稿/ })).toBeNull()
    const anchorsBefore = anchorClick.mock.calls.length
    fireEvent.click(within(radioCard).getByRole('button', { name: /下载本端稿件/ }))
    click('下载交付清单 JSON')
    await waitFor(() => { expect(anchorClick.mock.calls.length).toBeGreaterThan(anchorsBefore + 1) })
    expect(onDraft).not.toHaveBeenCalledWith('广播', expect.anything(), expect.anything(), expect.anything())
  })
})

describe('M45 parameterized variant template and rendering', () => {
  it('validates rows.json, shows path-free composition variables, renders 16:9/9:16 MP4 previews and cancels', async () => {
    const { props, fileA } = setup('variants')
    render(<MultiPlatformDesk {...props} />)
    click('从当前选段冻结事实母版')
    expect(screen.getByText('模板有效：2 行')).toBeTruthy()
    const snippet = screen.getByLabelText('data-composition-variables')
    expect(snippet.textContent).toContain('data-composition-variables="')
    expect(snippet.textContent).toContain('row-16x9')
    expect(snippet.textContent).toContain('row-9x16')
    expect(snippet.textContent).not.toContain('/Users/')
    expect(snippet.textContent).not.toContain('file://')
    expect(screen.getByRole('button', { name: '下载 data-composition-variables' })).toBeTruthy()

    const rowsBox = screen.getByLabelText('变体模板 rows.json') as HTMLTextAreaElement
    const validText = rowsBox.value
    const validRows = JSON.parse(validText) as { rowId?: string }[]
    const duplicate = JSON.stringify([validRows[0], validRows[0]])
    fireEvent.change(rowsBox, { target: { value: duplicate } })
    expect(screen.getByRole('alert').textContent).toContain('重复的 rowId')
    expect(screen.getByRole('button', { name: '渲染变体 MP4' })).toHaveProperty('disabled', true)
    fireEvent.change(rowsBox, { target: { value: '{bad' } })
    expect(screen.getByRole('alert').textContent).toContain('JSON')
    fireEvent.change(rowsBox, { target: { value: JSON.stringify([{
      rowId: 'x', platform: 'X 英文', accountId: 'default', aspect: '16:9',
      variables: { title: 'a'.repeat(200), badge: '', hook: 'b'.repeat(100), cta: '' },
    }]) } })
    expect(screen.getByRole('alert').textContent).toContain('280')

    const templateText = JSON.stringify([
      {
        rowId: 'row-16x9', platform: '小红书', accountId: 'default', aspect: '16:9',
        variables: { title: '湖畔现场', badge: '现场', hook: '听听他们怎么说', cta: '关注看完整记录' },
      },
      {
        rowId: 'row-9x16', platform: '抖音', accountId: 'default', aspect: '9:16',
        variables: { title: '竖屏开场', badge: '精选', hook: '先看这句原话', cta: '点开看完整版' },
      },
    ])
    const importFile = Object.assign(new File([templateText], 'rows.json', { type: 'application/json' }), {
      text: async () => templateText,
    })
    fireEvent.change(screen.getByLabelText('导入 rows.json'), { target: { files: [importFile] } })
    await screen.findByText('模板有效：2 行')
    expect(screen.getByText('已导入 rows.json 变体模板。')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('变体起点 秒'), { target: { value: '0.5' } })
    fireEvent.change(screen.getByLabelText('变体终点 秒'), { target: { value: '2.5' } })
    click('渲染变体 MP4')
    await waitFor(() => { expect(bridge.multiRenderBatch).toHaveBeenCalled() })
    const call = bridge.multiRenderBatch.mock.calls[0]!
    const spec = call[0]
    expect(spec.masterHash).toMatch(/^[0-9a-f]{64}$/)
    expect(spec.sourceClip.file).toBe(fileA)
    expect(spec.sourceClip.start).toBe(0.5)
    expect(spec.sourceClip.end).toBe(2.5)
    expect(spec.rows.map(row => row.aspect)).toEqual(['16:9', '9:16'])
    expect(spec.rows.map(row => row.platform)).toEqual(['小红书', '抖音'])
    expect(call[1]).toEqual(expect.any(String))

    const previewA = await screen.findByLabelText('变体预览 row-16x9')
    expect(previewA.getAttribute('src')).toMatch(/^blob:/)
    expect(screen.getByLabelText('变体预览 row-9x16').getAttribute('src')).toMatch(/^blob:/)
    expect(screen.getByText(/1280×720 · 2\.00 秒 · 音频 保留/)).toBeTruthy()
    expect(screen.getByText(/720×1280 · 2\.00 秒 · 音频 保留/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '下载 row-16x9.mp4' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '下载 row-9x16.mp4' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下载变体清单 JSON' })).toBeTruthy()

    await waitFor(() => { expect(screen.queryByRole('button', { name: '取消' })).toBeNull() })
    let resolveBatch: (value: ReturnType<typeof bridge.variantResult>) => void = () => {}
    bridge.multiRenderBatch.mockReturnValueOnce(new Promise((resolve) => { resolveBatch = resolve }))
    click('渲染变体 MP4')
    await screen.findByRole('button', { name: '取消' })
    click('取消')
    await screen.findByText('已取消当前操作，已保留现有编辑与成片。')
    const pendingRequest = bridge.multiRenderBatch.mock.calls.at(-1)![1]
    expect(bridge.cancel).toHaveBeenCalledWith(pendingRequest)
    expect(screen.getByLabelText('变体预览 row-16x9')).toBeTruthy()
    resolveBatch(bridge.variantResult({
      masterHash: 'a'.repeat(64),
      sourceClip: { file: fileA, start: 0, end: 1 },
      rows: [],
    }))
    await waitFor(() => { expect(screen.queryByRole('button', { name: '取消' })).toBeNull() })
  })

  it('persists lightweight state per scope without binaries and restores it', async () => {
    const first = render(<MultiPlatformDesk {...setup('persist').props} />)
    click('从当前选段冻结事实母版')
    derive('小红书 default 16:9', '小红书', 'default')
    const saved = localStorage.getItem('alca.multi.1.persist') ?? ''
    expect(saved).toContain('湖畔拍摄课')
    expect(saved).toContain('clipA.mp4')
    expect(saved.length).toBeLessThan(20_000)
    expect(saved).not.toContain('iVBORw0KGgo')
    expect(saved).not.toContain('blob:')
    expect(saved).not.toContain('QQ==')
    first.unmount()

    render(<MultiPlatformDesk {...setup('other').props} />)
    expect(within(screen.getByRole('region', { name: '事实母版' })).queryByText(/母版 v1 · /)).toBeNull()
    expect(screen.getByRole('button', { name: '更新母版' })).toHaveProperty('disabled', true)
    cleanup()
    render(<MultiPlatformDesk {...setup('persist').props} />)
    expect(screen.getAllByText(/母版 v1 · /).length).toBeGreaterThan(0)
    expect(editionCard('小红书 default 16:9')).toBeTruthy()
  })
})

describe('M45 desk layout rules', () => {
  it('has no second sticky header, uses break-word tables and fits 360px and 920px containers', () => {
    const cssPath = [
      resolve(process.cwd(), 'packages/client/ui-layout/src/client/MultiPlatformDesk.module.css'),
      resolve(process.cwd(), 'src/client/MultiPlatformDesk.module.css'),
    ].find(existsSync)
    expect(cssPath).toBeTruthy()
    const cssText = readFileSync(cssPath!, 'utf8')
    expect(cssText).not.toContain('sticky')
    expect(cssText).not.toContain('break-all')
    expect(cssText).toContain('overflow-wrap: break-word')
    for (const width of [360, 920]) {
      const { props } = setup('width-' + String(width))
      const view = render(<div style={{ width: `${String(width)}px` }}><MultiPlatformDesk {...props} /></div>)
      const root = screen.getByRole('region', { name: '多端交付制作台' })
      expect(root.style.width).toBe('')
      expect(root.style.minWidth).toBe('')
      expect(root.getAttribute('style')).toBeNull()
      expect(within(root).getAllByRole('table')).toHaveLength(1)
      for (const label of [
        '新增账号平台', '新账号标识', '新账号名称', '派生平台', '派生账号', '派生画幅',
        '变体模板 rows.json', '变体原片', '变体起点 秒', '变体终点 秒',
      ]) {
        expect(screen.getByLabelText(label)).toBeTruthy()
      }
      for (const name of ['从当前选段冻结事实母版', '添加账号', '派生独立稿件', '仅重试受影响项', '下载交付清单 JSON', '渲染变体 MP4']) {
        expect(screen.getByRole('button', { name })).toBeTruthy()
      }
      view.unmount()
    }
  })
})
