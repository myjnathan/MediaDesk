// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import { ProHandoffDesk } from '../src/client/ProHandoffDesk.tsx'
import type { Cue } from '../src/client/event-plan.ts'

type RenderEditSpec = {
  title?: string
  aspect: string
  burnSubtitles: boolean
  clips: { file: File; start: number; end: number; subtitle?: string }[]
}
type BlenderSpecArg = {
  aspect: string
  engine?: string
  transparentBg?: boolean
  cameraYawDeg?: number
  cameraDistance?: number
  title?: string
  heroApproved?: boolean
  frames?: number
}
type CodeSpecArg = {
  aspect: string
  layers: { id: string }[]
  plate: { file: File }
  headline?: { text: string; position?: string }
  heroPng?: { bytes: Uint8Array } | { file: File | { ticket: string; scope: string } }
  foreground?: { file: File; keyColor?: string }
}

const bridge = vi.hoisted(() => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
  const MP4 = new Uint8Array([0, 0, 0, 32, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
  const frustum = (clipped: boolean) => clipped
    ? { minX: -0.05, maxX: 0.99, minY: -0.2, maxY: 1.2, minZ: 1, maxZ: 2, clipped: true, inFrustum: false, safeMargin: 0.04 }
    : { minX: 0.2, maxX: 0.8, minY: 0.15, maxY: 0.85, minZ: 8, maxZ: 11, clipped: false, inFrustum: true, safeMargin: 0.04 }
  const envResult = () => ({
    platform: 'darwin',
    apps: [
      { name: '剪映专业版', installed: false },
      { name: 'CapCut', installed: false },
      { name: 'Adobe Photoshop', installed: false },
      { name: 'Final Cut Pro', installed: false },
      { name: 'DaVinci Resolve', installed: false },
      { name: 'Adobe Premiere Pro', installed: false },
      { name: '预览', installed: true, path: '/System/Applications/Preview.app' },
      { name: 'QuickTime Player', installed: true, path: '/System/Applications/QuickTime Player.app' },
      { name: 'Blender', installed: true, path: '/Applications/Blender.app/Contents/MacOS/Blender' },
    ],
    tools: [
      { name: 'ffmpeg', installed: true, path: '/opt/homebrew/bin/ffmpeg', version: '7.1.1' },
      { name: 'ffprobe', installed: true, version: '7.1.1' },
      { name: 'whisperkit-cli', installed: false },
      { name: 'hyperframes', installed: false },
      { name: 'reelcue', installed: false },
    ],
    blender: {
      installed: true, path: '/Applications/Blender.app/Contents/MacOS/Blender', version: '5.3.1',
      metalDevices: ['Apple M3 (GPU - 10 cores)'], metalAvailable: true, cyclesAvailable: true,
      eeveeEngine: 'BLENDER_EEVEE', eeveeAvailable: true,
    },
    licenses: [],
    cjkFont: '/System/Library/Fonts/Hiragino Sans GB.ttc',
    handoff: {
      jianyingInstalled: false, photoshopInstalled: false, t042Blocked: true,
      t042Message: '剪映专业版或 Adobe Photoshop 未安装；M35.1 T042 实机摄影链路仍处于阻塞状态，不伪造连接成功。',
    },
    blocked: true,
    elapsedMs: 1200,
  })
  const heroResult = (clipped: boolean, device = 'CYCLES_METAL') => ({
    heroPng: PNG,
    blendBytes: new Uint8Array([0x42, 0x4c, 0x45, 0x4e, 0x44, 1, 2, 3]),
    blenderVersion: '5.3.1',
    renderDevice: device,
    frustum: frustum(clipped),
    elapsedMs: 2500,
    textMode: 'geometric_badge',
  })
  const renderEditResult = (spec: RenderEditSpec) => {
    const portrait = spec.aspect === '9:16'
    return {
      video: MP4,
      srt: '1\n00:00:00,000 --> 00:00:02,000\n开场白',
      fcpxml: '<fcpxml version="1.11"></fcpxml>',
      probe: {
        duration: 2, audio: true, video: true,
        width: portrait ? 720 : 1280, height: portrait ? 1280 : 720, aspect: spec.aspect,
      },
      elapsedMs: 350,
    }
  }
  const sequenceResult = (spec: BlenderSpecArg) => ({
    video: MP4, frames: spec.frames ?? 8, fps: 12, renderDevice: 'CYCLES_METAL',
    blenderVersion: '5.3.1', elapsedMs: 6000, frustum: frustum(false),
  })
  const codeResult = (spec: CodeSpecArg) => {
    const portrait = spec.aspect === '9:16'
    return {
      video: MP4,
      lint: {
        ok: true, layers: spec.layers.length, allowedAnimations: ['transform', 'opacity'],
        errors: [], checks: [{ id: 'layers_limit', ok: true, message: '层数 ≤ 6' }],
      },
      probe: {
        duration: 4, audio: true, video: true,
        width: portrait ? 720 : 1280, height: portrait ? 1280 : 720, aspect: spec.aspect,
      },
    }
  }
  return {
    PNG, MP4, envResult, heroResult, renderEditResult, sequenceResult, codeResult,
    inspect: vi.fn(async () => ({ duration: 20, audio: true, video: true, silences: [] })),
    transcribe: vi.fn(async () => ''),
    render: vi.fn(async () => ({ name: '采访.wav', url: 'blob:render' })),
    scenes: vi.fn(async () => []),
    visual: vi.fn(async () => []),
    frame: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
    frameAvailable: vi.fn(() => false),
    align: vi.fn(async () => []),
    channels: vi.fn(async () => []),
    cancel: vi.fn(async () => true),
    proProbe: vi.fn(async (_requestId?: string) => envResult()),
    proRenderEdit: vi.fn(async (spec: RenderEditSpec, _requestId?: string) => renderEditResult(spec)),
    proBlenderHero: vi.fn(async (_spec: BlenderSpecArg, _requestId?: string) => heroResult(false)),
    proBlenderSeq: vi.fn(async (spec: BlenderSpecArg, _requestId?: string) => sequenceResult(spec)),
    proCodeVideo: vi.fn(async (spec: CodeSpecArg, _requestId?: string) => codeResult(spec)),
  }
})
vi.mock('../src/client/event-bridge.ts', () => bridge)

const cueA: Cue = { id: 'c1', source: 'clipA.mp4', start: 0, end: 2, text: '开场白', speaker: '主持人' }
const cueB: Cue = { id: 'c2', source: 'clipB.mp4', start: 1, end: 2.5, text: '第二部分', speaker: '摄影师' }
const cueC: Cue = { id: 'c3', source: 'clipC.mp4', start: 0, end: 1.2, text: '新片段 C', speaker: '主持人' }

function setup(scope = 'lake') {
  const fileA = new File(['a'], 'clipA.mp4', { type: 'video/mp4' })
  const fileB = new File(['b'], 'clipB.mp4', { type: 'video/mp4' })
  const fileC = new File(['c'], 'clipC.mp4', { type: 'video/mp4' })
  const links = new Map([
    ['clipA.mp4', { file: fileA, url: 'blob:a' }],
    ['clipB.mp4', { file: fileB, url: 'blob:b' }],
    ['clipC.mp4', { file: fileC, url: 'blob:c' }],
  ])
  const sources = [
    { name: 'clipA.mp4', cues: [cueA] },
    { name: 'clipB.mp4', cues: [cueB] },
    { name: 'clipC.mp4', cues: [cueC] },
  ]
  const onJump = vi.fn()
  const onDraft = vi.fn(async () => undefined)
  const props = { scope, title: '湖畔拍摄课', sources, links, cuts: [cueA, cueB], onJump, onDraft }
  return { props, onJump, onDraft }
}

let created = 0
const revoke = vi.fn()
const anchorClick = vi.fn()

function resetBridge() {
  bridge.proProbe.mockImplementation(async () => bridge.envResult())
  bridge.proRenderEdit.mockImplementation(async (spec: RenderEditSpec) => bridge.renderEditResult(spec))
  bridge.proBlenderHero.mockImplementation(async () => bridge.heroResult(false))
  bridge.proBlenderSeq.mockImplementation(async (spec: BlenderSpecArg) => bridge.sequenceResult(spec))
  bridge.proCodeVideo.mockImplementation(async (spec: CodeSpecArg) => bridge.codeResult(spec))
  bridge.cancel.mockResolvedValue(true)
}

beforeEach(() => {
  created = 0
  URL.createObjectURL = vi.fn(() => 'blob:pro-' + String(++created))
  URL.revokeObjectURL = revoke
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(anchorClick)
  resetBridge()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('EventDesk exposes 专业续剪 as the third mode while keeping 粗剪与三端 as default', async () => {
  render(<EventDesk scope="mode" onClose={vi.fn()} onDraft={vi.fn()} />)
  expect(screen.getByRole('button', { name: '粗剪与三端' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByLabelText('添加素材')).toBeTruthy()
  click('专业续剪')
  expect(screen.getByRole('button', { name: '专业续剪' }).getAttribute('aria-pressed')).toBe('true')
  expect(await screen.findByRole('region', { name: '专业续剪制作台' })).toBeTruthy()
  expect(screen.queryByLabelText('添加素材')).toBeNull()
  expect(screen.getByText('feitangyuan/onetake (Cash-OneTake)')).toBeTruthy()
  click('粗剪与三端')
  expect(screen.getByLabelText('添加素材')).toBeTruthy()
})

it('probes the local environment and shows license audit with honest T042 blocking', async () => {
  const { props } = setup('probe')
  render(<ProHandoffDesk {...props} />)
  expect(screen.getByText('heygen-com/hyperframes')).toBeTruthy()
  expect(screen.getByText('Apache-2.0')).toBeTruthy()
  expect(screen.getAllByText('允许适配')).toHaveLength(4)
  expect(screen.getByText('feitangyuan/onetake (Cash-OneTake)')).toBeTruthy()
  expect(screen.getByText('PolyForm-Noncommercial-1.0.0')).toBeTruthy()
  expect(screen.getByText('严禁并入商业代码')).toBeTruthy()
  expect(screen.getByText(/仅限非商用；严禁拷贝或并入商业 Alca 代码/)).toBeTruthy()
  expect(screen.getByText('Muse Video 2.0 (云端数字人)')).toBeTruthy()
  expect(screen.getByText('仅限自有凭据（默认未配置）')).toBeTruthy()

  click('探测本机专业环境')
  await waitFor(() => { expect(bridge.proProbe).toHaveBeenCalled() })
  expect(bridge.proProbe.mock.calls[0]![0]).toEqual(expect.any(String))
  await screen.findByText(/M35\.1 T042 实机摄影链路仍处于阻塞状态/)
  expect(screen.getByText(/CYCLES METAL 可用（Apple M3 \(GPU - 10 cores\)）/)).toBeTruthy()
  expect(screen.getByText(/BLENDER_EEVEE 可用/)).toBeTruthy()
  const jianyingRow = screen.getByText('剪映专业版').closest('tr')!
  expect(jianyingRow.textContent).toContain('未安装')
  const photoshopRow = screen.getByText('Adobe Photoshop').closest('tr')!
  expect(photoshopRow.textContent).toContain('未安装')
  const blenderRow = screen.getByText('Blender').closest('tr')!
  expect(blenderRow.textContent).toContain('已安装（签名校验通过）')
  const ffmpegRow = screen.getByText('ffmpeg').closest('tr')!
  expect(ffmpegRow.textContent).toContain('7.1.1')
})

it('creates working copies, records hand edits and diffs, exports .alca-edit.json and re-imports external edits', async () => {
  const { props, onJump } = setup('copy')
  render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  expect(screen.getByText(/已创建工作副本/)).toBeTruthy()
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '开场白')
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '第二部分')
  expect(screen.getByText('暂无手改差异。')).toBeTruthy()

  const anchorsBefore = anchorClick.mock.calls.length
  click('导出 .alca-edit.json')
  await waitFor(() => { expect(anchorClick.mock.calls.length).toBeGreaterThan(anchorsBefore) })
  fireEvent.click(screen.getByRole('button', { name: '下载字幕 SRT' }))
  fireEvent.click(screen.getByRole('button', { name: '下载交换 FCPXML' }))
  await waitFor(() => { expect(anchorClick.mock.calls.length).toBeGreaterThan(anchorsBefore + 2) })

  fireEvent.click(screen.getByRole('button', { name: '跳播第 1 段' }))
  expect(onJump).toHaveBeenCalledWith('clipA.mp4', 0)
  fireEvent.change(screen.getByLabelText('片段 1 终点'), { target: { value: '1.5' } })
  fireEvent.change(screen.getByLabelText('片段 2 字幕'), { target: { value: '作者手改 B' } })
  const diffBlock = screen.getByText('手改差异').parentElement!
  expect(diffBlock.textContent).toContain('c1 · 终点：2 → 1.5')
  expect(diffBlock.textContent).toContain('c2 · 字幕：第二部分 → 作者手改 B')

  click('上移第 2 段')
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '作者手改 B')
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '开场白')
  expect(diffBlock.textContent).toContain('顺序：')
  click('下移第 1 段')
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '开场白')

  click('移除第 1 段')
  expect(screen.getByText(/已移除（不参与导出）/)).toBeTruthy()
  click('恢复第 1 段')
  expect(screen.queryByText(/已移除（不参与导出）/)).toBeNull()

  const externalText = JSON.stringify({
    format: 'alca-edit.json', version: 1, title: '外部改稿', aspect: '16:9', burnSubtitles: true,
    clips: [
      { id: 'c1', source: 'clipA.mp4', start: 0, end: 1.8, subtitle: '外部字幕一', removed: false },
      { id: 'c2', source: 'clipB.mp4', start: 1, end: 2.5, subtitle: '第二部分', removed: false },
    ],
  })
  const externalFile = Object.assign(new File([externalText], '外部.alca-edit.json', { type: 'application/json' }), {
    text: async () => externalText,
  })
  fireEvent.change(screen.getByLabelText('导入已改工作副本'), { target: { files: [externalFile] } })
  await screen.findByText('已导入外部修改的 .alca-edit.json 工作副本。')
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '外部字幕一')
  expect(screen.getByLabelText('片段 1 终点')).toHaveProperty('value', '1.8')

  const badFile = Object.assign(new File(['{bad'], '坏副本.json'), { text: async () => '{bad' })
  fireEvent.change(screen.getByLabelText('导入已改工作副本'), { target: { files: [badFile] } })
  await screen.findByText(/无法解析/)
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '外部字幕一')
})

it('applies non-conflicting AI continuation and appends a new clip', async () => {
  const { props } = setup('continue')
  render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  click('AI 续剪并比对')
  await screen.findByText(/AI 续剪已合入/)
  expect(screen.getByLabelText('片段 1 终点')).toHaveProperty('value', '1.75')
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '第二部分 （AI 续补）')
  expect(screen.getByLabelText('片段 3 字幕')).toHaveProperty('value', '新片段 C')
  expect(screen.queryByText(/续剪冲突裁决/)).toBeNull()
})

it('keeps dual candidates on conflicts and lets the author keep, adopt or undo', async () => {
  const { props } = setup('conflict')
  render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  fireEvent.change(screen.getByLabelText('片段 1 终点'), { target: { value: '1.2' } })
  fireEvent.change(screen.getByLabelText('片段 2 字幕'), { target: { value: '作者手改 B' } })
  click('AI 续剪并比对')
  await screen.findByText(/AI 续剪发现 2 处冲突/)
  expect(screen.getByText('作者手改：1.2')).toBeTruthy()
  expect(screen.getByText('AI 候选：1.75')).toBeTruthy()
  expect(screen.getByText('作者手改：作者手改 B')).toBeTruthy()
  expect(screen.getByText('AI 候选：第二部分 （AI 续补）')).toBeTruthy()
  expect(screen.getAllByText('待裁决')).toHaveLength(2)
  expect(screen.getByLabelText('片段 1 终点')).toHaveProperty('value', '1.2')
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '作者手改 B')
  expect(screen.getByLabelText('片段 3 字幕')).toHaveProperty('value', '新片段 C')
  expect(screen.getByText(/ai-3·顺序/)).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: '采纳 AI c1 end' }))
  expect(screen.getByLabelText('片段 1 终点')).toHaveProperty('value', '1.75')
  expect(screen.getByText('已采纳 AI')).toBeTruthy()
  expect(screen.getAllByText('待裁决')).toHaveLength(1)

  fireEvent.click(screen.getByRole('button', { name: '保留手改 c2 subtitle' }))
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '作者手改 B')
  expect(screen.getByText('已保留手改')).toBeTruthy()
  expect(screen.queryByText('待裁决')).toBeNull()

  click('AI 续剪并比对')
  await screen.findByText(/AI 续剪发现 1 处冲突/)
  expect(screen.getByText('待裁决')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '撤销 c2 subtitle' }))
  expect(screen.getByText('已撤销')).toBeTruthy()
  expect(screen.getByLabelText('片段 2 字幕')).toHaveProperty('value', '作者手改 B')
})

it('renders the timeline MP4 with aspect and hands the rendered movie to the Douyin draft', async () => {
  const { props, onDraft } = setup('render')
  render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  fireEvent.change(screen.getByLabelText('输出比例'), { target: { value: '9:16' } })
  click('导出续剪 MP4')
  await waitFor(() => { expect(bridge.proRenderEdit).toHaveBeenCalled() })
  const spec = bridge.proRenderEdit.mock.calls[0]![0]
  expect(spec.aspect).toBe('9:16')
  expect(spec.title).toBe('湖畔拍摄课')
  expect(spec.burnSubtitles).toBe(true)
  expect(spec.clips).toHaveLength(2)
  expect(spec.clips[0]?.file).toBeInstanceOf(File)
  expect(spec.clips[0]).toMatchObject({ start: 0, end: 2, subtitle: '开场白' })
  expect(spec.clips[1]?.file).toBeInstanceOf(File)
  expect(spec.clips[1]).toMatchObject({ start: 1, end: 2.5, subtitle: '第二部分' })
  expect(bridge.proRenderEdit.mock.calls[0]![1]).toEqual(expect.any(String))

  await screen.findByLabelText('续剪成片预览')
  expect(screen.getByLabelText('续剪成片预览').getAttribute('src')).toMatch(/^blob:/)
  expect(screen.getByText(/720×1280 · 2\.00 秒/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /下载 湖畔拍摄课\.mp4/ })).toBeTruthy()

  click('转入抖音草稿')
  await waitFor(() => {
    expect(onDraft).toHaveBeenCalledWith('抖音', '湖畔拍摄课', expect.stringContaining('专业续剪'), [],
      expect.objectContaining({ name: '湖畔拍摄课.mp4', type: 'video/mp4' }))
  })
})

it('cancels a long render with requestId, keeps edits and previous output, and revokes urls on unmount', async () => {
  const { props } = setup('cancel')
  const view = render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  fireEvent.change(screen.getByLabelText('片段 1 字幕'), { target: { value: '取消后保留' } })
  click('导出续剪 MP4')
  await screen.findByLabelText('续剪成片预览')

  let resolveRender: (value: ReturnType<typeof bridge.renderEditResult>) => void = () => {}
  bridge.proRenderEdit.mockReturnValueOnce(new Promise((resolve) => { resolveRender = resolve }))
  click('导出续剪 MP4')
  await screen.findByRole('button', { name: '取消' })
  click('取消')
  await screen.findByText('已取消当前操作，已保留现有编辑。')
  const requestId = bridge.proRenderEdit.mock.calls.at(-1)![1]
  expect(requestId).toEqual(expect.any(String))
  expect(bridge.cancel).toHaveBeenCalledWith(requestId)
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '取消后保留')
  expect(screen.getByLabelText('续剪成片预览')).toBeTruthy()
  resolveRender(bridge.renderEditResult({ aspect: '16:9', burnSubtitles: true, clips: [] }))
  await waitFor(() => { expect(screen.queryByRole('button', { name: '取消' })).toBeNull() })
  view.unmount()
  expect(revoke).toHaveBeenCalled()
})

it('renders the Blender hero with frustum verdict and unlocks the sequence only after gate approval', async () => {
  const { props } = setup('blender')
  render(<ProHandoffDesk {...props} />)
  expect(screen.getByRole('button', { name: '渲染短序列' })).toHaveProperty('disabled', true)
  click('渲染单帧定妆')
  await waitFor(() => { expect(bridge.proBlenderHero).toHaveBeenCalled() })
  expect(bridge.proBlenderHero.mock.calls[0]![0]).toMatchObject({
    aspect: '16:9', engine: 'cycles_metal', transparentBg: true, cameraYawDeg: 25, cameraDistance: 10, title: '湖畔拍摄课',
  })
  expect(bridge.proBlenderHero.mock.calls[0]![1]).toEqual(expect.any(String))
  await screen.findByAltText('单帧定妆预览')
  expect(screen.getByAltText('单帧定妆预览').getAttribute('src')).toMatch(/^blob:/)
  expect(screen.getByText(/CYCLES_METAL · Blender 5\.3\.1/)).toBeTruthy()
  expect(screen.getByText(/视锥安全/)).toBeTruthy()
  expect(screen.getByText(/几何铭牌/)).toBeTruthy()
  expect(screen.getByText(/视锥投影 X \[0\.200, 0\.800\]/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /下载 \.blend 检查点/ })).toBeTruthy()
  expect(screen.getByRole('link', { name: /下载定妆 PNG/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: '渲染短序列' })).toHaveProperty('disabled', true)
  expect(screen.getByLabelText('通过单帧定妆门禁')).toHaveProperty('disabled', false)

  fireEvent.click(screen.getByLabelText('通过单帧定妆门禁'))
  expect(screen.getByRole('button', { name: '渲染短序列' })).toHaveProperty('disabled', false)
  fireEvent.change(screen.getByLabelText('序列帧数'), { target: { value: '6' } })
  click('渲染短序列')
  await waitFor(() => { expect(bridge.proBlenderSeq).toHaveBeenCalled() })
  expect(bridge.proBlenderSeq.mock.calls[0]![0]).toMatchObject({
    aspect: '16:9', engine: 'cycles_metal', heroApproved: true, frames: 6,
  })
  expect(bridge.proBlenderSeq.mock.calls[0]![1]).toEqual(expect.any(String))
  await screen.findByLabelText('短序列预览')
  expect(screen.getByText(/6 帧 · 12 fps · CYCLES_METAL/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /下载短序列 MP4/ })).toBeTruthy()
})

it('blocks the Blender gate when the frustum reports clipping', async () => {
  bridge.proBlenderHero.mockResolvedValueOnce(bridge.heroResult(true))
  const { props } = setup('clipped')
  render(<ProHandoffDesk {...props} />)
  click('渲染单帧定妆')
  await screen.findByText(/视锥告警/)
  expect(screen.getByText(/主体出框，无法通过门禁/)).toBeTruthy()
  expect(screen.getByLabelText('通过单帧定妆门禁')).toHaveProperty('disabled', true)
  expect(screen.getByRole('button', { name: '渲染短序列' })).toHaveProperty('disabled', true)
})

it('rejects invalid code-video layers in live precheck and renders plate, CJK headline, hero PNG and green foreground', async () => {
  const { props } = setup('code')
  render(<ProHandoffDesk {...props} />)
  click('渲染单帧定妆')
  await screen.findByAltText('单帧定妆预览')

  const layersBox = screen.getByLabelText('层与动画预检清单') as HTMLTextAreaElement
  const initialLayers = layersBox.value
  expect(screen.getByText('预检通过')).toBeTruthy()
  expect(screen.getByRole('button', { name: '渲染三层代码剪辑' })).toHaveProperty('disabled', true)

  const plateFile = new File(['plate'], '底板.mp4', { type: 'video/mp4' })
  fireEvent.change(screen.getByLabelText('选择底板视频'), { target: { files: [plateFile] } })
  expect(screen.getByRole('button', { name: '渲染三层代码剪辑' })).toHaveProperty('disabled', false)

  fireEvent.change(layersBox, { target: { value: JSON.stringify([{ id: 'dup' }, { id: 'dup' }]) } })
  expect(screen.getByText('预检未通过')).toBeTruthy()
  expect(screen.getByText('代码剪辑存在重复的层或视频 ID：dup。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '渲染三层代码剪辑' })).toHaveProperty('disabled', true)

  fireEvent.change(layersBox, { target: { value: JSON.stringify([{ id: 'plate' }, { id: 'headline', animations: [{ property: 'top' }] }]) } })
  expect(screen.getByText('只允许对 transform 或 opacity 做动画，拒绝布局属性动画：top。')).toBeTruthy()

  fireEvent.change(layersBox, { target: { value: JSON.stringify([{ id: 'plate' }, { id: 'blur', blur: { fullScreen: true, dynamic: true } }]) } })
  expect(screen.getByText('拒绝未预渲的动态全屏模糊，请改用预渲染底板或静态模糊。')).toBeTruthy()

  fireEvent.change(layersBox, { target: { value: JSON.stringify(Array.from({ length: 7 }, (_, index) => ({ id: 'l' + String(index) }))) } })
  expect(screen.getByText('代码剪辑最多允许 6 层，当前 7 层。')).toBeTruthy()

  fireEvent.change(layersBox, { target: { value: '{bad' } })
  expect(screen.getByText('层清单不是有效 JSON。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '渲染三层代码剪辑' })).toHaveProperty('disabled', true)

  fireEvent.change(layersBox, { target: { value: initialLayers } })
  expect(screen.getByText('预检通过')).toBeTruthy()

  fireEvent.change(screen.getByLabelText('中文大字'), { target: { value: '中文标题：测试' } })
  fireEvent.change(screen.getByLabelText('大字位置'), { target: { value: 'bottom' } })
  fireEvent.click(screen.getByLabelText('叠加定妆 3D PNG'))
  const fgFile = new File(['fg'], '绿幕.mp4', { type: 'video/mp4' })
  fireEvent.change(screen.getByLabelText('选择绿幕前景'), { target: { files: [fgFile] } })

  click('渲染三层代码剪辑')
  await waitFor(() => { expect(bridge.proCodeVideo).toHaveBeenCalled() })
  const spec = bridge.proCodeVideo.mock.calls[0]![0]
  expect(spec.aspect).toBe('16:9')
  expect(spec.layers).toHaveLength(4)
  expect(spec.plate).toMatchObject({ file: plateFile })
  expect(spec.headline).toEqual({ text: '中文标题：测试', position: 'bottom' })
  expect(spec.heroPng && 'bytes' in spec.heroPng).toBe(true)
  const heroBytes = spec.heroPng && 'bytes' in spec.heroPng ? spec.heroPng.bytes : undefined
  expect([...(heroBytes ?? [])]).toEqual([...bridge.PNG])
  expect(spec.foreground).toMatchObject({ file: fgFile, keyColor: '#00ff00' })
  expect(bridge.proCodeVideo.mock.calls[0]![1]).toEqual(expect.any(String))

  await screen.findByLabelText('代码剪辑预览')
  expect(screen.getByLabelText('代码剪辑预览').getAttribute('src')).toMatch(/^blob:/)
  expect(screen.getByText(/1280×720 · 4\.00 秒/)).toBeTruthy()
  expect(screen.getByRole('link', { name: /下载 代码剪辑\.mp4/ })).toBeTruthy()

  fireEvent.change(screen.getByLabelText('抠像颜色'), { target: { value: 'greenn' } })
  expect(screen.getByText('抠像颜色须为 #RRGGBB。')).toBeTruthy()
  expect(screen.getByRole('button', { name: '渲染三层代码剪辑' })).toHaveProperty('disabled', true)
})

it('persists lightweight state per scope without binaries and restores edits', () => {
  const { props } = setup('persist')
  const first = render(<ProHandoffDesk {...props} />)
  click('从选段创建工作副本')
  fireEvent.change(screen.getByLabelText('片段 1 字幕'), { target: { value: '作者持久字幕' } })
  fireEvent.change(screen.getByLabelText('中文大字'), { target: { value: '持久大字' } })
  fireEvent.change(screen.getByLabelText('Blender 引擎'), { target: { value: 'eevee' } })
  fireEvent.change(screen.getByLabelText('抠像颜色'), { target: { value: '#0000ff' } })
  fireEvent.change(screen.getByLabelText('相机距离'), { target: { value: '7.5' } })

  const saved = localStorage.getItem('alca.pro.1.persist') ?? ''
  expect(saved).toContain('作者持久字幕')
  expect(saved).toContain('持久大字')
  expect(saved).toContain('#0000ff')
  expect(saved.length).toBeLessThan(12_000)
  expect(saved).not.toContain('iVBORw0KGgo')
  expect(saved).not.toContain('blob:')
  first.unmount()

  render(<ProHandoffDesk {...setup('other').props} />)
  expect(screen.queryByLabelText('片段 1 字幕')).toBeNull()
  expect(screen.getByLabelText('中文大字')).toHaveProperty('value', '')
  cleanup()

  render(<ProHandoffDesk {...setup('persist').props} />)
  expect(screen.getByLabelText('片段 1 字幕')).toHaveProperty('value', '作者持久字幕')
  expect(screen.getByLabelText('中文大字')).toHaveProperty('value', '持久大字')
  expect(screen.getByLabelText('Blender 引擎')).toHaveProperty('value', 'eevee')
  expect(screen.getByLabelText('抠像颜色')).toHaveProperty('value', '#0000ff')
  expect(screen.getByLabelText('相机距离')).toHaveProperty('value', '7.5')
  expect(screen.queryByLabelText('通过单帧定妆门禁')).toBeNull()
})

it('keeps pro controls usable at narrow 360px and wide 920px containers without fixed widths', () => {
  for (const width of [360, 920]) {
    const { props } = setup('width-' + String(width))
    const view = render(<div style={{ width: `${String(width)}px` }}><ProHandoffDesk {...props} /></div>)
    const root = screen.getByRole('region', { name: '专业续剪制作台' })
    expect(root.style.width).toBe('')
    expect(root.style.minWidth).toBe('')
    expect(root.getAttribute('style')).toBeNull()
    expect(within(root).getAllByRole('table')).toHaveLength(1)
    for (const label of ['输出比例', '烧录字幕', 'Blender 引擎', '透明背景 RGBA', '相机角度', '相机距离', '中文大字', '大字位置', '抠像颜色', '层与动画预检清单']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    for (const name of ['探测本机专业环境', '从选段创建工作副本', '渲染单帧定妆', '渲染三层代码剪辑']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    view.unmount()
  }
})
