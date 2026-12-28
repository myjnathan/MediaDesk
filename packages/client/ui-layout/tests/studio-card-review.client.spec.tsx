// @vitest-environment jsdom
/** Expiry ends the tool request. A later save is a fresh local decision. */
import { File as NativeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { StudioRequests } from '../src/client/StudioRequests.tsx'
import { planStudio } from '../src/client/studio-actions.ts'
import { readShelf, persist } from '../src/client/studio-store.ts'
import { readJournal } from '../src/client/draft-journal.ts'
import * as cards from '../src/client/render-card.ts'

const input = { area: 'works', action: 'create', channel: '小红书', title: '十二个问题', body: '请逐条核对', tags: '#创作',
  cards: Array.from({ length: 12 }, (_, i) => '标题' + String(i + 1) + '\n正文') }
const files = input.cards.map((_, i) => 'MediaDesk-11111111-1111-4111-8111-' + String(i).padStart(12,'0') + '.png')

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('File', NativeFile)
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('Image', class { naturalWidth = 1; naturalHeight = 1; async decode() {} })
  vi.stubGlobal('URL', { createObjectURL: () => webcrypto.randomUUID(), revokeObjectURL: vi.fn() })
  vi.spyOn(cards, 'renderCard').mockImplementation(async (_, index) => {
    const bytes = new Uint8Array(50)
    bytes.set([137,80,78,71,13,10,26,10,index])
    bytes.set([0,0,0,0,73,69,78,68,174,66,96,130],38)
    return new File([bytes], index + '.png')
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })

async function open() {
  const reply = vi.fn()
  const changed = vi.fn()
  let receive!: (r: object) => void
  let withdraw!: (id: string) => void
  vi.stubGlobal('mediaDeskStudio', {
    subscribe: (fn: typeof receive) => { receive = fn; return () => {} },
    onCancel: (fn: typeof withdraw) => { withdraw = fn; return () => {} }, reply,
  })
  const media = vi.fn(async ({ bytes }: { bytes: Uint8Array }) => ({ ok:true, file:files[bytes[8]!] }))
  vi.stubGlobal('mediaDeskMedia', media)
  const active = vi.fn(async () => ({ ok: true }))
  vi.stubGlobal('mediaDeskProjects', active)
  const prepare = (args: unknown) => planStudio(args, { shelf:readShelf(), journal:readJournal(localStorage), changed })
  const component = (id: SessionId) => {
    const useSessions: AppFrameProps['useSessions'] = select => select({
      ids:[id], phase:'ready', projectionsBySession:{},
      byId:{ [id]:{ id, displayTitle:'项目', running:true, retainedBy:{ mainView:1 }, blank:false, updatedAt:1 } },
    })
    return <StudioRequests layout={{ useSessions }} blocked={false} prepare={prepare} />
  }
  const view = render(component('session' as SessionId))
  const send = (requestId: string) => act(() => { receive({ requestId, args: input, sessionId:'session', expiresAt: Date.now()+120000 }) })
  await act(async () => { send('a') })
  return { reply, media, changed, active, send, withdraw: () => act(() => { withdraw('a') }),
    switchSession: () => { view.rerender(component('other' as SessionId)) } }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const expire = () => act(() => { vi.advanceTimersByTime(120001) })

it('retains all twelve pages across expiry, a late cancel and a model retry, then saves exactly once locally', async () => {
  const a = await open()
  click('第 12 张配图')
  expire()
  expect(a.reply).toHaveBeenCalledExactlyOnceWith('a',expect.objectContaining({ ok:false }))
  a.withdraw()
  a.send('retry')
  expect(screen.getByText('12 / 12')).toBeTruthy()
  expect(screen.getByText(/未保存/)).toBeTruthy()
  expect(a.media).not.toHaveBeenCalled()
  expect(cards.renderCard).toHaveBeenCalledTimes(12)
  vi.useRealTimers()
  click('保存到本机 · 12 张')
  await waitFor(() => expect(a.changed).toHaveBeenCalledOnce())
  expect(a.media).toHaveBeenCalledTimes(12)
  expect(readShelf().works[0]?.revisions[0]).toMatchObject({ body: input.body, title: input.title, media: files })
  expect(a.active).toHaveBeenCalledWith({ op: 'active' })
  a.send('late-retry')
  expect(screen.queryByRole('region', { name:'确认工作室操作' })).toBeNull()
  expect(a.reply.mock.calls.every(([, response]) => response.ok === false)).toBe(true)
})

it.each(['cancel', 'withdraw', 'switch', 'stale'])('refuses an unapproved local card save after %s', async (action) => {
  const a = await open()
  if (action === 'withdraw') a.withdraw()
  expire()
  if (action === 'cancel') click('取消')
  if (action === 'switch') a.switchSession()
  if (action === 'stale') {
    const shelf = readShelf()
    persist(shelf, shelf)
    click('保存到本机 · 12 张')
    expect(screen.getByRole('alert').textContent).toContain('变化')
  } else expect(screen.queryByRole('region',{ name:'确认工作室操作' })).toBeNull()
  expect(a.media).not.toHaveBeenCalled()
  expect(a.changed).not.toHaveBeenCalled()
})

it('keeps the live confirmation route for twelve cards', async () => {
  const a = await open()
  vi.useRealTimers()
  click('确认保存 · 12 张')
  await waitFor(() => expect(a.changed).toHaveBeenCalledOnce())
  expect(a.reply).toHaveBeenCalledExactlyOnceWith('a', expect.objectContaining({ ok:true }))
})

it('requires a fresh local click if a foreground check outlives the tool and never exports the same pages twice', async () => {
  const a = await open()
  const waiting = Promise.withResolvers<{ ok:boolean }>()
  a.active.mockReturnValueOnce(waiting.promise)
  vi.useRealTimers()
  click('确认保存 · 12 张')
  await waitFor(() => expect(a.media).toHaveBeenCalledTimes(12))
  vi.spyOn(Date,'now').mockReturnValue(Date.now()+120001)
  await act(async () => { waiting.resolve({ ok:true }); await waiting.promise })
  expect(a.changed).not.toHaveBeenCalled()
  expect(a.reply).toHaveBeenCalledExactlyOnceWith('a', expect.objectContaining({ ok:false }))
  click('保存到本机 · 12 张')
  await waitFor(() => expect(a.changed).toHaveBeenCalledOnce())
  expect(a.media).toHaveBeenCalledTimes(12)
  expect(a.reply).toHaveBeenCalledOnce()
})

it('prevents an old project from accepting the last reply after the foreground changes', async () => {
  const a = await open()
  expire()
  a.active.mockResolvedValue({ ok:false })
  vi.useRealTimers()
  click('保存到本机 · 12 张')
  expect((await screen.findByRole('alert')).textContent).toContain('切换')
  expect(a.changed).not.toHaveBeenCalled()
  expect(a.reply).toHaveBeenCalledOnce()
  a.active.mockResolvedValue({ ok:true })
  click('保存到本机 · 12 张')
  await waitFor(() => expect(a.changed).toHaveBeenCalledOnce())
  expect(a.media).toHaveBeenCalledTimes(12)
})

it('ends the original wait before the outer timeout and never revives a withdrawn live request', async () => {
  const a = await open()
  act(() => { vi.advanceTimersByTime(114999) })
  expect(a.reply).not.toHaveBeenCalled()
  act(() => { vi.advanceTimersByTime(1) })
  expect(a.reply).toHaveBeenCalledExactlyOnceWith('a',expect.objectContaining({ ok:false }))
  a.withdraw()
  click('取消')
  expect(a.reply).toHaveBeenCalledOnce()
  expect(a.media).not.toHaveBeenCalled()
})
