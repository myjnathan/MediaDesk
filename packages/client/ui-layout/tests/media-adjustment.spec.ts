import { expect, it } from 'vitest'
import { bounds, cleanMovie, cleanPhoto, mediaInstruction, moviePrompt, outputTime, photoPrompt, photoTarget } from '../src/client/media-adjustment.ts'

it('keeps the original clock while trimming and splitting an already graded cut', () => {
  const original = cleanMovie(18)
  const first = moviePrompt(original,bounds(original),'剪掉开头 2 秒')
  const second = moviePrompt(first.edit,first.range,'剪掉开头 0.5 秒')
  expect(outputTime(second.edit)).toBe(15.5)
  const grade = moviePrompt(second.edit,second.range,'6 到 9 秒调暖一点')
  const speed = moviePrompt(grade.edit,grade.range,'半速')
  const sub = moviePrompt(speed.edit,speed.range,'加字幕「山谷的晨光」')
  expect(sub.edit.cuts.map(c => [c.start,c.end,c.speed,c.grade.warm,c.caption?.text])).toEqual([
    [2.5,6,1,0,undefined], [6,9,.5,25,'山谷的晨光'], [9,18,1,0,undefined],
  ])
  expect(outputTime(sub.edit)).toBe(18.5)
  const remove = moviePrompt(sub.edit,sub.range,'删掉 10 到 12 秒')
  expect(outputTime(remove.edit)).toBe(16.5)
  expect(outputTime(original)).toBe(18)
  expect(grade.edit.cuts[1]?.speed).toBe(1)
  expect(() => moviePrompt(remove.edit,remove.range,'10 到 12 秒放慢')).toThrow()
})

it.each(['剪掉开头 20 秒','剪掉结尾30秒','剪掉开头1秒和结尾2秒','剪掉开头0秒','6到20秒放慢','全片静音1到2秒','加字幕「」','0.01倍'])(
  'refuses ambiguous, unsupported or out-of-range video instructions: %s', (request) => {
    const source = cleanMovie(18)
    expect(() => moviePrompt(source,bounds(source),request)).toThrow()
  })

it('applies image operations successively to one target and does not change the quoted words', () => {
  const item = photoTarget('第三张调暖一点',0)
  expect(item.index).toBe(2)
  const first = photoPrompt(cleanPhoto,item.text)
  const crop = photoPrompt(first,'裁成 1:1')
  const add = photoPrompt(crop,'加字「清晨 第三张 1:1」')
  expect(add).toMatchObject({ shape:'1:1', grade:{ warm:25 }, title:'清晨 第三张 1:1' })
  expect(cleanPhoto.grade.warm).toBe(0)
  expect(() => photoPrompt(add,'不要裁成 9:16')).toThrow()
  expect(() => photoPrompt(add,'提亮12% 再加暖')).toThrow()
})

it('keeps mute inside selected source time until the user explicitly chooses the whole clip', () => {
  const initial = cleanMovie(18)
  const selected = { start:6,end:9 }
  const local = moviePrompt(initial,selected,'静音')
  expect(local.edit.cuts.map(c => [c.start,c.end,c.muted ?? false])).toEqual([
    [0,6,false], [6,9,true], [9,18,false],
  ])
  const restored = moviePrompt(local.edit,local.range,'恢复原声')
  expect(restored.edit.cuts).toEqual(initial.cuts)
  const whole = moviePrompt(local.edit,selected,'全片静音')
  expect(whole.range).toEqual({ start:0,end:18 })
  expect(whole.edit.cuts).toMatchObject([{ start:0,end:18,muted:true }])
  expect(moviePrompt(initial,bounds(initial),'6到9秒静音').edit).toEqual(local.edit)
  expect(() => moviePrompt(initial,selected,'剪掉开头1秒')).toThrow()
  expect(() => moviePrompt(initial,selected,'这段调亮全片')).toThrow()
  expect(moviePrompt(initial,selected,'全片剪掉开头1秒').edit.cuts).toMatchObject([{ start:1,end:18 }])
  expect(moviePrompt(initial,selected,'剪掉选段开头1秒').edit.cuts).toMatchObject([{ start:0,end:6 },{ start:7,end:18 }])
})

it.each([['二十',20],['十三',13],['十',10],['两',2],['九十九',99]] as const)(
  'parses %s seconds as a complete quantity without concatenating digit names', (value,seconds) => {
    const movie = cleanMovie(300)
    const next = moviePrompt(movie,bounds(movie),'剪掉开头' + value + '秒')
    expect(outputTime(next.edit)).toBe(300 - seconds)
  })
it.each(['一二','十二3','二十3','一十十','零一','二百三十','一百零一'])(
  'refuses unsupported, malformed or mixed Chinese trim amounts: %s', (value) => {
    const movie = cleanMovie(600)
    expect(() => moviePrompt(movie,bounds(movie),'剪掉结尾' + value + '秒')).toThrow()
  })

it('retains the original timebase in a JSON round trip of a graded and retimed source plan', () => {
  const original = cleanMovie(18)
  const trimmed = moviePrompt(original,bounds(original),'剪掉开头2.5秒')
  const slow = moviePrompt(trimmed.edit,trimmed.range,'6到9秒半速')
  const warm = moviePrompt(slow.edit,slow.range,'调暖一点')
  const restored = JSON.parse(JSON.stringify(warm)) as typeof warm
  expect(restored.range).toEqual({ start:6,end:9 })
  expect(outputTime(restored.edit)).toBe(18.5)
  expect(outputTime(moviePrompt(restored.edit,restored.range,'删掉选段').edit)).toBe(12.5)
})

it('refuses malformed input plans before applying another edit to them', () => {
  const valid = cleanMovie(18)
  const cut = valid.cuts[0]
  if (!cut) throw Error('test fixture')
  for (const cuts of [
    [{ ...cut,end:19 }], [{ ...cut,speed:3 }], [{ ...cut,grade:{ ...cut.grade,zoom:300 } }],
    [{ ...cut,end:12 },{ ...cut,start:9 }], [{ ...cut,muted:'false' }],
  ]) {
    const corrupt = { ...valid,cuts } as typeof valid
    expect(() => moviePrompt(corrupt,{ start:6,end:9 },'选段调暖一点')).toThrow(/记录/)
  }
})

it('M13 validates a numbered removal against the supplied file and rejects contradictory or combined instructions',() => {
  expect(mediaInstruction('删除第二张',1)).toEqual({ remove:true })
  expect(mediaInstruction('请把第 2 页删掉',1)).toEqual({ remove:true })
  expect(mediaInstruction('第一张调暖一点',0)).toEqual({ remove:false,text:'调暖一点' })
  for (const request of ['第一张调暖一点','删除第一张','删除第 0 页','删除第二张和第三张','删除整稿','移除所有图片']) {
    expect(() => mediaInstruction(request,1)).toThrow()
  }
})

it('M13 binds a page number to the album even if a different page is currently selected',() => {
  expect(photoTarget('第二页调暖一点',0)).toEqual({ index:1,text:'调暖一点' })
})

it('accepts a trim request with an explicit right pane and a keep-the-rest qualifier', () => {
  const movie = cleanMovie(18)
  const result = moviePrompt(movie,bounds(movie),'把右侧视频剪掉开头 2 秒，保留其余部分')
  expect(result.edit.cuts.map(c => [c.start,c.end])).toEqual([[2,18]])
  expect(moviePrompt(movie,bounds(movie),'剪掉视频开头 2 秒，保留其余部分')).toEqual(result)
  expect(() => moviePrompt(movie,bounds(movie),'把右侧视频剪掉开头 2 秒，保留前三秒')).toThrow()
})

it.each([
  '只保留视频第1秒到第4秒',
  '请只保留视频的第 1 秒至第 4 秒。',
  '只保留从第一秒到第四秒',
  '把右侧视频第1秒到第4秒，保留',
  '请把视频的第1秒至第4秒保留',
  '保留原片第1至4秒',
  '只保留1到4秒',
])('keeps source seconds 1–4 of a seven-second movie for %s', (input) => {
  const movie = cleanMovie(7)
  const result = moviePrompt(movie,bounds(movie),input)
  expect(result.affected).toEqual({ start:1,end:4 })
  expect(result.range).toEqual({ start:1,end:4 })
  expect(result.edit.cuts).toMatchObject([{ start:1,end:4,speed:1 }])
  expect(outputTime(result.edit)).toBe(3)
  expect(outputTime(movie)).toBe(7)
})

it('honors the retained source limits, manual selection and minimum clip size', () => {
  const movie = cleanMovie(7)
  const manual = { start:2,end:5 }
  expect(moviePrompt(movie,manual,'只保留选段').range).toEqual(manual)
  expect(moviePrompt(movie,manual,'保留第0秒到第0.1秒').range).toEqual({ start:0,end:.1 })
  const last = moviePrompt(movie,manual,'保留视频第6.9秒到第7秒')
  expect(outputTime(last.edit)).toBe(.1)
  expect(() => moviePrompt(last.edit,last.range,'只保留视频第1秒到第4秒')).toThrow(/范围/)
  const removed = moviePrompt(movie,manual,'剪掉视频第1秒至第4秒')
  expect(removed.edit.cuts.map(c => [c.start,c.end])).toEqual([[0,1],[4,7]])
  expect(() => moviePrompt(removed.edit,removed.range,'只保留视频第1秒到第4秒')).toThrow(/已剪|已经剪除/)
})

it.each([
  '不要只保留视频第1秒到第4秒','只保留视频第-1秒到第4秒','只保留视频第4秒到第1秒',
  '只保留视频第4秒到第4秒','只保留视频第1秒到第1.099秒','只保留视频第1秒到第7.1秒',
  '只保留视频第1秒到第4秒并调暖','保留第1秒到第4秒和第5秒到第6秒','保留视频第1秒到',
  '第1秒到第4秒不要静音','保留视频第1秒到第4秒全片','只保留视频第一2秒到第4秒',
])('rejects unsafe video ranges with a video-specific message for %s', (input) => {
  const movie = cleanMovie(7)
  expect(() => moviePrompt(movie,bounds(movie),input)).toThrow(/范围|请只指定|视频|时间|选段/)
  expect(movie.cuts).toMatchObject([{ start:0,end:7 }])
})
