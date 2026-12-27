/** Transport operations need both a host receipt and a user-verified window. */
import { expect, it } from 'vitest'
import { playbackPrompt } from '../src/client/studio-playback.ts'

const receipt = { ok: true, application: '/System/Applications/QuickTime Player.app', name: 'MediaDesk-剪辑-ff177dbf-c161-4455-b435-d7a190335a87.mp4' }
it('never offers an executable instruction for an uncertain or unconfirmed handover', () => {
  expect(playbackPrompt('播放副本', receipt, false)).toBe('')
  expect(playbackPrompt('核对播放状态', undefined, true)).toBe('')
  expect(playbackPrompt('暂停副本', { ...receipt, ok: false }, true)).toBe('')
  expect(playbackPrompt('暂停副本', { name: receipt.name, ok: true }, true)).toBe('')
})
it('pins all three operations to the verified path and exact file name', () => {
  for (const [goal, action] of [['核对播放状态', 'inspect'], ['播放副本', 'play'], ['暂停副本', 'pause']] as const) {
    const prompt = playbackPrompt(goal, receipt, true)
    expect(prompt).toContain('await cua.mediaDesk(' + JSON.stringify({ application: receipt.application, copy: receipt.name, action }) + ')')
    expect(prompt).toContain('不要重试')
  }
})

it('requires an exact in-range position and attaches it only for a seek request', () => {
  for (const text of ['', '-1', '.9', '60.0001', '1e2', '600', '1.']) expect(playbackPrompt('定位到时间', receipt, true, text)).toBe('')
  expect(playbackPrompt('定位到时间', receipt, true, '241.005')).toContain('"positionMs":241005')
  expect(playbackPrompt('定位到时间', receipt, true, '0')).toContain('"positionMs":0')
  expect(playbackPrompt('前一帧', receipt, true, '4')).toContain('"action":"previousFrame"')
  expect(playbackPrompt('后一帧', receipt, true, '4')).not.toContain('"positionMs":')
})
