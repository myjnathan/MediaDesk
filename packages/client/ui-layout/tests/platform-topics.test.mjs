import test from 'node:test'
import assert from 'node:assert/strict'
import { handoffText } from '../src/client/platform-topics.ts'

const TOPIC_COUNT_RE = /#[^#\s]+/gu

const countTopics = (text) => (text.match(TOPIC_COUNT_RE) ?? []).length

test('formats DeepSeek bare tag list for red and douyin without mutating revision', () => {
  const revision = Object.freeze({
    title: '逆光街拍',
    body: '  黄昏光影柔和，保留原始空行。\n\n第二段  ',
    tags: '摄影、构图',
  })

  for (const platform of ['red', 'douyin']) {
    const post = handoffText(platform, revision.body, revision.tags)
    assert.equal(post, `${revision.body}\n\n#摄影 #构图`)
    assert.equal(countTopics(post), 2)
  }

  assert.deepEqual(revision, {
    title: '逆光街拍',
    body: '  黄昏光影柔和，保留原始空行。\n\n第二段  ',
    tags: '摄影、构图',
  })
})

test('supports single bare tag, comma/Chinese delimiters, repeats, order, and mixed-case', () => {
  assert.equal(handoffText('red', '正文', '摄影'), '正文\n\n#摄影')
  assert.equal(handoffText('douyin', '正文', 'StreetPhoto'), '正文\n\n#StreetPhoto')
  assert.equal(handoffText('red', '', '摄影、构图'), '#摄影 #构图')
  assert.equal(handoffText('red', '正文', '构图，摄影，构图'), '正文\n\n#构图 #摄影 #构图')
  assert.equal(
    handoffText('douyin', '正文', 'StreetPhoto, 35mm; FujiFilm；StreetPhoto'),
    '正文\n\n#StreetPhoto #35mm #FujiFilm #StreetPhoto',
  )
})

test('preserves literal hashtags, author spacing, empty inputs, and other platforms', () => {
  assert.equal(handoffText('red', '正文', '#摄影 #构图'), '正文\n\n#摄影 #构图')
  assert.equal(handoffText('douyin', '正文', '#StreetPhoto  #35mm #StreetPhoto'), '正文\n\n#StreetPhoto  #35mm #StreetPhoto')
  assert.equal(handoffText('red', '正文', '   '), '正文\n\n   ')
  assert.equal(handoffText('red', '', ''), '')

  for (const platform of ['wechat', 'bilibili', 'xiaohongshu', 'RED', '']) {
    assert.equal(handoffText(platform, '正文', '摄影、构图'), '正文\n\n摄影、构图')
  }
})

test('never reconstructs hashtags from body prose', () => {
  const body = '今天聊摄影、构图与光线，不自动生成话题。'
  assert.equal(handoffText('red', body, ''), body)
  assert.equal(countTopics(handoffText('douyin', body, '')), 0)
})

test('does not rewrite ambiguous text, URLs, punctuation, emojis, native topics, or spaced terms', () => {
  const untouchedCases = [
    '#摄影笔记[话题]#',
    'C#',
    '#123ABC+',
    'C++',
    'f/1.8',
    '摄影！',
    '摄影/构图',
    'https://example.com/photo',
    'https://example.com, 摄影',
    'example.com',
    '📷',
    '摄影📷',
    '📷、构图',
    'street photo',
    '摄影 构图',
    'street photo, portrait',
    '摄影\u3000构图',
    '#摄影 构图',
    '标签：摄影、构图',
    '今天拍了照。',
    '摄影、',
    '、摄影',
    '摄影、、构图',
    '摄影\n构图',
    '123',
    '1, 2, 3',
  ]

  for (const tags of untouchedCases) {
    assert.equal(handoffText('red', '正文', tags), `正文\n\n${tags}`)
    assert.equal(handoffText('douyin', '正文', tags), `正文\n\n${tags}`)
  }
})
