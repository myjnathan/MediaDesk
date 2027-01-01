/** Scoped handover to the maintained Computer Use program bridge. */
export type EditorReceipt = { ok: boolean; name?: string; application?: string; error?: string; installed?: boolean }
/** Labels for explicit actions supported by the scoped Computer Use program. */
export const playback = {
  核对播放状态: 'inspect',
  播放副本: 'play',
  暂停副本: 'pause',
  定位到时间: 'seek',
  前一帧: 'previousFrame',
  后一帧: 'nextFrame',
} as const
/** One user-selected inspection or transport action. */
export type PlaybackGoal = keyof typeof playback

/**
 * Prepare a bounded instruction after a verified application handoff.
 * @param goal - One deliberate operation.
 * @param receipt - Host handover result.
 * @param confirmed - User verified the actual copy window after handing it off.
 * @param seconds - Explicit decimal seconds, used only for a seek.
 * @returns Unsent task instructions, or an empty string while target identity is pending.
 */
export function playbackPrompt(goal: PlaybackGoal, receipt: EditorReceipt | undefined, confirmed: boolean, seconds = ''): string {
  if (!confirmed || !receipt?.ok || !receipt.name || !receipt.application) return ''
  const seek = goal === '定位到时间'
  if (seek && (!/^\d{1,3}(?:\.\d{1,3})?$/.test(seconds) || Number(seconds) >= 600)) return ''
  const params = { application: receipt.application, copy: receipt.name, action: playback[goal],
    ...seek ? { positionMs: Math.round(Number(seconds) * 1000) } : {} }
  return [
    '请使用 Computer Use 完成一次「' + goal + '」。先阅读 computer-use 技能，按正常流程取得系统和目标应用授权。',
    '仅在提供 cua 对象的 Computer Use 程序环境运行这一项操作，禁止改用终端、快捷键、坐标或其他窗口。',
    'inspect(await cua.mediaDesk(' + JSON.stringify(params) + '))',
    '只在返回 observed 时报告观察到的播放状态和返回的时间码（positionMs 为毫秒）。若方法不可用、未授权、返回 stopped 或 unconfirmed，或结果不明，请立即停止并交还控制，不要重试。',
    '不得改写、保存、导出、分享或发布。仅报告是否尝试过操作、已核实的状态和需要我处理的事项。',
  ].join('\n')
}
