// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EventDesk } from '../src/client/EventDesk.tsx'
import { RadioDesk } from '../src/client/RadioDesk.tsx'
import { RADIO_DISCLAIMER, type RadioCue } from '../src/client/radio-plan.ts'

const PNG: Uint8Array<ArrayBuffer> = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const WAV: Uint8Array<ArrayBuffer> = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4])

type QcMetrics = {
  codec: string
  sampleRate: number
  channels: number
  bitsPerSample: number
  bitRate: number
  duration: number
  integratedLufs: number
  truePeakDbtp: number
  lra: number
  vocalClarityDb: number
  silent: boolean
  pumpingDetected: boolean
  pumpingEvents: number
}
type PreviewSpecArg = {
  direction: string
  durationSec?: number
  withVoice?: boolean
  cutPointsSec?: number[]
  voiceClip?: { file: File; start: number; end: number }
}
type MixSpecArg = {
  processing: string
  format: string
  clips?: unknown[]
  music?: { direction?: string }
  interviewTrack?: unknown
}

function qcFor(processing: string, format: string) {
  const mp3 = format === 'mp3'
  const raw = processing === 'raw'
  const metrics: QcMetrics = {
    codec: mp3 ? 'mp3' : 'pcm_s24le',
    sampleRate: 48000,
    channels: 2,
    bitsPerSample: mp3 ? 0 : 24,
    bitRate: mp3 ? 192000 : 1152000,
    duration: 9.5,
    integratedLufs: raw ? -22.0 : -14.1,
    truePeakDbtp: raw ? -3.2 : -1.6,
    lra: 3.2,
    vocalClarityDb: -8.2,
    silent: false,
    pumpingDetected: false,
    pumpingEvents: 0,
  }
  const passed = !raw
  return {
    metrics,
    checks: [
      { id: 'sample_rate', label: '采样率', ok: true, actual: '48000 Hz', expected: '48000 Hz', message: '采样率符合 48000 Hz' },
      { id: 'loudness', label: '集成响度', ok: passed, actual: `${metrics.integratedLufs} LUFS`, expected: '-14 ± 1.0 LUFS', message: passed ? '响度符合' : '响度偏离参考目标' },
      { id: 'true_peak', label: '真实峰值', ok: passesPeak(metrics.truePeakDbtp), actual: `${metrics.truePeakDbtp} dBTP`, expected: '≤ -1.0 dBTP', message: '峰值检查' },
    ],
    passed,
    warnings: raw ? ['响度偏离参考目标 -14 LUFS ± 1.0 LU'] : [],
    spectrumPng: PNG,
    disclaimer: RADIO_DISCLAIMER,
  }
}
function passesPeak(value: number) { return value <= -1 }

const bridge = vi.hoisted(() => ({
  inspect: vi.fn(async () => ({ duration: 20, audio: true, video: false, silences: [] })),
  transcribe: vi.fn(async () => ''),
  render: vi.fn(async () => ({ name: '采访.wav', url: 'blob:render' })),
  scenes: vi.fn(async () => []),
  visual: vi.fn(async () => []),
  frame: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9])),
  frameAvailable: vi.fn(() => false),
  align: vi.fn(async () => []),
  channels: vi.fn(async () => []),
  cancel: vi.fn(async () => true),
  radioQc: vi.fn(async () => qcFor('broadcast_ref', 'wav')),
  radioStyle: vi.fn(async () => ({
    lowRatio: 0.35, midRatio: 0.45, highRatio: 0.2, silenceRatio: 0.12, lra: 4.5,
    dynamicRange: 4.5, duration: 20, suggestedLabel: '温暖铺底',
    suggestions: ['低频偏多'], disclaimer: '仅提取频段、空间与动态特征，不保存或复制参考音频波形与旋律。',
  })),
  radioPreview: vi.fn(async (_spec: PreviewSpecArg, _requestId?: string): Promise<Uint8Array<ArrayBuffer>> => WAV),
  radioMix: vi.fn(async (spec: MixSpecArg) => ({
    audio: WAV,
    qc: qcFor(spec.processing, spec.format),
    hostStatus: 'missing_host_recording',
    disclaimer: RADIO_DISCLAIMER,
  })),
}))
vi.mock('../src/client/event-bridge.ts', () => bridge)

const cues: RadioCue[] = [
  { id: 'q1', source: '采访A', start: 0, end: 2, text: '你平时怎么安排拍摄？', speaker: '主持人' },
  { id: 'a1', source: '采访A', start: 2.5, end: 6, text: '先看光线，再决定构图。', speaker: '摄影师' },
  { id: 'q2', source: '采访A', start: 40, end: 42, text: '那遇到下雨呢？', speaker: '主持人' },
  { id: 'a2', source: '采访A', start: 42.5, end: 46, text: '把设备收好，等雨停再拍。', speaker: '摄影师' },
]
const extra: RadioCue[] = [
  { id: 'x0', source: '采访A', start: 6.5, end: 8, text: '不过我撤回刚才那句，别播。', speaker: '摄影师' },
  ...cues,
]

function setup(scope = 'lake') {
  const file = new File(['voice'], '采访A.wav', { type: 'audio/wav' })
  const links = new Map([['采访A', { file, url: 'blob:source-a' }]])
  const sources = [{ name: '采访A', cues: extra }]
  const onJump = vi.fn()
  const props = { scope, title: '湖畔拍摄课', sources, links, cuts: cues, onJump }
  return { props, onJump, file }
}

let created = 0
const revoke = vi.fn()
const anchorClick = vi.fn()

beforeEach(() => {
  created = 0
  URL.createObjectURL = vi.fn(() => 'blob:radio-' + String(++created))
  URL.revokeObjectURL = revoke
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(anchorClick)
  bridge.inspect.mockResolvedValue({ duration: 20, audio: true, video: false, silences: [] })
  bridge.radioQc.mockImplementation(async () => qcFor('broadcast_ref', 'wav'))
  bridge.radioStyle.mockImplementation(async () => ({
    lowRatio: 0.35, midRatio: 0.45, highRatio: 0.2, silenceRatio: 0.12, lra: 4.5,
    dynamicRange: 4.5, duration: 20, suggestedLabel: '温暖铺底',
    suggestions: ['低频偏多'], disclaimer: '仅提取频段、空间与动态特征，不保存或复制参考音频波形与旋律。',
  }))
  bridge.radioPreview.mockImplementation(async () => WAV)
  bridge.radioMix.mockImplementation(async (spec: { processing: string; format: string }) => ({
    audio: WAV, qc: qcFor(spec.processing, spec.format), hostStatus: 'missing_host_recording', disclaimer: RADIO_DISCLAIMER,
  }))
  bridge.cancel.mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('EventDesk switches between rough cut and radio modes while keeping the rough cut default', async () => {
  render(<EventDesk scope="mode" onClose={vi.fn()} onDraft={vi.fn()} />)
  expect(screen.getByRole('button', { name: '粗剪与三端' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByLabelText('添加素材')).toBeTruthy()
  click('广播节目')
  expect(screen.getByRole('button', { name: '广播节目' }).getAttribute('aria-pressed')).toBe('true')
  expect(await screen.findByRole('region', { name: '广播节目制作台' })).toBeTruthy()
  expect(screen.getByText('主持录音缺失 · 仅交付采访分件与串词')).toBeTruthy()
  expect(screen.queryByLabelText('添加素材')).toBeNull()
  click('粗剪与三端')
  expect(screen.getByLabelText('添加素材')).toBeTruthy()
})

it('shows the missing-host notice, editable rundown texts, source table and context risks', async () => {
  const { props, onJump } = setup()
  render(<RadioDesk {...props} />)
  expect(screen.getByText('主持录音缺失 · 仅交付采访分件与串词')).toBeTruthy()
  expect(screen.getByText(RADIO_DISCLAIMER)).toBeTruthy()
  const intro = screen.getByLabelText('导语') as HTMLTextAreaElement
  expect(intro.value).toContain('湖畔拍摄课')
  expect(screen.getByRole('button', { name: '自动平衡（保留锁定轨）' })).toBeTruthy()
  expect(screen.getByLabelText('串词 1')).toBeTruthy()
  expect(screen.getByRole('table')).toBeTruthy()
  expect(screen.getByText('来源授权表')).toBeTruthy()
  const risks = screen.getAllByRole('listitem')
  expect(risks.length).toBeGreaterThan(0)
  expect(screen.getAllByText(/回听上下文/).length).toBeGreaterThan(0)
  expect(screen.getByText(/相邻句含撤回/)).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button', { name: '回听上下文' })[0]!)
  expect(onJump).toHaveBeenCalledWith('采访A', expect.any(Number))
})

it('persists texts, track parameters, lock, processing mode and blind direction per scope without binaries', () => {
  const { props } = setup('persist')
  const first = render(<RadioDesk {...props} />)
  fireEvent.change(screen.getByLabelText('导语'), { target: { value: '作者手写导语' } })
  fireEvent.change(screen.getByLabelText('采访 增益'), { target: { value: '-3' } })
  fireEvent.click(screen.getByLabelText('采访 锁定'))
  fireEvent.click(screen.getByRole('button', { name: 'A 原声' }))
  fireEvent.click(screen.getByLabelText('盲听（隐藏预设风格名）'))
  expect(screen.getByText(/温暖铺底/)).toBeTruthy()
  const saved = localStorage.getItem('alca.radio.1.persist') ?? ''
  expect(saved).toContain('作者手写导语')
  expect(saved.length).toBeLessThan(8000)
  expect(saved).not.toContain('RIFF')
  first.unmount()
  render(<RadioDesk {...setup('other').props} />)
  expect(screen.queryByDisplayValue('作者手写导语')).toBeNull()
  cleanup()
  render(<RadioDesk {...setup('persist').props} />)
  expect(screen.getByDisplayValue('作者手写导语')).toBeTruthy()
  expect(screen.getByLabelText('采访 增益')).toHaveProperty('value', '-3')
  expect(screen.getByLabelText('采访 锁定')).toHaveProperty('checked', true)
  expect(screen.getByRole('button', { name: 'A 原声' }).getAttribute('aria-pressed')).toBe('true')
})

it('protects locked tracks during automatic balance while updating unlocked tracks', () => {
  const { props } = setup()
  render(<RadioDesk {...props} />)
  fireEvent.change(screen.getByLabelText('音乐铺底 增益'), { target: { value: '-9' } })
  fireEvent.click(screen.getByLabelText('音乐铺底 锁定'))
  fireEvent.change(screen.getByLabelText('采访 增益'), { target: { value: '6' } })
  click('自动平衡（保留锁定轨）')
  expect(screen.getByLabelText('音乐铺底 增益')).toHaveProperty('value', '-9')
  expect(screen.getByLabelText('音乐铺底 锁定')).toHaveProperty('checked', true)
  expect(screen.getByLabelText('采访 增益')).toHaveProperty('value', '0')
})

it('analyzes reference style features without copying melody and shows the hint', async () => {
  const { props } = setup()
  render(<RadioDesk {...props} />)
  const ref = new File(['ref'], '参考.wav', { type: 'audio/wav' })
  fireEvent.change(screen.getByLabelText('选择参考音频'), { target: { files: [ref] } })
  await waitFor(() => { expect(bridge.radioStyle).toHaveBeenCalledWith(ref, expect.any(String)) })
  await screen.findByText(/低频 35% · 中频 45% · 高频 20%/)
  expect(screen.getByText(/不照抄旋律/)).toBeTruthy()
  expect(screen.getByText(/静音\/空间 12%/)).toBeTruthy()
  expect(bridge.radioQc).not.toHaveBeenCalled()
})

it('blind previews A/B/C hide preset names, toggle voice, pass requestId and play the synthesized WAV', async () => {
  const { props, file } = setup()
  render(<RadioDesk {...props} />)
  expect(screen.queryByText(/温暖铺底/)).toBeNull()
  expect(screen.queryByText(/清晰播讲/)).toBeNull()
  click('方案 A')
  await waitFor(() => { expect(bridge.radioPreview).toHaveBeenCalled() })
  const firstSpec = bridge.radioPreview.mock.calls[0]![0]
  expect(firstSpec.direction).toBe('A')
  expect(firstSpec.withVoice).toBe(false)
  expect(firstSpec.durationSec).toBeGreaterThanOrEqual(3)
  expect(firstSpec.durationSec).toBeLessThanOrEqual(20)
  expect(bridge.radioPreview.mock.calls[0]![1]).toEqual(expect.any(String))
  expect(screen.getByLabelText('方案 A 试听').getAttribute('src')).toMatch(/^blob:/)
  fireEvent.click(screen.getByLabelText('叠加人声试听'))
  click('方案 B')
  await waitFor(() => { expect(bridge.radioPreview).toHaveBeenCalledTimes(2) })
  const secondSpec = bridge.radioPreview.mock.calls[1]![0]
  expect(secondSpec.direction).toBe('B')
  expect(secondSpec.withVoice).toBe(true)
  expect(secondSpec.voiceClip).toMatchObject({ file, start: 0, end: 2 })
  fireEvent.click(screen.getByLabelText('盲听（隐藏预设风格名）'))
  expect(screen.getByText(/温暖铺底/)).toBeTruthy()
  click('方案 C')
  await waitFor(() => { expect(screen.getByLabelText('方案 C 试听')).toBeTruthy() })
})

it('compares raw and processed audio, restores raw, shows measured QC with spectrum, and exports WAV/MP3/package', async () => {
  const { props } = setup()
  render(<RadioDesk {...props} />)
  click('B 广播参考处理')
  await waitFor(() => { expect(bridge.radioMix).toHaveBeenCalled() })
  const processedSpec = bridge.radioMix.mock.calls[0]![0]
  expect(processedSpec.processing).toBe('broadcast_ref')
  expect(processedSpec.format).toBe('wav')
  expect(processedSpec.clips).toHaveLength(4)
  await screen.findByText('集成响度 -14.1 LUFS')
  expect(screen.getByText('真实峰值 -1.6 dBTP')).toBeTruthy()
  expect(screen.getByText('采样率 48000 Hz')).toBeTruthy()
  expect(screen.getByText('位深 24 bit')).toBeTruthy()
  expect(screen.getByText('1–4 kHz 清晰度 -8.2 dB')).toBeTruthy()
  expect(screen.getByText('抽吸检测：未检出')).toBeTruthy()
  expect(screen.getByText('质检通过')).toBeTruthy()
  expect(screen.getByAltText('频谱图').getAttribute('src')).toMatch(/^blob:/)
  expect(screen.getAllByText(RADIO_DISCLAIMER).length).toBeGreaterThan(0)
  const audio = screen.getByLabelText('成品试听')
  expect(audio.getAttribute('src')).toMatch(/^blob:/)

  click('A 原声')
  await waitFor(() => { expect(bridge.radioMix.mock.calls.some(call => (call[0] as { processing: string }).processing === 'raw')).toBe(true) })
  await screen.findByText('集成响度 -22.0 LUFS')
  expect(screen.getByText('质检未通过')).toBeTruthy()
  click('一键恢复原声')
  await waitFor(() => { expect(screen.getByRole('button', { name: 'A 原声' }).getAttribute('aria-pressed')).toBe('true') })

  const beforeExport = bridge.radioMix.mock.calls.length
  click('导出 24-bit WAV')
  await waitFor(() => { expect(bridge.radioMix.mock.calls.length).toBeGreaterThan(beforeExport) })
  const wavCall = bridge.radioMix.mock.calls.at(-1)![0]
  expect(wavCall.format).toBe('wav')
  expect(wavCall.processing).toBe('raw')
  await screen.findByRole('link', { name: /下载 广播节目.wav/ })

  click('B 广播参考处理')
  await waitFor(() => { expect(bridge.radioMix.mock.calls.at(-1)![0]).toMatchObject({ processing: 'broadcast_ref' }) })
  click('导出 192k MP3')
  await waitFor(() => { expect(bridge.radioMix.mock.calls.at(-1)![0]).toMatchObject({ format: 'mp3', processing: 'broadcast_ref' }) })
  await screen.findByRole('link', { name: /下载 广播节目.mp3/ })
  expect(screen.getByText('采样率 48000 Hz')).toBeTruthy()

  const anchorsBefore = anchorClick.mock.calls.length
  click('下载节目包（文字稿+节目单+来源+实测参数）')
  await waitFor(() => { expect(anchorClick.mock.calls.length).toBeGreaterThan(anchorsBefore) })
  const preview = screen.getByLabelText('节目包预览')
  expect(preview.textContent).toContain('湖畔拍摄课')
  expect(preview.textContent).toContain('先看光线')
  expect(preview.textContent).toContain('来源授权表')
  expect(preview.textContent).toContain('-14.1')
  expect(preview.textContent).toContain(RADIO_DISCLAIMER)
})

it('cancels long requests with requestId, keeps hand edits and rundown, and revokes urls on unmount', async () => {
  const { props } = setup()
  const view = render(<RadioDesk {...props} />)
  fireEvent.change(screen.getByLabelText('导语'), { target: { value: '取消后保留' } })
  click('方案 C')
  await screen.findByLabelText('方案 C 试听')
  let resolvePreview: (bytes: Uint8Array<ArrayBuffer>) => void = () => {}
  bridge.radioPreview.mockReturnValueOnce(new Promise<Uint8Array<ArrayBuffer>>((resolve) => { resolvePreview = resolve }))
  click('方案 A')
  await screen.findByRole('button', { name: '取消' })
  click('取消')
  await screen.findByText('已取消当前操作，已保留手改参数与节目单。')
  const requestId = bridge.radioPreview.mock.calls.at(-1)![1]
  expect(typeof requestId).toBe('string')
  expect(requestId).toEqual(expect.any(String))
  expect(bridge.cancel).toHaveBeenCalledWith(requestId)
  expect(screen.getByLabelText('导语')).toHaveProperty('value', '取消后保留')
  expect(screen.getByLabelText('串词 1')).toBeTruthy()
  resolvePreview(WAV)
  await waitFor(() => { expect(screen.queryByRole('button', { name: '取消' })).toBeNull() })
  view.unmount()
  expect(revoke).toHaveBeenCalled()
})

it('keeps radio controls usable at narrow 360px and wide 920px containers without fixed widths', () => {
  for (const width of [360, 920]) {
    const { props } = setup('width-' + String(width))
    const view = render(<div style={{ width: `${String(width)}px` }}><RadioDesk {...props} /></div>)
    expect(screen.getByRole('region', { name: '广播节目制作台' })).toBeTruthy()
    for (const track of ['采访', '主持', '现场环境', '音乐铺底']) {
      expect(screen.getByLabelText(track + ' 增益')).toBeTruthy()
      expect(screen.getByLabelText(track + ' 锁定')).toBeTruthy()
    }
    const root = screen.getByRole('region', { name: '广播节目制作台' })
    expect(root.style.width).toBe('')
    expect(root.style.minWidth).toBe('')
    expect(within(root).queryAllByRole('button', { name: '导出 24-bit WAV' }).length).toBe(1)
    view.unmount()
  }
})
