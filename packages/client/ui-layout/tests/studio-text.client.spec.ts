import { describe, expect, it } from 'vitest'
import { documentDraft, previewCopy, occurrences, replaceDraft, styleDraft } from '../src/client/studio-text.ts'

describe('working with source text', () => {
  it('keeps ordinary text intact and splits the heading only for Markdown with a body', () => {
    expect(documentDraft('春.md', ' #  溪水 \n\n江南')).toEqual({ title: '溪水', body: '江南', tags: '' })
    expect(documentDraft('新手笔记.txt', '# 溪水\n江南').body).toBe('# 溪水\n江南')
    expect(documentDraft('课件.pptx', '第一章').title).toBe('课件')
    expect(documentDraft('标题.md', '# 第一章').body).toBe('# 第一章')
    expect(() => documentDraft('a.md', ' ')).toThrow()
    expect(() => documentDraft('a.md', 'a'.repeat(50001))).toThrow()
  })
  it('replaces literally without reinterpreting replacement syntax or growing without bound', () => {
    expect(occurrences('ababa', 'aba')).toBe(1)
    expect(occurrences('ababa', '')).toBe(0)
    expect(replaceDraft('.*  .*', '.*', '$&')).toBe('$&  $&')
    expect(() => replaceDraft('水'.repeat(60000), '水', '山'.repeat(40))).toThrow()
    expect(() => replaceDraft('水'.repeat(90000), '水', '山'.repeat(10))).toThrow()
  })
  it('works on the selected text for emphasis and the current line for headings', () => {
    expect(styleDraft('a\nword', 2, 6, 'bold')).toBe('a\n**word**')
    expect(styleDraft('a\nword', 4, 5, 'heading')).toBe('a\n## word')
    expect(styleDraft('a\nword', 0, 6, 'quote')).toBe('> a\n> word')
  })
})

it('saves editable previews as bounded text copies without executable markup', () => {
  expect(previewCopy('稿件.MD', '标题')).toEqual({ op: 'write', format: 'md', text: '标题' })
  expect(previewCopy('附件.html', '<script>')).toEqual({ op: 'write', format: 'txt', text: '<script>' })
  expect(() => previewCopy('稿件.txt', '  ')).toThrow()
  expect(() => previewCopy('稿件.txt', '字'.repeat(799999))).toThrow()
})
