/** Only the named, freshly observed playback control can be invoked. */
import { expect, it } from 'vitest'
import { connectCua, type CuaToolBinding } from '../src/bridge.ts'

const application = '/System/Applications/QuickTime Player.app'
const copy = 'MediaDesk-剪辑-ff177dbf-c161-4455-b435-d7a190335a87.mp4'
const input = { application, copy, action: 'play' as const }

function setup(scenario = '') {
  const calls: string[] = []
  let snapshot = 0
  let position = '00:00:04.120'
  let playing = scenario === 'already'
  const control = { windowId: '7', appName: 'QuickTime Player', title: copy, isOnScreen: true,
    onCurrentSpace: true, bounds: { x: 2, y: 4, width: 800, height: 450 } }
  const record = { identity: application, displayName: control.appName, id: 'movie', isRunning: scenario !== 'stopped' }
  const binding: CuaToolBinding = async ({ method, params }) => {
    calls.push(method)
    if (method === 'getCapabilities') return {
      platform: 'macos', systemInput: true, permissions: { accessibility: scenario !== 'denied', screenRecording: true },
      appLevelAccessibility: true, sessionLocked: scenario === 'locked', keyboard: ['app'],
      methods: ['getCapabilities', 'findApps', 'getApp', 'listWindows', 'getState', 'listActions', 'invoke'],
      coordinateSpace: 'screenshot-pixels', browser: false,
    }
    if (method === 'findApps') return scenario === 'wrong' ? [{ ...record, identity: '/Applications/Other.app' }] : [record]
    if (method === 'getApp') {
      if (scenario === 'refused') throw Error('denied')
      return { appHandle: 'qt', running: true, name: 'QuickTime Player' }
    }
    if (method === 'listWindows') return scenario === 'two' ? [control, { ...control, windowId: '8' }] : [control]
    if (method === 'getState') {
      snapshot++
      const label = playing ? '暂停' : '播放'
      const button = '- [3] AXButton "' + label + '"'
      const moment = scenario === 'moving' && snapshot > 1 ? '00:00:04.121' : position
      const clock = '- [4] AXTextField valueWritable=' + String(scenario !== 'locked-clock')
        + ' selectionWritable=true "Playhead Position" = "' + (scenario === 'smpte' ? '00:00:00:12' : moment) + '"'
      const timeline = [button, clock, '- [5] AXButton "Next Frame"', '- [6] AXButton "上一帧"']
      if (scenario === 'mixed-clock') timeline.push('- [7] AXTextField valueWritable=true "播放头位置" = "00;00;00;04"')
      if (scenario === 'ambiguous-clock') timeline.push(clock.replace('[4]', '[7]'))
      if (scenario === 'ambiguous-step') timeline.push('- [7] AXButton "下一帧"')
      if (scenario === 'modal') timeline.push('- AXSheet')
      return { appHandle: 'qt', windowId: '7', snapshotId: 'fresh-' + String(snapshot),
        focusedWindowId: scenario === 'dialog' ? '9' : '7',
        windows: [{ ...control, title: (scenario === 'switched' && snapshot >= 2 || scenario === 'after' && snapshot >= 3) ? 'Other' : copy }],
        tree: scenario === 'ambiguous' ? button + '\n- [4] AXButton "Play"'
          : scenario === 'fake' ? '- [3] AXStaticText "播放"' : scenario === 'duplicate-id' ? button + '\n- [3] AXButton "Stop"'
            : scenario === 'changed' && snapshot > 1 ? '- [2] AXButton "Pause"' : timeline.join('\n'),
        truncated: scenario === 'truncated', hasUnreadableElements: scenario === 'partial' }
    }
    if (method === 'listActions') return scenario === 'missing' ? [] : ['AXPress']
    if (method === 'setValue') {
      expect(params).toMatchObject({ appHandle: 'qt', windowId: '7', snapshotId: 'fresh-2', elementId: '4', value: '00:04:01.005' })
      if (scenario !== 'unchanged') position = '00:04:01.005'
      return { dispatched: true }
    }
    if (method === 'invoke' && (params.elementId === '5' || params.elementId === '6')) {
      expect(params.snapshotId).toBe('fresh-2')
      if (scenario !== 'unchanged') position = scenario === 'jump' ? '00:00:05.120'
        : params.elementId === '5' && scenario !== 'reverse' ? '00:00:04.160' : '00:00:04.080'
      return { dispatched: true, foregroundChanged: scenario === 'focus' }
    }
    if (method === 'invoke') {
      if (scenario === 'lost') throw Error('missing receipt')
      expect(params).toMatchObject({ appHandle: 'qt', windowId: '7', snapshotId: 'fresh-2', elementId: '3' })
      if (scenario !== 'unchanged') playing = !playing
      return { dispatched: true }
    }
    throw Error('Unexpected operation ' + method)
  }
  const cua = connectCua(() => binding)
  return { cua, calls }
}
it('only invokes the re-observed AXPress once and verifies playback via fresh state', async () => {
  const { cua, calls } = setup()
  expect(await cua.mediaDesk(input)).toEqual({ status: 'observed', playback: 'playing', invoked: true })
  expect(calls.filter(method => method === 'invoke')).toHaveLength(1)
  expect(calls.at(-1)).toBe('getState')
  const pause = setup('already')
  expect(await pause.cua.mediaDesk({ ...input, action: 'pause' })).toMatchObject({ playback: 'paused', invoked: true })
})
it('returns observation without action if playback is already correct or the task is read-only', async () => {
  for (const action of ['play', 'inspect'] as const) {
    const { cua, calls } = setup('already')
    expect(await cua.mediaDesk({ ...input, action })).toMatchObject({ playback: 'playing', invoked: false })
    expect(calls).not.toContain('invoke')
  }
})
it('rejects invalid targets before acquiring an application', async () => {
  const { cua, calls } = setup()
  for (const patch of [{ application: '/Applications/Other.app' }, { copy: 'original.mp4' }, { copy: '../' + copy }]) {
    expect(await cua.mediaDesk({ ...input, ...patch })).toMatchObject({ status: 'stopped', invoked: false })
  }
  expect(calls).toHaveLength(0)
})
it.each(['denied', 'locked', 'stopped', 'wrong', 'refused', 'two', 'switched', 'ambiguous', 'fake', 'duplicate-id', 'changed', 'truncated', 'partial', 'missing'])(
  'halts before invoking for %s', async (scenario) => {
    const { cua, calls } = setup(scenario)
    expect(await cua.mediaDesk(input)).toMatchObject({ status: 'stopped', invoked: false })
    expect(calls).not.toContain('invoke')
  })
it.each(['lost', 'unchanged', 'after'])('reports uncertainty and never repeats input for %s', async (scenario) => {
  const { cua, calls } = setup(scenario)
  expect(await cua.mediaDesk(input)).toMatchObject({ status: 'unconfirmed', invoked: true })
  expect(calls.filter(method => method === 'invoke')).toHaveLength(1)
})

const locate = { ...input, action: 'seek' as const, positionMs: 241005 }
it('only sets a verified position once and verifies the observed milliseconds', async () => {
  const { cua, calls } = setup()
  expect(await cua.mediaDesk(locate)).toEqual({ status: 'observed', playback: 'paused', invoked: true, positionMs: 241005 })
  expect(calls.slice(-4)).toEqual(['getState', 'getState', 'setValue', 'getState'])
  const same = setup()
  expect(await same.cua.mediaDesk({ ...locate, positionMs: 4120 })).toMatchObject({ invoked: false, positionMs: 4120 })
  expect(same.calls).not.toContain('setValue')
})
it.each([-1, 0.1, NaN, 600000, Infinity])('rejects invalid ms %s before requesting permissions', async (positionMs) => {
  const { cua, calls } = setup()
  expect(await cua.mediaDesk({ ...locate, positionMs })).toMatchObject({ status: 'stopped' })
  expect(calls).toEqual([])
})
it.each(['already', 'smpte', 'moving', 'mixed-clock', 'ambiguous-clock', 'modal', 'locked-clock', 'switched', 'dialog'])(
  'refuses to change a playhead with %s', async (scenario) => {
    const { cua, calls } = setup(scenario)
    expect(await cua.mediaDesk(locate)).toMatchObject({ status: 'stopped' })
    expect(calls).not.toContain('setValue')
  })
it('uses the named frame controls with read-only timecodes', async () => {
  for (const [action, positionMs] of [['nextFrame', 4160], ['previousFrame', 4080]] as const) {
    const { cua, calls } = setup('locked-clock')
    expect(await cua.mediaDesk({ ...input, action })).toEqual({ status: 'observed', playback: 'paused', invoked: true, positionMs })
    expect(calls.slice(-4)).toEqual(['getState', 'listActions', 'invoke', 'getState'])
    expect(calls).not.toContain('setValue')
  }
})
it.each(['ambiguous-step', 'missing', 'modal', 'moving'])('declines an unsafe frame control for %s', async (scenario) => {
  const { cua, calls } = setup(scenario)
  expect(await cua.mediaDesk({ ...input, action: 'nextFrame' })).toMatchObject({ status: 'stopped' })
  expect(calls).not.toContain('invoke')
})
it.each(['unchanged', 'reverse', 'jump', 'focus', 'after'])('stops at one press for %s', async (scenario) => {
  const { cua, calls } = setup(scenario)
  expect(await cua.mediaDesk({ ...input, action: 'nextFrame' })).toMatchObject({ status: 'unconfirmed' })
  expect(calls.filter(method => method === 'invoke')).toHaveLength(1)
})
it('never resubmits a timecode when the read-back did not change', async () => {
  const { cua, calls } = setup('unchanged')
  expect(await cua.mediaDesk(locate)).toMatchObject({ status: 'unconfirmed' })
  expect(calls.filter(method => method === 'setValue')).toHaveLength(1)
})
