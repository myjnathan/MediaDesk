/** Non-destructive editing uses source seconds. Retiming never moves the selection. */
import { frames, rates, type Caption, type Shape } from './studio-cuts.ts'

export type Grade = { light: number; warm: number; saturation: number; zoom: number }
export const neutral: Grade = { light: 0, warm: 0, saturation: 0, zoom: 100 }
export type PhotoEdit = { kind:'picture'; grade: Grade; shape: Shape; title: string }
export type Range = { start: number; end: number }
type Segment = Range & { grade: Grade; speed: number; muted?:true; caption?: Caption }
export type MovieEdit = { kind:'movie'; duration:number; cuts: Segment[] }
export type Adjustment = PhotoEdit | MovieEdit
export const cleanPhoto: PhotoEdit = { kind:'picture', grade:neutral, shape:'原比例', title:'' }

/** @param duration - Original seconds. @returns A single retained interval. */
export function cleanMovie(duration:number): MovieEdit {
  const end = Math.floor(duration * 1000 + 1e-7) / 1000
  return { kind:'movie', duration:end, cuts:[{ start:0, end, grade:neutral, speed:1 }] }
}

/** @param movie - Retained segments. @returns Output seconds rounded to one millisecond. */
export function outputTime(movie:MovieEdit) {
  return Math.round(movie.cuts.reduce((sum, cut) => sum + (cut.end-cut.start) / cut.speed, 0) * 1000) / 1000
}

/** @param movie - Validated cuts in source order. @returns Outer source bounds. */
export function bounds(movie:MovieEdit): Range {
  const first = movie.cuts[0]
  const last = movie.cuts.at(-1)
  if (!first || !last) throw Error('没有可用片段')
  return { start:first.start, end:last.end }
}

/** @param time - Source seconds. @returns A minute and tenths-of-second label. */
export function clock(time:number) {
  const tenths = Math.round(time * 10)
  return String(Math.floor(tenths / 600)).padStart(2,'0') + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4,'0')
}

type Change = 'keep' | 'remove' | { muted:boolean } | { speed:number } | { caption:Caption } | { tune:(old:Grade) => Grade }

function segmentChange(cut: Segment, change: Exclude<Change, 'remove'>): Segment {
  if (change === 'keep') return cut
  if ('muted' in change) {
    const updated = { ...cut }
    if (change.muted) updated.muted = true
    else delete updated.muted
    return updated
  }
  if ('tune' in change) return { ...cut, grade:change.tune(cut.grade) }
  return { ...cut, ...change }
}

/** @param movie - Current candidate. @param range - Original seconds. @param change - One operation.
 * @returns A bounded FFmpeg plan. Reject gaps and invalid selections before replacing the preview. */
export function splice(movie:MovieEdit, range:Range, change:Change):MovieEdit {
  const outer = bounds(movie)
  if (!(range.start >= outer.start && range.end <= outer.end && range.end - range.start >= .1 - 1e-8)) {
    throw Error('请在原片保留范围内选择至少 0.1 秒')
  }
  const cuts: Segment[] = []
  const push = (cut:Segment) => {
    const last = cuts.at(-1)
    if (last && last.end === cut.start && last.speed === cut.speed && last.muted === cut.muted
      && JSON.stringify(last.grade) === JSON.stringify(cut.grade) && last.caption?.text === cut.caption?.text) {
      last.end = cut.end
    } else cuts.push({ ...cut })
  }
  let matched = false
  for (const cut of movie.cuts) {
    const start = Math.max(cut.start, range.start)
    const end = Math.min(cut.end, range.end)
    if (end <= start) {
      if (change !== 'keep') push(cut)
      continue
    }
    matched = true
    if (change !== 'keep' && start > cut.start) push({ ...cut, end:start })
    if (change !== 'remove') push(segmentChange({ ...cut, start, end },change))
    if (change !== 'keep' && end < cut.end) push({ ...cut, start:end })
  }
  if (!matched) throw Error('选段已经剪除，请重新选择')
  const next = { ...movie, cuts }
  if (!cuts.length || cuts.length > 8 || cuts.some(c => c.end - c.start < .1 - 1e-8)) {
    throw Error('请保留 1 到 8 个片段，每段至少 0.1 秒')
  }
  if (outputTime(next) < .1 || outputTime(next) > 600) throw Error('成片时长须在 0.1 秒到 10 分钟之间')
  return next
}

// Parse only a complete quantity. Substituting digit names independently turns 二十 into 210.
function quantity(token:string):number {
  if (/^\d+(?:\.\d{1,3})?$/.test(token)) return Number(token)
  if (token === '两') return 2
  const names = '零一二三四五六七八九'
  const tens = /^([二三四五六七八九])?十([一二三四五六七八九])?$/.exec(token)
  if (tens) return 10 * names.indexOf(tens[1] ?? '一') + names.indexOf(tens[2] ?? '零')
  if (token.length === 1 && names.includes(token)) return names.indexOf(token)
  throw Error('请用阿拉伯数字填写数量，例如「剪掉开头 20 秒」')
}

/** @param input - A single request. @param index - Selected photo. @returns Numbered target and untouched remainder. */
export function photoTarget(input:string,index:number) {
  const part = /^(?:请|帮我|把|将)*\s*第\s*(\d+|[一二两三四五六七八九十]{1,2})\s*(?:张|页)(?:图片|图|配图)?[，, ]*/.exec(input)
  if (part?.[1]) return { index:quantity(part[1])-1, text:input.slice(part[0].length) }
  return { index, text:input }
}

/** @param instruction - One conversation request. @param index - Position resolved from the named asset.
 * @returns A checked removal or an instruction for the existing photo editor. */
export function mediaInstruction(instruction:string,index:number) {
  const text = instruction.trim().replace(/[。！!]$/,'')
  const removal = /^(?:请|帮我|把|将)*(?:(?:删除|删掉|移除|去掉)(第.+)|(?:把|将)?(第.+?)(?:删除|删掉|移除|去掉))$/.exec(text.replace(/\s/g,''))
  const numbered = removal?.[1] ?? removal?.[2]
  const target = photoTarget(numbered ?? text,index)
  if (target.index !== index) throw Error('指令序号与素材不匹配，请重新读取后核对。')
  if (numbered && !target.text) return { remove:true } as const
  if (removal || /^(?:请|帮我|把|将)*(?:删除|删掉|移除|去掉)/.test(target.text)) {
    throw Error('一次只能移除一张配图，请指定序号。')
  }
  return { remove:false,text:target.text } as const
}

const commands: [RegExp, keyof Grade, number, number, number][] = [
  [/^(?:调|变)?暖$/, 'warm', 25, -60, 60], [/^(?:调|变)?冷$/, 'warm', -25, -60, 60],
  [/^(?:提亮|调亮|亮|变亮|(?:调高|提升|提高|增加)亮度)$/, 'light',12,-50,50],
  [/^(?:调暗|变暗|暗|压暗|降低亮度)$/, 'light',-12,-50,50],
  [/^(?:鲜艳|(?:增加|提高|提升)饱和度)$/, 'saturation',22,-80,80],
  [/^(?:褪色|(?:降低|减少)饱和度)$/, 'saturation',-22,-80,80],
  [/^(?:放大|推近)$/, 'zoom',15,100,180], [/^缩小$/, 'zoom',-15,100,180],
]

function tune(input:string, unsupported = '一次只改一项。试试「调暖一点」「提亮 12%」或「放大 15%」') {
  const phrase = input.replace(/^(?:请|帮我|再|稍微|画面)+/,'').replace(/(?:一点|一些|点|吧|。)+$/,'')
  const amount = /(\d{1,3})[%％]$/.exec(phrase)
  const verb = phrase.replace(/\d{1,3}[%％]$/,'')
  const match = commands.find(([rule]) => rule.test(verb))
  if (!match) throw Error(unsupported)
  const [, key, step, min, max] = match
  const by = amount ? Math.sign(step) * Number(amount[1]) : step
  return (old:Grade):Grade => {
    const value = old[key] + by
    if (!by || value < min || value > max) throw Error('超出可调范围，请用「微调」检查当前参数')
    return { ...old, [key]:value }
  }
}

function compact(input:string) {
  return input.replace(/\s/g,'').replace(/^(?:请|帮我|把|将|视频|原片)+/,'').replace(/[。！!]$/,'')
}

/** @param current - Existing edits. @param input - One local instruction. @returns A photo proposal. */
export function photoPrompt(current:PhotoEdit,input:string):PhotoEdit {
  const title = /^(?:加字|加上文字|添加文字|叠加文字|加文字)\s*[「『“"]([^「『“"」』”]+)[」』”"]$/.exec(input)
  if (title && title[1]?.trim() && Array.from(title[1]).length <= 40) return { ...current, title:title[1] }
  const text = compact(input)
  if (/标题|换背景|去掉/.test(text)) throw Error('位图无法直接替换已有内容，可以输入「加字『晨光』」叠加新文字')
  const crop = /^(?:裁成|裁为|裁切为|居中裁切|裁剪成|恢复)([\d:：]+|正方形|原比例)$/.exec(text)
  if (crop?.[1]) {
    const ratio = crop[1].replace('：',':').replace('正方形','1:1')
    const shape = frames.find(x => x === ratio)
    if (!shape) throw Error('请从「微调」中选择支持的画幅')
    return { ...current, shape }
  }
  return { ...current, grade:tune(text)(current.grade) }
}

// Match a whole range at one edge only. The remainder must still be one exact command.
const seconds = String.raw`(\d+(?:\.\d{1,3})?|[零一二两三四五六七八九十]{1,3})`
const interval = `(?:从)?第?${seconds}秒?(?:到|至|[-–~])第?${seconds}秒`
const leadingInterval = new RegExp(`^(?:选取|选中|的)?${interval}[，,]?`)
const trailingInterval = new RegExp(`(?:(?:右侧)?(?:视频|原片)的?)?${interval}$`)

/** @param movie - Retained source. @param selected - Current handles. @param input - One local instruction.
 * @returns New plan and the range affected in original seconds. */
export function moviePrompt(movie: MovieEdit,selected: Range,input: string) {
  if (!validAdjustment(movie)) throw Error('视频编辑记录损坏，请重新打开原件')
  const quote = /[「“"]([^「」“”"]+)[」”"]$/.exec(input)
  const text = compact(quote ? input.slice(0,quote.index) : input)
    .replace(/^右侧(?:的)?(?:这条)?视频/,'')
    .replace(/[，,]?(?:保留其余部分|保留剩余部分|其余部分不变|其余不变)$/,'')
  const whole = bounds(movie)
  const span = leadingInterval.exec(text) ?? trailingInterval.exec(text)
  let range = selected
  const full = /全片|整段视频/.test(text)
  const scoped = /选段|这段/.test(text)
  if (full && (scoped || span)) throw Error('请只指定全片或一个选段')
  if (full) range = whole
  if (span) {
    const [,start,end] = span
    if (!start || !end) throw Error('请指定完整的视频时间范围')
    range = { start:quantity(start),end:quantity(end) }
  }
  const verb = text.replace(span?.[0] ?? '', '').replace(/(?:这段|选段|全片|整段视频)/,'')
  const apply = (op:Change) => {
    const edit = splice(movie, range, op)
    if (op === 'keep' || op === 'remove') return { edit, range:bounds(edit), affected:range }
    return { edit, range, affected:range }
  }
  if (quote) {
    const caption = quote[1] ?? ''
    if (!/^(?:添加|加|加上|设置)字幕$/.test(verb) || !caption.trim() || Array.from(caption).length > 16 ||
      /[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(caption)) throw Error('请用「加字幕」加引号和 1 至 16 字')
    return apply({ caption:{ text:caption, position:'底部', tone:'白色' } })
  }
  const trim = /^(?:剪掉|删掉|去掉|剪去|删除|裁掉)(?:(?:右侧)?视频(?:的)?)?(开头|前面|片头|前|结尾|最后|末尾|片尾|后)([\d.零一二两三四五六七八九十百千万]+)秒$/.exec(verb)
  if (trim?.[1] && trim[2] && !span) {
    const delta = quantity(trim[2])
    if (!delta) throw Error('请指定要剪掉的秒数')
    const head = /开头|前|片头/.test(trim[1])
    if (!scoped && (range.start !== whole.start || range.end !== whole.end)) {
      throw Error('当前只选中一段。请指定「剪掉选段开头 1 秒」或「全片剪掉开头 1 秒」')
    }
    if (delta > range.end - range.start + 1e-8) throw Error('剪除时长超出当前范围')
    if (head) range = { start:range.start, end:Math.round((range.start+delta)*1000)/1000 }
    else range = { start:Math.round((range.end-delta)*1000)/1000, end:range.end }
    return apply('remove')
  }
  if (/^(?:保留|只保留)$/.test(verb)) return apply('keep')
  if (/^(?:删掉|删除|剪掉|剪去|去掉)$/.test(verb)) return apply('remove')
  if (/^(?:静音|去掉原声|恢复原声)$/.test(verb)) {
    return apply({ muted:verb !== '恢复原声' })
  }
  const speed = /^(?:(?:放慢|调整|加速|变速|减速)(?:至|到|为)?)?(\d+(?:\.\d+)?)(?:倍速?|×|x)$/i.exec(verb)
  if (speed || /^(?:放慢|减速|慢动作|半速|加速|恢复原速)$/.test(verb)) {
    let value = .5
    if (speed) value = Number(speed[1])
    else if (verb === '加速') value = 1.5
    else if (verb === '恢复原速') value = 1
    if (!rates.includes(value)) throw Error('支持 0.5、1、1.5 和 2 倍速')
    return apply({ speed:value })
  }
  const rangeHelp = span || /秒|保留|剪|删除|删掉|去掉/.test(verb)
    ? '视频一次只改一项。请指定一个时间范围，例如「只保留视频第 1 秒到第 4 秒」'
    : undefined
  return apply({ tune:tune(verb,rangeHelp) })
}

function object(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function number(value:unknown,min:number,max:number):value is number {
  return typeof value === 'number' && value >= min && value <= max
}
function validGrade(value:unknown):value is Grade {
  return object(value) && number(value.light,-50,50) && number(value.warm,-60,60)
    && number(value.saturation,-80,80) && number(value.zoom,100,180)
    && Object.values(value).every(Number.isInteger)
}
function validCaption(value:unknown) {
  return object(value) && typeof value.text === 'string' && !!value.text.trim() && Array.from(value.text).length <= 16
    && !/[<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value.text)
    && value.position === '底部' && value.tone === '白色'
}

/** @param value - Untrusted stored range. @param limits - Source bounds. @returns A nonempty interval inside retained bounds. */
export function validRange(value:unknown, limits:Range):value is Range & Record<string,unknown> {
  return object(value) && number(value.start,limits.start,limits.end) && number(value.end,value.start,limits.end)
    && value.end-value.start >= .1-1e-8
}

/** @param value - Untrusted local record. @returns Whether it is a supported, bounded source plan. */
export function validAdjustment(value:unknown):value is Adjustment {
  if (!object(value)) return false
  if (value.kind === 'picture') {
    return validGrade(value.grade) && frames.some(shape => shape === value.shape)
      && typeof value.title === 'string' && Array.from(value.title).length <= 40
  }
  if (value.kind !== 'movie' || !number(value.duration,.1,600) || !Array.isArray(value.cuts)
    || !value.cuts.length || value.cuts.length > 8) return false
  let start = 0
  let time = 0
  for (const raw of value.cuts as unknown[]) {
    if (!object(raw) || !validRange(raw,{ start,end:value.duration }) || !validGrade(raw.grade)
      || typeof raw.speed !== 'number' || !rates.includes(raw.speed)
      || raw.muted !== undefined && raw.muted !== true
      || raw.caption !== undefined && !validCaption(raw.caption)) return false
    const end = raw.end
    time += (end - raw.start) / raw.speed
    start = end
  }
  return time >= .1 - 1e-8 && time <= 600 + 1e-8
}
