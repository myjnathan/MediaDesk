/** Conservative playback over the ordinary permission-checked, logged CUA binding. */
import { brandString } from '@deepseek-ai/dsh-brand'
import { createCuaApi } from './api.ts'
import { StateResult } from './protocol.ts'
import type { CuaDispatch, CuaElementId, CuaWindowInfo } from './types.ts'

/** The application path and generated basename are handed back by the desktop copy operation. */
export type MediaTask = { application: string; copy: string; action: 'inspect' | 'play' | 'pause' | 'seek' | 'previousFrame' | 'nextFrame'; positionMs?: number }
type Playback = 'playing' | 'paused'
/** Reports only observed state, including the read-back position for timecode requests. */
export type MediaObservation =
  | { status: 'observed'; playback: Playback; invoked: boolean; positionMs?: number }
  | { status: 'stopped'; reason: string; invoked: false }
  | { status: 'unconfirmed'; reason: string; invoked: true }

const locations = new Set([
  '/System/Applications/QuickTime Player.app', '/Applications/剪映专业版.app', '/Applications/JianyingPro.app',
  '/Applications/Final Cut Pro.app', '/Applications/DaVinci Resolve/DaVinci Resolve.app',
  '/Applications/DaVinci Resolve.app', '/Applications/CapCut.app', '/Applications/Adobe Premiere Pro.app',
])
const premiere = /^\/Applications\/Adobe Premiere Pro (20\d\d)\/Adobe Premiere Pro \1\.app$/
const label = /^MediaDesk-剪辑-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.mp4$/

function target(windows: CuaWindowInfo[], name: string) {
  const matches = windows.filter(row => row.title === name || row.title === name.slice(0, -4))
  const one = matches[0]
  return matches.length === 1 && one?.isOnScreen && one.onCurrentSpace === true ? one.windowId : undefined
}

function control(tree: string) {
  const lines = tree.split('\n')
  if (lines.some(line => /(?:^|\s)(?:AXSheet|AXDialog|AXSystemDialog|AXAlert)(?:$|\s)|subrole=AX(?:Dialog|SystemDialog)/.test(line))) return
  const candidates = lines.flatMap((line) => {
    const hit = /^\s*- \[(\d+)\] AXButton "(Play|Pause|播放|暂停)"\s*$/i.exec(line)
    if (!hit?.[1]) return []
    const playback: Playback = /^(play|播放)$/i.test(hit[2] ?? '') ? 'paused' : 'playing'
    return [{ id: brandString<CuaElementId>(hit[1]), playback }]
  })
  const one = candidates[0]
  if (candidates.length !== 1 || !one || lines.filter(line => line.includes('[' + one.id + ']')).length !== 1) return
  return one
}

function unique(tree: string, pattern: RegExp) {
  const lines = tree.split('\n')
  const matches = lines.map(line => pattern.exec(line)).filter(match => match !== null)
  const one = matches[0]
  const id = one?.[1]
  if (matches.length !== 1 || !one || !id || lines.filter(line => line.includes('[' + id + ']')).length !== 1) return
  return { id: brandString<CuaElementId>(id), fields: one }
}

const playhead = /"(?:Playhead Position|Current Timecode|播放头位置|当前时间码)"/i
const fieldPattern = new RegExp([
  /^\s*- \[(\d+)\] AXTextField(?: focused)? valueWritable=(true|false)(?: selectionWritable=(?:true|false|unknown))? /.source,
  playhead.source,
  / = "00:0([0-9]):([0-5]\d)\.(\d{3})"(?: selection=\[\d+,\d+\])?\s*$/.source,
].join(''), 'i')

function timeline(tree: string, action: MediaTask['action']) {
  if (tree.split('\n').filter(line => playhead.test(line)).length !== 1) return
  const clock = unique(tree, fieldPattern)
  if (!clock || (action === 'seek' && clock.fields[2] !== 'true')) return
  const position = Number(clock.fields[3]) * 60000 + Number(clock.fields[4]) * 1000 + Number(clock.fields[5])
  const button = action === 'nextFrame' ? unique(tree, /^\s*- \[(\d+)\] AXButton "(?:Next Frame|下一帧)"\s*$/i)
    : action === 'previousFrame' ? unique(tree, /^\s*- \[(\d+)\] AXButton "(?:Previous Frame|上一帧|前一帧)"\s*$/i)
      : clock
  if (button) return { position, clock: clock.id, id: button.id }
}

function timecode(ms: number) {
  const minutes = Math.floor(ms / 60000)
  const seconds = String(Math.floor(ms / 1000) % 60).padStart(2, '0')
  return '00:0' + String(minutes) + ':' + seconds + '.' + String(ms % 1000).padStart(3, '0')
}

/**
 * Check the authorized video window and report the observed transport state.
 * @param dispatch - Resolve the current program binding separately for every call.
 * @param task - One user-directed playback request for a private working copy.
 * @returns A limited observation or a stop report. No retries or fallback input.
 */
export async function reviewMedia(dispatch: CuaDispatch, task: MediaTask | null): Promise<MediaObservation> {
  const stop = (reason: string): MediaObservation => ({ status: 'stopped', reason, invoked: false })
  const uncertain = (): MediaObservation => ({ status: 'unconfirmed', invoked: true,
    reason: '播放操作结果不明。请在目标窗口核对，不要重复尝试。' })
  const { copy, application, action, positionMs } = task ?? {}
  if (typeof copy !== 'string' || !label.test(copy) || typeof application !== 'string'
    || !(locations.has(application) || premiere.test(application))
    || !action || !['inspect', 'pause', 'play', 'seek', 'nextFrame', 'previousFrame'].includes(action)) return stop('缺少可核对的应用或剪辑副本。')
  if (action === 'seek' && (positionMs === undefined || !Number.isInteger(positionMs) || positionMs < 0 || positionMs >= 600000)) {
    return stop('请提供十分钟以内、精确到毫秒的时间。')
  }
  let invoked = false
  let selected: string | undefined
  try {
    const api = createCuaApi(async (operation) => {
      const value = await dispatch(operation)
      if (operation.method === 'getState') {
        const state = StateResult.parse(value)
        if (!selected || state.truncated || state.hasUnreadableElements || target(state.windows, copy) !== selected
          || state.windowId !== selected || (state.focusedWindowId !== undefined && state.focusedWindowId !== selected)) throw Error('Incomplete or stale observation')
      }
      return value
    })
    const capabilities = await api.getCapabilities()
    if (capabilities.platform !== 'macos' || capabilities.sessionLocked !== false
      || !capabilities.permissions.accessibility || !capabilities.permissions.screenRecording) {
      return stop('请先核对电脑操作权限和屏幕锁定状态。')
    }
    const apps = (await api.findApps(application)).filter(row => row.identity === application)
    if (apps.length !== 1 || !apps[0]?.isRunning) return stop('目标应用尚未运行或存在多个匹配项。')
    const app = await api.getApp(application)
    selected = target(await app.getWindows(), copy)
    if (!selected) return stop('未找到唯一可见的工作副本窗口。')
    const window = await app.getWindow(selected)
    const observe = async () => {
      const tree = await window.getAccessibilityTree({ showDiff: false })
      const button = control(tree)
      return button && { ...button, tree }
    }
    const first = await observe()
    if (!first) return stop('无法确定唯一的播放控件。')
    if (action === 'seek' || action === 'nextFrame' || action === 'previousFrame') {
      if (first.playback !== 'paused') return stop('请先暂停副本，再检查剪辑点。')
      const before = timeline(first.tree, action)
      if (!before) return stop('无法唯一识别播放头和操作控件。请在剪辑软件中手动定位。')
      if (action === 'seek' && positionMs === before.position) {
        return { status: 'observed', playback: 'paused', positionMs, invoked: false }
      }
      const next = await observe()
      const now = next && timeline(next.tree, action)
      if (!now || next.id !== first.id || next.playback !== 'paused' || now.clock !== before.clock
        || now.position !== before.position || now.id !== before.id) return stop('播放头或控件已变化。请先核对。')
      if (action !== 'seek' && !(await window.listActions(now.id)).includes('AXPress')) return stop('控件不支持逐帧操作。')
      invoked = true
      const result = action === 'seek' && positionMs !== undefined
        ? await window.setValue(now.id, timecode(positionMs)) : await window.invoke(now.id)
      if (!result.dispatched || result.foregroundChanged) return uncertain()
      const last = await observe()
      const seen = last && timeline(last.tree, action)
      if (!seen || last.id !== first.id || last.playback !== 'paused' || seen.id !== before.id || seen.clock !== before.clock) return uncertain()
      const movement = (seen.position - before.position) * (action === 'nextFrame' ? 1 : -1)
      if (action === 'seek' ? seen.position !== positionMs : movement < 1 || movement > 100) return uncertain()
      return { status: 'observed', playback: 'paused', positionMs: seen.position, invoked: true }
    }
    const desired = action === 'play' ? 'playing' : 'paused'
    if (action === 'inspect' || first.playback === desired) {
      return { status: 'observed', playback: first.playback, invoked: false }
    }
    const current = await observe()
    if (!current || current.id !== first.id || current.playback !== first.playback
      || !(await window.listActions(current.id)).includes('AXPress')) return stop('控件已变化或不支持按下操作。')
    invoked = true
    const result = await window.invoke(current.id)
    if (!result.dispatched || result.foregroundChanged) return uncertain()
    const after = await observe()
    return after?.playback === desired ? { status: 'observed', playback: after.playback, invoked: true } : uncertain()
  } catch {
    return invoked ? uncertain() : stop('权限、窗口或应用状态无法核实。请先接管检查。')
  }
}
