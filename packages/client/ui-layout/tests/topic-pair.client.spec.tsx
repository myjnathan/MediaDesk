// @vitest-environment jsdom
/** A relation may identify two independent local works. It must never fork or rewrite either. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TopicPair } from '../src/client/TopicPair.tsx'
import type { Work } from '../src/client/studio-store.ts'
import type { Note } from '../src/client/draft-journal.ts'

const key = 'mediadesk.topic-pairs.v1'
const image: Work = { id: 'sample-0', channel: '小红书', revisions: [{ title: '山谷', body: '原文', tags: '', reviewed: false, version: 1 }] }
const film: Work = { ...image, id: 'film-a', revisions: [{ ...image.revisions[0]!, title: '日出', media: ['a.mp4'] }] }
const second = { ...film, id: 'film-b' }
const draft: Note = { id: film.id, base: film.id, channel: '抖音', kind: 'current', title: '正在改的日出', body: '', tags: '', version: 1 }
const works = [image, film, second]
const props = { current: image.id, works, notes: [], blocked: false, open: vi.fn() }
const button = (name: string) => screen.getByRole('button', { name })
const click = (name: string) => fireEvent.click(button(name))
function pick(id: string) {
  click('关联同题视频')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: id } })
}
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); props.open.mockClear() })

it('binds only explicitly chosen IDs even when titles match, opens both ways and unlinks without rewriting either work', () => {
  const original = JSON.stringify(works)
  const view = render(<TopicPair {...props} />)
  expect(localStorage.length).toBe(0)
  pick(second.id)
  const labels = screen.getAllByRole('option').map(el => el.textContent)
  expect(new Set(labels).size).toBe(3)
  expect(localStorage.length).toBe(0)
  click('确认关联')
  expect(props.open).not.toHaveBeenCalled()
  expect(localStorage.getItem(key)).toBe(JSON.stringify([[image.id, second.id]]))
  click('同题视频 · 日出')
  expect(props.open).toHaveBeenCalledWith(second.id)
  view.unmount()
  render(<TopicPair {...props} current={second.id} />)
  click('同题图文 · 山谷')
  expect(props.open.mock.calls).toEqual([[second.id], [image.id]])
  click('解除关联')
  expect(localStorage.getItem(key)).toBe('[]')
  expect(JSON.stringify(works)).toBe(original)
})

it('prefers an active note and its referenced revision, never substitutes another work when removed or changed', () => {
  const raw = JSON.stringify([[image.id, film.id]])
  localStorage.setItem(key, raw)
  const view = render(<TopicPair {...props} notes={[draft]} />)
  click('同题视频 · 正在改的日出')
  expect(props.open).toHaveBeenCalledWith(film.id)
  view.rerender(<TopicPair {...props} works={[image, second]} />)
  expect(screen.queryByRole('button', { name: /同题视频 ·/ })).toBeNull()
  view.rerender(<TopicPair {...props} notes={[{ ...draft, media: ['a.png'] }]} />)
  expect(screen.queryByRole('button', { name: /同题视频 ·/ })).toBeNull()
  expect(localStorage.getItem(key)).toBe(raw)
  view.rerender(<TopicPair {...props} notes={[draft]} blocked />)
  click('同题视频 · 正在改的日出')
  click('解除关联')
  expect(props.open).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(key)).toBe(raw)
})

it('offers no action for missing current, text, mixed media, or no opposite media', () => {
  const view = render(<TopicPair {...props} current="gone" />)
  expect(view.container.textContent).toBe('')
  for (const media of [[], ['a.md'], ['a.png'], ['a.png', 'a.mp4']]) {
    view.rerender(<TopicPair {...props} works={[image, film]} notes={[{ ...draft, media }]} />)
    expect(view.container.textContent).toBe('')
  }
})

it('reserves a paired target for its original even during deletion and preserves unrelated pairs', () => {
  localStorage.setItem(key, JSON.stringify([['removed', film.id]]))
  render(<TopicPair {...props} />)
  pick(second.id)
  expect(screen.getAllByRole('option').map(el => el.getAttribute('value'))).not.toContain(film.id)
  click('确认关联')
  expect(localStorage.getItem(key)).toBe(JSON.stringify([['removed', film.id], [image.id, second.id]]))
})

it('refuses to overwrite a concurrent selection or open a stale target', () => {
  render(<TopicPair {...props} />)
  pick(second.id)
  const next = JSON.stringify([[image.id, film.id]])
  localStorage.setItem(key, next)
  click('确认关联')
  expect(localStorage.getItem(key)).toBe(next)
  localStorage.setItem(key, '[]')
  click('同题视频 · 日出')
  expect(props.open).not.toHaveBeenCalled()
})

it.each(['{', '[["sample-0","film-a"],["sample-0","film-b"]]', '[["sample-0","sample-0"]]'])('fails closed on invalid links %s', (raw) => {
  localStorage.setItem(key, raw)
  render(<TopicPair {...props} />)
  expect(screen.getByRole('alert').textContent).toContain('同题关联')
  expect(localStorage.getItem(key)).toBe(raw)
  localStorage.setItem(key, '[]')
  click('重新读取')
  expect(button('关联同题视频')).toBeTruthy()
})

it('retains the explicit draft selection on failed writes and resets it on current change', () => {
  const note: Note = { ...draft, id: 'new', kind: 'fresh', media: ['b.mp4'] }
  const view = render(<TopicPair {...props} notes={[note]} />)
  pick(note.id)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error('quota') })
  click('确认关联')
  expect(screen.getByRole('alert').textContent).toContain('未保存')
  expect(localStorage.getItem(key)).toBeNull()
  expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe(note.id)
  view.rerender(<TopicPair {...props} notes={[note]} current={note.id} />)
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(button('关联同题图文')).toBeTruthy()
})

it('links a fresh video draft to a photo and keeps the link when saved under the same ID', () => {
  const note: Note = { ...draft, id: second.id, kind: 'fresh', media: ['b.mp4'] }
  const view = render(<TopicPair {...props} works={[image]} notes={[note]} current={note.id} />)
  click('关联同题图文')
  click('确认关联')
  expect(localStorage.getItem(key)).toBeNull()
  fireEvent.change(screen.getByRole('combobox'), { target: { value: image.id } })
  click('确认关联')
  view.rerender(<TopicPair {...props} />)
  click('同题视频 · 日出')
  expect(props.open.mock.calls).toEqual([[note.id]])
})

it('rechecks a selected target before binding and never falls back to a same-title candidate', () => {
  const view = render(<TopicPair {...props} />)
  pick(second.id)
  view.rerender(<TopicPair {...props} works={[image, film]} />)
  click('确认关联')
  expect(localStorage.getItem(key)).toBeNull()
  expect(screen.getByRole<HTMLSelectElement>('combobox').value).toBe('')
})
