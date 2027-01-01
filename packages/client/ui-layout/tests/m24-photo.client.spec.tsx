// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { persist, readShelf } from '../src/client/studio-store.ts'
import { readJournal } from '../src/client/draft-journal.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function setup() {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('URL', class extends URL { static override createObjectURL() { return 'blob:copy' } static override revokeObjectURL() {} })
  const decode = vi.fn(async () => ({ close() {} }))
  vi.stubGlobal('createImageBitmap', decode)
  const file = () => 'MediaDesk-' + webcrypto.randomUUID() + '.png'
  const first = file(), second = file(), edited = file()
  const bytes = new Uint8Array([1, 2])
  const editor = vi.fn(async ({ op }: { op: string }) => ({ ok: true, name: 'copy.png', changed: op === 'photo-read', bytes }))
  vi.stubGlobal('mediaDeskEditor', editor)
  const media = vi.fn(async ({ op }: { op: string }) => op === 'image' ? { ok: true, file: edited } : { ok: true, bytes })
  vi.stubGlobal('mediaDeskMedia', media)
  const sessionId = 'one' as SessionId
  const useSessions: AppFrameProps['useSessions'] = select => select({
    ids: [sessionId], phase: 'ready', projectionsBySession: {},
    byId: { [sessionId]: { id: sessionId, displayTitle: '摄影', running: false, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1 } },
  })
  const layout = { useSessions, renderSlot: () => null } as AppFrameProps
  const shelf = readShelf()
  shelf.current = 'source'
  shelf.works.unshift({ id: 'source', channel: '小红书', revisions: [
    { version: 1, title: '小船', body: '给船头留白', tags: '#摄影', reviewed: false, media: [first, second] },
  ] })
  persist(readShelf(), shelf)
  const mount = () => render(<Studio page="创作" layout={layout} running={0} agenda={() => {}} materials={() => {}} back={() => {}}>
    {pane => pane}
  </Studio>)
  mount()
  return { first, second, edited, editor, decode, media, mount }
}

async function open() {
  fireEvent.click(await screen.findByText('跨软件修图'))
  fireEvent.click(await screen.findByText('用预览打开副本'))
  await screen.findByText('读回手改')
}

it('resumes a saved checkout, merges new copy and undoes just that image', async () => {
  const { first, second, edited, editor, mount } = setup()
  await open()
  cleanup()
  mount()
  fireEvent.click(await screen.findByText('跨软件修图'))
  fireEvent.change(screen.getByLabelText('正文'), { target: { value: '水上的线条' } })
  fireEvent.click(await screen.findByText('读回手改'))
  const undo = await screen.findByText('撤销本次接续')
  expect(editor.mock.calls[1]?.[0]).toMatchObject({ ...editor.mock.calls[0]?.[0], op: 'photo-read' })
  expect(readJournal(localStorage).entries[0]).toMatchObject({ body: '水上的线条', media: [edited, second] })
  fireEvent.click(undo)
  expect(readJournal(localStorage).entries[0]).toMatchObject({ body: '水上的线条', media: [first, second] })
})

it('ignores a delayed checkout after switching away during decode', async () => {
  const { decode, media } = setup()
  await open()
  const wait = Promise.withResolvers<{ close(): void }>()
  decode.mockReturnValueOnce(wait.promise)
  await act(async () => { fireEvent.click(screen.getByText('读回手改')) })
  expect(decode).toHaveBeenCalledOnce()
  cleanup()
  await act(async () => { wait.resolve({ close() {} }) })
  expect(media.mock.calls.some(([r]) => r.op === 'image')).toBe(false)
  expect(readJournal(localStorage).entries).toHaveLength(0)
})
