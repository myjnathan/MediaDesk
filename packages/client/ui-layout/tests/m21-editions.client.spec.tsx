// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { persist, readShelf } from '../src/client/studio-store.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup() {
  vi.stubGlobal('crypto', webcrypto)
  const bridge = vi.fn(async (_request: { op: string }) => ({
    kind: 'accounts', current: 'default',
    options: [{ id: 'default', name: '山野摄影' }, { id: 'project', name: '山野摄影' }],
  }))
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const sessionId = 'one' as SessionId
  let receive!: (request: object) => void
  type Answer = { ok: boolean; data?: { revision: string; edition?: { account: string } } }
  const reply = vi.fn<(_id: string, result: Answer) => void>()
  vi.stubGlobal('mediaDeskStudio', {
    subscribe: (listener: typeof receive) => { receive = listener; return () => {} }, onCancel: () => () => {}, reply,
  })
  function send(args: object) {
    reply.mockClear()
    act(() => { receive({ args: { area: 'works', ...args }, sessionId, requestId: webcrypto.randomUUID(), expiresAt: Date.now() + 60000 }) })
    return reply.mock.calls[0]![1]
  }
  const useSessions: AppFrameProps['useSessions'] = select => select({
    ids: [sessionId], phase: 'ready', projectionsBySession: {},
    byId: { [sessionId]: { id: sessionId, displayTitle: '摄影', running: false, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1 } },
  })
  const layout = { useSessions, renderSlot: () => null } as AppFrameProps
  const shelf = readShelf()
  shelf.current = 'source'
  shelf.works.unshift({ id: 'source', channel: '小红书', revisions: [
    { version: 1, title: '小船', body: '给船头留白', tags: '#摄影', reviewed: false },
  ] })
  persist(readShelf(), shelf)
  const mount = () => render(<Studio page="创作" layout={layout} running={0} agenda={() => {}} materials={() => {}} back={() => {}}>
    {pane => pane}
  </Studio>)
  mount()
  return { mount, bridge, send }
}

async function open(label: string) {
  fireEvent.click(await screen.findByRole('button', { name: label }))
}

it('keeps edits separate in two identically named accounts and restores the selected edition', async () => {
  const { mount, bridge } = setup()
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  const first = readShelf().current
  expect(first).not.toBe('source')
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '船头留白' } })
  await open('保存版本')
  await open('分账号交付')
  await open('山野摄影 · 项目专用')
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe('小船')
  const second = readShelf().current
  expect(second).not.toBe(first)
  cleanup()
  mount()
  expect(readShelf().current).toBe(second)
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  expect(readShelf().current).toBe(first)
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe('船头留白')
  expect(readShelf().works.find(w => w.id === 'source')?.revisions[0]?.title).toBe('小船')
  expect(bridge.mock.calls.every(([c]) => c.op === 'accounts')).toBe(true)
})

it('binds a historical post to a chosen revision, imports once and forgets its evidence on revocation', async () => {
  const { mount } = setup()
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  const work = readShelf().current
  await open('分账号交付')
  fireEvent.change(screen.getByLabelText('平台帖子 ID'), { target: { value: 'note-12' } })
  await open('登记已发布的历史帖')
  const snapshot = {
    source: '摄影练习', date: '2026-12-30', records: [
      { work, platform: 'red', account: 'default', version: 1, post: 'note-12', attempts: 25, successes: 14 },
    ],
  }
  const input = () => screen.getByLabelText('选择反馈 JSON')
  expect(input()).toHaveProperty('disabled', true)
  async function load() {
    fireEvent.click(screen.getByLabelText('我有权使用这份反馈'))
    fireEvent.change(input(), { target: { files: [new File([JSON.stringify(snapshot)], 'photo.json')] } })
  }
  await load()
  await screen.findByText(/56%/)
  await load()
  await screen.findByText(/未重复计数/)
  expect(screen.queryByText(/翻转|构图对照/)).toBeNull()
  expect(screen.getByText('把练习加到当前稿 · 另存新版')).toHaveProperty('disabled', true)
  fireEvent.change(screen.getByLabelText('自己补充练习'), { target: { value: '换一组例子试试。' } })
  // Another window revoked the batch before its storage event reached this view.
  const key = 'mediadesk.edition-book.v1'
  const original = localStorage.getItem(key)!
  localStorage.setItem(key, JSON.stringify({ ...JSON.parse(original), batches: [] }))
  await open('把练习加到当前稿 · 另存新版')
  expect(readShelf().works.find(row => row.id === work)?.revisions).toHaveLength(1)
  expect(screen.queryByText(/56%/)).toBeNull()
  localStorage.setItem(key, original)
  act(() => { window.dispatchEvent(new StorageEvent('storage')) })
  await open('撤回这批反馈')
  cleanup()
  mount()
  await open('分账号交付')
  expect(screen.queryByText(/56%/)).toBeNull()
  expect(screen.getByText(/note-12/)).toBeTruthy()
})

it('retires late AI edits on account switch, merges intact fields, and undoes only the assistant change', async () => {
  const { send } = setup()
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  const a = readShelf().current
  const previous = send({ action: 'get', id: a }).data!
  await open('分账号交付')
  await open('山野摄影 · 项目专用')
  expect(send({ action: 'update', id: a, revision: previous.revision, title: '迟到的标题' }).ok).toBe(false)
  const b = readShelf().current
  const fresh = send({ action: 'get', id: b }).data!
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '我改的标题' } })
  send({ action: 'update', id: b, revision: fresh.revision, title: '建议', body: '对焦在船头' })
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe('我改的标题')
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('对焦在船头')
  await open('保留我的修改')
  await open('撤销小雀的文字修改')
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('给船头留白')
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe('我改的标题')
  expect(fresh.edition?.account).toBe('project')
})

it('parks an unfinished edit when switching to another existing account without copying it', async () => {
  setup()
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  await open('分账号交付')
  await open('山野摄影 · 项目专用')
  fireEvent.change(screen.getByLabelText('正文'), { target: { value: '暂时停在这' } })
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('给船头留白')
  await open('分账号交付')
  await open('山野摄影 · 项目专用')
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('暂时停在这')
})

it('restores a saved AI revision after remount by adding a new account revision', async () => {
  const { mount, send } = setup()
  await open('分账号交付')
  await open('山野摄影 · 默认账号')
  const id = readShelf().current
  const fresh = send({ action: 'get', id }).data!
  expect(send({ action:'update', id, revision:fresh.revision, title:'新的标题', body:'新的正文' }).ok).toBe(true)
  await open('保存版本')
  cleanup()
  mount()
  await open('版本 2')
  await open('恢复版本 1')
  const account = readShelf().works.find(w => w.id === id)!
  expect(account.revisions.map(r => [r.version,r.title,r.body])).toEqual([
    [3,'小船','给船头留白'],[2,'新的标题','新的正文'],[1,'小船','给船头留白'],
  ])
  expect(account.edition?.account).toBe('default')
})
