import { expect, it } from 'vitest'
import { advise, compose, usableRules } from '../src/client/creator-intent.ts'

it('respects use and explicit format across topics without assigning the inference to the author', () => {
  for (const topic of ['给新手讲小船留白', '给助教讲表格公式']) {
    expect(advise(topic + '，现场能查').format).toBe('图文速查卡')
    expect(advise(topic + '，看懂过程').format).toBe('分步演示')
    expect(advise(topic + '，看懂过程，但不要视频，只做图文').format).toBe('图文')
    expect(advise(topic + '，只要视频，现场能查').format).toBe('视频')
    expect(advise(topic).format).toBe('文字初稿')
  }
})
it('keeps optional references, inferred format and dissent separate and can withdraw a citation', () => {
  const brief = { words: '给助教讲表格公式，现场能查', evidence: '讲义第三页', dissent: '也可能是版本差异' }
  const prompt = compose(brief, [], '小红书')
  expect(prompt).toContain('作者原话')
  expect(prompt).toContain('小雀建议')
  expect(prompt).toContain('材料（待核实）')
  expect(prompt).toContain('异议')
  expect(compose({ ...brief, evidence: '' }, [], '小红书')).not.toContain('讲义第三页')
  expect(compose({ ...brief, words: '   ' }, [], '小红书')).toBe('')
})
it('does not learn from a one-off or use paused, disabled, unaccepted or unrelated rules', () => {
  const manual = { channel: '小红书' as const, kind: 'manual-x', accepted: true, text: '用短句', sources: [] }
  const book = { paused: false, rules: [manual, { ...manual, stopped:true }, { ...manual, accepted:false }, { ...manual, channel:'抖音' as const }] }
  expect(usableRules(book,'小红书')).toEqual([manual])
  expect(usableRules({ ...book, paused:true },'小红书')).toEqual([])
  const brief = { words: '只这次改成长句', evidence:'', dissent:'' }
  expect(compose(brief,[manual],'小红书')).not.toContain(manual.text)
  expect(compose({ ...brief, words:'整理例题' },[manual],'小红书')).toContain(manual.text)
  expect(book.rules).toHaveLength(4)
})

it.each([
  ['做成图文，不要做成视频', '图文'],
  ['不要做成视频', '文字初稿'],
  ['只做视频，不要图文', '视频'],
  ['不要做成图文，现场能查', '文字初稿'],
  ['不要演示，只要图文', '图文'],
  ['改成视频，别改成图文', '视频'],
])('honors rejected formats for %s', (request, format) => {
  expect(advise(request).format).toBe(format)
})

it('retains an explicit request to use an already selected preference only', () => {
  const selected = [{ kind: 'manual-1', channel: '小红书' as const, accepted: true, text: '先给结论', sources: [] }]
  const brief = { words: '这次也沿用我的写作偏好，做成视频', evidence: '', dissent: '' }
  expect(compose(brief, selected, '小红书')).toContain('先给结论')
  expect(compose(brief, [], '小红书')).not.toContain('先给结论')
  for (const words of ['这次不要沿用我的偏好', '只这次用长句', '临时例外', '不要沿用之前的偏好']) {
    expect(compose({ ...brief, words }, selected, '小红书')).not.toContain('先给结论')
  }
})

it('negates 不用做成视频 while keeping a quick-reference card', () => {
  expect(advise('不用做成视频，现场能查').format).toBe('图文速查卡')
})

it('negates 不需要图文 and returns a step-by-step demo for 跟着做', () => {
  expect(advise('不需要图文，跟着做').format).toBe('分步演示')
})

it('lets a later 改成图文 correct an earlier 拍成视频 intent', () => {
  expect(advise('本来拍成视频，后来改成图文').format).toBe('图文')
})

it('keeps selected preferences when the author says 按我的偏好来', () => {
  const selected = [{ kind: 'manual-1', channel: '小红书' as const, accepted: true, text: '先给结论', sources: [] }]
  expect(compose({ words: '按我的偏好来，整理例题', evidence: '', dissent: '' }, selected, '小红书')).toContain('先给结论')
})

it('treats 仅此一次 as a one-off that omits selected preferences', () => {
  const selected = [{ kind: 'manual-1', channel: '小红书' as const, accepted: true, text: '先给结论', sources: [] }]
  expect(compose({ words: '仅此一次，整理例题', evidence: '', dissent: '' }, selected, '小红书')).not.toContain('先给结论')
})

it('treats 这次 as a one-off that omits selected preferences', () => {
  const selected = [{ kind: 'manual-1', channel: '小红书' as const, accepted: true, text: '先给结论', sources: [] }]
  expect(compose({ words: '这次整理例题', evidence: '', dissent: '' }, selected, '小红书')).not.toContain('先给结论')
})

it('leaves selected rules out when the author declines them without saying 不要', () => {
  const selected = [{ kind: 'manual-1', channel: '小红书' as const, accepted: true, text: '先给结论', sources: [] }]
  for (const words of ['这次不按我的偏好来', '不保持写作偏好', '本次不想沿用之前的偏好', '这一次不采用账号偏好']) {
    expect(compose({ words, evidence: '', dissent: '' }, selected, '小红书')).not.toContain('先给结论')
  }
})
