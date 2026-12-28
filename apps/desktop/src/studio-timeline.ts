/** Translate a bounded, single-source timeline to fixed FFmpeg operations. */
export class MediaError extends Error {}

/** @param condition - Validated precondition. @param message - User-facing recovery hint. */
export function requireMedia(condition: unknown, message: string): asserts condition {
  if (!condition) throw new MediaError(message)
}

type Caption = { text: string; position: '顶部' | '底部'; tone: '白色' | '暖黄' }
type Cut = { start: number; end: number; speed: number; caption?: Caption; grade?: Grade; muted?: boolean }

type Grade = { light: number; warm: number; saturation: number; zoom: number }

function parseGrade(value: unknown): Grade {
  requireMedia(value && typeof value === 'object', '请检查调色参数。')
  const bounded = (field: string, min: number, max: number) => {
    const n = (value as Record<string, unknown>)[field]
    requireMedia(typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max, '请在滑杆范围内调整画面。')
    return n
  }
  return {
    light: bounded('light', -50, 50), warm: bounded('warm', -60, 60),
    saturation: bounded('saturation', -80, 80), zoom: bounded('zoom', 100, 180),
  }
}

// Keep the output dimensions identical across differently framed cuts.
function gradeFilter({ grade }: Cut) {
  if (!grade) return ''
  const { light, warm, saturation, zoom } = grade
  let filter = ''
  if (zoom !== 100) {
    const a = seconds((1 - 100 / zoom) / 2)
    const b = seconds((1 + 100 / zoom) / 2)
    filter += `,perspective=W*${a}:H*${a}:W*${b}:H*${a}:W*${a}:H*${b}:W*${b}:H*${b}`
  }
  if (saturation) filter += ',eq=saturation=' + seconds(1 + saturation / 100)
  if (warm || light) {
    const opacity = Math.abs(warm) / 200
    const tint = warm > 0 ? [255, 160, 48] : [48, 156, 255]
    const rgb = tint.map(channel => 'val*' + seconds((1 + light / 100) * (1 - opacity)) + '+' + seconds(channel * opacity))
    filter += `,lutrgb=r=${rgb[0]}:g=${rgb[1]}:b=${rgb[2]},format=yuv420p`
  }
  return filter
}

function parseCaption(value: unknown): Caption {
  requireMedia(value && typeof value === 'object', '请检查字幕。')
  const { text, position, tone } = value as Record<string, unknown>
  requireMedia(typeof text === 'string' && text.length <= 66 && !text.includes('-->')
    && !/[\u0000-\u0009\u000b-\u001f\u007f<>\u202a-\u202e\u2066-\u2069]/.test(text)
    && text.split('\n').length <= 2
    && text.split('\n').every(line => line.trim().length && Array.from(line).length <= 16),
  '每段最多两行，每行最多 16 字，不支持空行、尖括号或控制字符。')
  requireMedia((position === '顶部' || position === '底部') && (tone === '白色' || tone === '暖黄'), '请重新选择字幕样式。')
  return { text, position, tone }
}

function captionFilter(cut: Cut, index: number): string {
  const { caption } = cut
  if (!caption) return ''
  const color = caption.tone === '暖黄' ? '0xFFE49C' : 'white'
  const y = caption.position === '顶部' ? '0.2' : '0.79'
  return `,drawtext=textfile=cut-${index}.txt:expansion=none:fontfile='/System/Library/Fonts/STHeiti Medium.ttc'`
    + `:fontcolor=${color}:fontsize=min(w/18\\,h/10):box=1:boxcolor=black@0.52:boxborderw=4`
    + `:x=(w-text_w)/2:y=h*${y}-text_h/2:line_spacing=3:text_align=M+C`
}

function timecode(at: number): string {
  const n = Math.round(1000 * at)
  const pad = (value: number, digits = 2) => String(Math.floor(value)).padStart(digits, '0')
  return `${pad(n / 3600000)}:${pad(n / 60000 % 60)}:${pad(n / 1000 % 60)},${pad(n % 1000, 3)}`
}

/** Serialize only labelled segments on the output clock, including time elapsed through silent cues.
 * @param plan - Validated non-overlapping output sequence.
 * @returns UTF-8 SubRip text without styling.
 */
export function subtitles(plan: ReturnType<typeof timeline>): string {
  let offset = 0
  let index = 0
  let text = ''
  for (const cut of plan.cuts) {
    const start = offset
    offset += duration(cut)
    if (cut.caption) text += `${++index}\n${timecode(start)} --> ${timecode(offset)}\n${cut.caption.text}\n\n`
  }
  requireMedia(text, '请先给至少一个片段加上字幕。')
  return text
}
const frames = new Map([['9:16', [9, 16]], ['16:9', [16, 9]], ['1:1', [1, 1]], ['3:4', [3, 4]]])

function parseCut(value: unknown): Cut {
  requireMedia(value && typeof value === 'object', '请选择有效片段。')
  const { start, end, speed } = value as Record<string, unknown>
  requireMedia(typeof start === 'number' && typeof end === 'number' && Number.isFinite(start) && Number.isFinite(end)
    && start >= 0 && end - start >= 0.1 - 1e-8 && end <= 600, '请设置有效的起止时间，至少保留 0.1 秒。')
  requireMedia(typeof speed === 'number' && [0.5, 1, 1.5, 2].includes(speed), '请从可选倍速中选择。')
  const result: Cut = { start, end, speed }
  if ('muted' in value) {
    requireMedia(typeof value.muted === 'boolean', '请选择选段的原声状态。')
    result.muted = value.muted
  }
  if ('grade' in value) result.grade = parseGrade(value.grade)
  if ('caption' in value) result.caption = parseCaption(value.caption)
  return result
}

const seconds = (n: number) => n.toFixed(6)
const duration = ({ end, start, speed }: Cut) => (end - start) / speed
const pixels = 'scale=trunc(iw/2)*2:trunc(ih/2)*2'

/** @param request - Untrusted client selections. @returns Validated timeline with no file or filter inputs. */
export function timeline(request: Record<string, unknown>) {
  const { mute, start, end } = request
  const frame = request.frame === undefined ? '原比例' : request.frame
  const segments = request.cuts === undefined ? [{ start, end, speed: 1 }] : request.cuts
  requireMedia(typeof frame === 'string' && (frame === '原比例' || frames.has(frame)), '请重新选择画幅。')
  requireMedia(typeof mute === 'boolean', '请确认声音设置。')
  requireMedia(Array.isArray(segments) && segments.length > 0 && segments.length <= 8, '请保留 1 到 8 个片段。')
  const cuts = Array.from(segments, parseCut)
  const length = cuts.reduce((n, cut) => n + duration(cut), 0)
  requireMedia(length <= 600 && length >= 0.1 - 1e-8, '成片须在 0.1 秒到 10 分钟之间。')
  return { cuts, mute:mute || cuts.every(cut => cut.muted), frame, length }
}

function crop(frame: string) {
  const ratio = frames.get(frame)
  if (!ratio) return pixels
  const [w = 1, h = 1] = ratio.map(String)
  return `crop=w='trunc(min(iw,ih*${w}/${h})/2)*2':h='trunc(min(ih,iw*${h}/${w})/2)*2',setsar=1`
}

/**
 * @param plan - Validated timeline only.
 * @param audio - Input has a usable audio stream.
 * @param input - Host-owned temporary file.
 * @param flags - Host-owned demuxer and file policy.
 * @returns Arguments up to, but excluding, metadata, encoder and output options.
 */
export function timelineArgs(plan: ReturnType<typeof timeline>, audio: boolean, input: string, flags: string[]) {
  const { cuts, mute, frame } = plan
  const withSound = !mute && audio
  const first = cuts[0]
  requireMedia(first, '请至少保留一个视频片段。')
  if (cuts.length === 1 && first.speed === 1) {
    return [...flags, '-ss', seconds(first.start), '-i', input, '-t', seconds(duration(first)), '-map', '0:v:0',
      ...(withSound ? ['-map', '0:a:0', '-c:a', 'aac'] : ['-an']), '-vf', crop(frame) + gradeFilter(first) + captionFilter(first, 0)]
  }
  const args: string[] = []
  const filters: string[] = []
  const links: string[] = []
  for (const [i, cut] of cuts.entries()) {
    const time = seconds(duration(cut))
    args.push(...flags, '-threads', '2', '-ss', seconds(cut.start), '-t', seconds(cut.end - cut.start), '-i', input)
    filters.push(`[${i}:v:0]setpts=(PTS-STARTPTS)/${cut.speed},fps=30,${crop(frame)},tpad=stop_mode=clone:stop_duration=0.12,trim=duration=${time}${gradeFilter(cut)}${captionFilter(cut, i)}[v${i}]`)
    links.push(`[v${i}]`)
    if (withSound) {
      filters.push(`[${i}:a:0]asetpts=PTS-STARTPTS,atempo=${cut.speed}${cut.muted ? ',volume=0' : ''},apad,atrim=duration=${time}[a${i}]`)
      links.push(`[a${i}]`)
    }
  }
  filters.push(links.join('') + `concat=n=${cuts.length}:v=1:a=${withSound ? 1 : 0}[v]` + (withSound ? '[a]' : ''))
  return [...args, '-filter_complex_threads', '2', '-filter_complex', filters.join(';'), '-map', '[v]',
    ...(withSound ? ['-map', '[a]', '-c:a', 'aac'] : ['-an'])]
}
