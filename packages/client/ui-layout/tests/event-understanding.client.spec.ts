import { expect, it } from 'vitest'
import * as plan from '../src/client/event-plan.ts'

const rows = (entries: [string, string, string][]) =>
  entries.map(([start, end, text], i) => `${i + 1}\n${start} --> ${end}\n${text}`).join('\n\n')

it('T059 rejects warm-up, mic tests, slogans and ads with no highlights', () => {
  const cues = plan.parseCues(rows([
    ['00:00:01,000', '00:00:04,000', '主持人：欢迎大家来到最精彩的活动现场'],
    ['00:00:05,000', '00:00:08,000', '主持人：喂喂，麦克风测试一下，一二三'],
    ['00:00:09,000', '00:00:12,000', '主持人：让我们携手共创美好明天'],
    ['00:00:13,000', '00:00:16,000', '主持人：扫码关注公众号，领取限时优惠券'],
    ['00:00:17,000', '00:00:20,000', '主持人：欢迎大家来到最精彩的活动现场'],
    ['00:00:21,000', '00:00:24,000', '工作人员：现在试音，一二三'],
  ]), '现场', 300)
  const result = plan.analyse(cues)
  expect(result.highlights).toEqual([])
})

it('T059 recommends a grounded interview question and its substantive answer together', () => {
  const cues = plan.parseCues(rows([
    ['00:00:10,000', '00:00:13,000', '主持人：怎样拍雾？'],
    ['00:00:14,000', '00:00:22,000', '摄影师：把光圈调小，等雾散开再拍。'],
    ['00:00:23,000', '00:00:25,000', '主持人：谢谢。'],
  ]), '采访A', 100)
  expect(plan.analyse(cues).highlights).toEqual([cues[0]!.id, cues[1]!.id])
})

it('T059 keeps adjacent corrections and rebuttals inside the answer group', () => {
  const cues = plan.parseCues(rows([
    ['00:00:01,000', '00:00:03,000', '主持人：怎样拍雾？'],
    ['00:00:04,000', '00:00:09,000', '摄影师：把相机光圈调小，等雾散开再拍。'],
    ['00:00:10,000', '00:00:13,000', '摄影师：不对，刚才说错了，应该先测光再拍。'],
    ['00:00:14,000', '00:00:16,000', '主持人：我不同意，应该先擦镜头。'],
  ]), '采访B', 100)
  expect(plan.analyse(cues).highlights).toEqual(cues.map(c => c.id))
})

it('T059 does not pair a question with another source and skips unanswered questions', () => {
  const question = plan.parseCues(rows([
    ['00:00:01,000', '00:00:03,000', '主持人：怎样拍雾？'],
  ]), '甲片', 60)
  const other = plan.parseCues(rows([
    ['00:00:04,000', '00:00:06,000', '摄影师：雾很大。'],
  ]), '乙片', 60)
  expect(plan.analyse([...question, ...other]).highlights).toEqual([])
  const grounded = plan.parseCues(rows([
    ['00:00:01,000', '00:00:03,000', '主持人：怎样拍雾？'],
    ['00:00:04,000', '00:00:06,000', '摄影师：雾很大。'],
  ]), '甲片', 60)
  expect(plan.analyse(grounded).highlights).toEqual(grounded.map(c => c.id))
})

it('T059 dedups repeated subtitles across sources and keeps stable source order', () => {
  const second = plan.parseCues(rows([
    ['00:00:20,000', '00:00:22,000', '摄影师：先沿山脊走三百米再回头拍雾。'],
    ['00:00:10,000', '00:00:12,000', '摄影师：先沿山脊走三百米再回头拍雾。'],
  ]), '乙片', 60)
  const first = plan.parseCues(rows([
    ['00:00:05,000', '00:00:07,000', '摄影师：把相机贴近水面拍倒影。'],
    ['00:00:08,000', '00:00:10,000', '摄影师：先沿山脊走三百米再回头拍雾。'],
  ]), '甲片', 60)
  const result = plan.analyse([...second, ...first])
  expect(result.highlights).toEqual([second[1]!.id, first[0]!.id])
  expect(result.groups.map(g => g.source)).toEqual(['乙片', '甲片'])
})

it('T059 recommends a short actionable answer but not vague highlight wording', () => {
  const vague = plan.parseCues(rows([
    ['00:00:01,000', '00:00:03,000', '主持人：最关键的建议'],
  ]), '泛泛', 30)
  expect(plan.analyse(vague).highlights).toEqual([])
  const short = plan.parseCues(rows([
    ['00:00:31,000', '00:00:33,000', '摄影师：给船头留一点水。'],
  ]), '短句', 60)
  expect(plan.analyse(short).highlights).toEqual([short[0]!.id])
})

it('T059 keeps an adjacent correction attached to a standalone action', () => {
  const cues = plan.parseCues(rows([
    ['00:00:05,000', '00:00:08,000', '摄影师：把相机贴近水面拍倒影。'],
    ['00:00:09,000', '00:00:11,000', '摄影师：不对，应该是贴近岸边拍。'],
  ]), '纠正', 60)
  expect(plan.analyse(cues).highlights).toEqual(cues.map(c => c.id))
})

it('T059 ignores warm-up, mic checks and holding prompts without recommending actions', () => {
  const cues = plan.parseCues(rows([
    ['00:00:01,000', '00:00:05,000', '欢迎大家来到最精彩的活动现场！'],
    ['00:00:06,000', '00:00:10,000', '一二三，试一下麦克风。'],
    ['00:00:11,000', '00:00:15,000', '请各位稍等，马上开始。'],
  ]), '开场', 60)
  const result = plan.analyse(cues)
  expect(result.highlights).toEqual([])
  expect(result.groups).toEqual([])
})

it('T059 skips a question whose reply is an unknown non-answer', () => {
  const cues = plan.parseCues(rows([
    ['00:00:10,000', '00:00:13,000', '主持人：怎样拍雾？'],
    ['00:00:14,000', '00:00:17,000', '摄影师：嗯，我也不清楚。'],
  ]), '无答', 60)
  const result = plan.analyse(cues)
  expect(result.highlights).toEqual([])
  expect(result.groups).toEqual([])
})

it('T059 drops a question and answer withdrawn explicitly after the reply', () => {
  const cues = plan.parseCues(rows([
    ['00:00:10,000', '00:00:13,000', '主持人：怎样拍雾？'],
    ['00:00:14,000', '00:00:20,000', '摄影师：把相机的光圈调小，等雾散开再拍。'],
    ['00:00:21,000', '00:00:24,000', '摄影师：不对，刚才说错了，上一句请删掉。'],
  ]), '撤回', 60)
  const result = plan.analyse(cues)
  expect(result.highlights).toEqual([])
  expect(result.groups).toEqual([])
})

it('T059 drops a standalone action explicitly withdrawn afterwards', () => {
  const cues = plan.parseCues(rows([
    ['00:00:05,000', '00:00:08,000', '摄影师：把相机贴近水面拍倒影。'],
    ['00:00:09,000', '00:00:12,000', '摄影师：不对，刚才说错了，上一句请删掉。'],
  ]), '撤回行动', 60)
  const result = plan.analyse(cues)
  expect(result.highlights).toEqual([])
  expect(result.groups).toEqual([])
})

it('T059 does not swallow an unrelated following segment into an interview group', () => {
  const cues = plan.parseCues(rows([
    ['00:00:10,000', '00:00:13,000', '主持人：怎样拍雾？'],
    ['00:00:14,000', '00:00:19,000', '摄影师：把相机贴近水面拍倒影。'],
    ['00:00:20,000', '00:00:24,000', '主持人：今天现场来了很多朋友。'],
  ]), '相邻', 60)
  expect(plan.analyse(cues).groups.map(g => g.cueIds)).toEqual([[cues[0]!.id, cues[1]!.id]])
})

it('T059 does not label a long informal remark as field action', () => {
  const cues = plan.parseCues(rows([
    ['00:00:05,000', '00:00:12,000', '嘉宾：今天来了很多人，大家都很开心，我们一边看一边听，直到傍晚才回去。'],
  ]), '闲聊', 60)
  expect(plan.analyse(cues).highlights).toEqual([])
})

const cue = (source: string, id: string, start: number, end: number, text: string): plan.Cue =>
  ({ id, source, start, end, text, speaker: '' })

const interview = (source = '采访', start = 40, answer = 6) => [
  cue(source, source + '-q', start, start + 2, '主持人：怎样拍雾？'),
  cue(source, source + '-a', start + 3, start + 3 + answer, '摄影师：把相机的光圈调小，等雾散开再拍。'),
]
const manual = (id = 'manual', end = 25) => cue('手选', id, 0, end, '湖面很平静')

it('T060 skips an 8 second interview at 30 seconds and adds the whole group once at 60', () => {
  const cues = [...interview(), manual()]
  const skipped = plan.planRoughCut(cues, [manual().id], 30)
  expect(skipped.order).toEqual([manual().id])
  expect(skipped.added).toEqual([])
  const added = plan.planRoughCut(cues, [manual().id], 60)
  expect(added.order).toEqual([manual().id, '采访-q', '采访-a'])
  expect(added.added).toEqual(['采访-q', '采访-a'])
  const again = plan.planRoughCut(cues, added.order, 60)
  expect(again.order).toEqual(added.order)
  expect(again.added).toEqual([])
})

it('T060 leaves an over-budget manual selection unchanged and explains it', () => {
  const long = manual('long', 35)
  const result = plan.planRoughCut([...interview(), long], [long.id], 30)
  expect(result.order).toEqual([long.id])
  expect(result.added).toEqual([])
  expect(result.message).toContain('30')
  expect(result.message).toContain('保持原状')
})

it('T060 never completes a partial group or duplicates an already selected group', () => {
  const cues = interview()
  const partial = plan.planRoughCut(cues, ['采访-q'], 90)
  expect(partial.order).toEqual(['采访-q'])
  expect(partial.added).toEqual([])
  const full = plan.planRoughCut(cues, ['采访-q', '采访-a'], 90)
  expect(full.order).toEqual(['采访-q', '采访-a'])
  expect(full.added).toEqual([])
})

it('T060 skips a whole interview that exceeds the remaining budget instead of splitting it', () => {
  const cues = [
    cue('采访', 'long-q', 40, 60, '主持人：怎样拍雾？'),
    cue('采访', 'long-a', 61, 81, '摄影师：把相机的光圈调小，等雾散开再拍。'),
  ]
  const result = plan.planRoughCut(cues, [], 30)
  expect(result.order).toEqual([])
  expect(result.added).toEqual([])
})

it('T060 prefers complete interviews over standalone actions and preserves source order', () => {
  const action = cue('甲', 'action', 0, 10, '摄影师：先沿山脊走三百米再回头拍雾。')
  const cues = [action, ...interview('乙', 20, 5)]
  const result = plan.planRoughCut(cues, [], 8)
  expect(result.order).toEqual(['乙-q', '乙-a'])
  const ordered = plan.planRoughCut([
    cue('甲', 'first', 0, 4, '摄影师：先沿山脊走三百米再回头拍雾。'),
    cue('乙', 'second', 0, 4, '摄影师：把相机贴近水面拍倒影。'),
  ], [], 60)
  expect(ordered.order).toEqual(['first', 'second'])
})

it('T060 selects groups by priority but appends chosen groups in source order after manual cuts', () => {
  const action = cue('甲', 'action', 0, 5, '摄影师：把相机贴近水面拍倒影。')
  const cues = [action, ...interview('乙', 20, 5), manual('manual', 3)]
  const result = plan.planRoughCut(cues, ['manual'], 60)
  expect(result.order).toEqual(['manual', 'action', '乙-q', '乙-a'])
  expect(result.added).toEqual(['action', '乙-q', '乙-a'])
})

it('T060 skips a group whose half is hidden by search, and skips an oversized group', () => {
  const cues = interview()
  const hidden = plan.planRoughCut(cues, [], 60, new Set(['采访-q']))
  expect(hidden.order).toEqual([])
  expect(hidden.added).toEqual([])
  const shown = plan.planRoughCut(cues, [], 60, new Set(['采访-q', '采访-a']))
  expect(shown.order).toEqual(['采访-q', '采访-a'])
  const limited = plan.planRoughCut([
    cue('甲', 'big', 0, 12, '摄影师：先沿山脊走三百米再回头拍雾。'),
    cue('乙', 'small', 0, 10, '摄影师：把相机贴近水面拍倒影。'),
  ], [], 20)
  expect(limited.order).toEqual(['big'])
  expect(limited.added).toEqual(['big'])
  expect(limited.order.reduce((sum, id) => sum + (id === 'big' ? 12 : 10), 0)).toBeLessThanOrEqual(20)
})
