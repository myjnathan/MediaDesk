/** A plain-text exchange between manual or Computer Use review and a saved MP4. */
import { check, type Cut } from './studio-cuts.ts'

const exported = /^MediaDesk-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.mp4$/
const row = /^(\d{1,3}(?:\.\d{1,3})?)[ \t]+(\d{1,3}(?:\.\d{1,3})?)$/

/**
 * Build instructions for a supervised rough cut. Only a generated file ID is included.
 * @param file - Original export corresponding to the verified editor copy.
 * @returns Text for an unsent task, or an empty string without a trusted ID.
 */
export function roughInstructions(file: string): string {
  if (!exported.test(file)) return ''
  return [
    '此任务只读。只观察前述已核对的副本。先说明建议和依据，不能确认时间点时停止，不猜测。',
    '若能核实原片时间，另给一份纯文本剪辑单。下面的编号只用来对应素材，不要按它查找或打开文件。',
    '剪辑单首行必须是「剪辑单 ' + file + '」（不含引号）。',
    '之后按原片顺序输出 1 到 8 行保留区间，每行只有开始秒数、空格、结束秒数，最多三位小数，不重叠，每段至少 0.1 秒。',
    '由作者在 MediaDesk 粘贴和确认。不要修改外部工程或操作时间线。',
  ].join('\n')
}

/**
 * Validate a complete edit decision list before exposing an apply action.
 * @param file - The already loaded library export, never resolved from pasted text.
 * @param source - Untrusted plain text pasted by the author.
 * @param duration - Duration measured from the actual loaded media.
 * @returns Validated segments or one blocking explanation.
 */
export function parseRoughCut(file: string, source: string, duration: number):
  { cuts: Cut[]; total: number; error?: undefined } | { error: string; cuts?: undefined } {
  if (!exported.test(file) || !Number.isFinite(duration) || duration <= 0) return { error: '请从资料中的副本库打开 MP4。' }
  if (source.length > 512 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(source)) return { error: '剪辑单过长或包含控制字符。' }
  const [header, ...lines] = source.trim().split(/\r?\n/)
  if (header !== '剪辑单 ' + file) return { error: '剪辑单编号与当前副本不一致。请从副本库打开对应的 MP4。' }
  if (!lines.length || lines.length > 8) return { error: '剪辑单需包含 1 到 8 段保留区间。' }
  const cuts: Cut[] = []
  for (const line of lines) {
    const pair = row.exec(line.trim())
    if (!pair?.[1] || !pair[2]) return { error: '每行只写开始和结束秒数，用空格分隔，最多三位小数。' }
    const previous = cuts.at(-1)
    if (previous && Number(pair[1]) < Number(previous.end)) return { error: '时间重叠或顺序颠倒，请按原片顺序填写。' }
    cuts.push({ start: pair[1], end: pair[2], speed: 1 })
  }
  const { reason, total } = check({ cuts, frame: '原比例', mute: false }, duration)
  return reason ? { error: reason } : { cuts, total }
}
