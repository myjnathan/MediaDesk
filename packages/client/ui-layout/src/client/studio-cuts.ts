/** One imported movie, non-destructive cuts. The host revalidates every number at export. */
export const frames = ['原比例', '9:16', '3:4', '1:1', '16:9'] as const
/** Source aspect ratio or an approved centered output crop. */
export type Shape = typeof frames[number]
/** Playback speeds supported by the preview and encoder. */
export const rates = [0.5, 1, 1.5, 2]
/** Burned-in words attached to the source segment, including both halves of a split. */
export type Caption = { text: string; position: '顶部' | '底部'; tone: '白色' | '暖黄' }
/** Source bounds, speed and optional cue. */
export type Cut = { start: string; end: string; speed: number; caption?: Caption }
/** The ordered output timeline and its crop and sound controls. */
export type Plan = { cuts: Cut[]; frame: Shape; mute: boolean }
/** Current edit with bounded undo and redo snapshots. */
export type Sequence = { current: Plan; undo: Plan[]; redo: Plan[] }

/**
 * Format a source timestamp without rounding beyond its duration.
 * @param n - Source seconds.
 * @returns Non-overrunning decimal seconds.
 */
export const seconds = (n: number): string => String(Math.floor(n * 1000 + 1e-7) / 1000)

/**
 * Initialize an edit covering the entire source.
 * @param duration - Input video length.
 * @returns One unmodified source-length range.
 */
export function timeline(duration: number): Sequence {
  return { current: { cuts: [{ start: '0', end: seconds(duration), speed: 1 }], frame: '原比例', mute: false }, undo: [], redo: [] }
}

/**
 * Apply, undo or redo an edit without mutating earlier snapshots.
 * @param before - Current edit history.
 * @param step - Snapshot or history direction.
 * @returns Bounded edit history.
 */
export function transition(before: Sequence, step: Plan | 'undo' | 'redo'): Sequence {
  const { current, undo, redo } = before
  if (step === 'undo') return undo[0] ? { current: undo[0], undo: undo.slice(1), redo: [current, ...redo] } : before
  if (step === 'redo') return redo[0] ? { current: redo[0], undo: [current, ...undo], redo: redo.slice(1) } : before
  return { current: step, undo: [current, ...undo].slice(0, 40), redo: [] }
}

/**
 * Compute the retained duration after speed adjustment.
 * @param cut - One selected source range.
 * @returns Output length after retiming.
 */
export const length = (cut: Cut): number => (Number(cut.end) - Number(cut.start)) / cut.speed

/**
 * Validate all cuts and convert form fields to numeric encoder inputs.
 * @param plan - Current controls.
 * @param duration - Original seconds.
 * @returns Export eligibility and expected seconds.
 */
export function check(plan: Plan, duration: number): {
  total: number
  rushed?: number[]
  reason: string
  cuts: { start: number; end: number; speed: number; caption?: Caption }[]
} {
  const cuts = plan.cuts.map(cut => ({ start: Number(cut.start), end: Number(cut.end), speed: cut.speed,
    ...(cut.caption ? { caption: cut.caption } : {}),
  }))
  const total = plan.cuts.reduce((sum, cut) => sum + length(cut), 0)
  const invalid = plan.cuts.findIndex(({ start, end, speed }) => !start || !end || !(Number(start) >= 0 &&
    Number(end) <= duration && Number(end) - Number(start) >= 0.1 - 1e-8) || !rates.includes(speed))
  const invalidSubtitle = plan.cuts.findIndex(({ caption }) => {
    if (!caption) return false
    const lines = caption.text.split('\n')
    return lines.length > 2 || /[\u0000-\u0009\u000b-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/.test(caption.text)
      || lines.some(line => !line.trim() || Array.from(line).length > 16)
  })
  const reason = invalidSubtitle >= 0 ? `片段 ${invalidSubtitle + 1} 字幕每行 1 至 16 字，最多两行，不能有尖括号或控制字符。`
    : invalid >= 0 ? '片段 ' + String(invalid + 1) + ' 请在片长内保留至少 0.1 秒。'
      : total < 0.1 - 1e-8 || total > 600 ? '成片须在 0.1 秒到 10 分钟之间。'
        : !cuts.length || cuts.length > 8 ? '请保留 1 到 8 个片段。' : ''
  // A reading-speed hint, never an export restriction.
  const rushed = plan.cuts.flatMap((cut,i) => {
    if (!cut.caption || reason) return []
    return Array.from(cut.caption.text.replace(/\s/g,'')).length > 8 * length(cut) ? [i+1] : []
  })
  return { total, reason, cuts, ...(rushed.length && { rushed }) }
}

/**
 * Move one cut along with its caption and speed.
 * @param plan - Selection order.
 * @param from - Source index.
 * @param to - Final index.
 * @returns New drag order.
 */
export function reorder(plan: Plan, from: number, to: number): Plan {
  if (from === to || !plan.cuts[from] || !plan.cuts[to]) return plan
  const cuts = [...plan.cuts]
  const [moved] = cuts.splice(from, 1)
  if (!moved) return plan
  cuts.splice(to, 0, moved)
  return { ...plan, cuts }
}

/**
 * Draw a centered frame from a loaded local movie.
 * @param video - The local movie.
 * @param frame - Selected center crop.
 * @returns A still at source resolution.
 */
export function capture(video: HTMLVideoElement, frame: Shape): HTMLCanvasElement {
  const w = video.videoWidth, h = video.videoHeight
  if (video.seeking || video.readyState < 2 || !w || !h || w * h > 9_000_000) throw Error('请等画面加载完毕，使用不超过 900 万像素的视频。')
  const ratio = frame === '原比例' ? w / h : Number(frame.split(':')[0]) / Number(frame.split(':')[1])
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(Math.min(w, h * ratio) / 2) * 2
  canvas.height = Math.floor(Math.min(h, w / ratio) / 2) * 2
  const context = canvas.getContext('2d')
  if (!context || !canvas.width || !canvas.height) throw Error('无法截取当前画面。')
  context.drawImage(video, Math.floor((w - canvas.width) / 2), Math.floor((h - canvas.height) / 2),
    canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
  return canvas
}
