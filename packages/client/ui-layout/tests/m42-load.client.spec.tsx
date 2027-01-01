// @vitest-environment jsdom
import { File as NodeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CreatorAccounts } from '../src/client/CreatorAccounts.tsx'
import { EditionDesk } from '../src/client/EditionDesk.tsx'
import { useHandoffPreview } from '../src/client/useHandoffPreview.ts'
import type { Work } from '../src/client/studio-store.ts'

const readCopyMock = vi.hoisted(() => vi.fn<(file: string) => Promise<NodeFile>>())
vi.mock('../src/client/studio-media.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/client/studio-media.ts')>(),
  readCopy: readCopyMock,
}))

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void }
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {}
  let reject: (error: Error) => void = () => {}
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

let created: string[]
let revoked: string[]
let urlCounter: number

beforeEach(() => {
  created = []
  revoked = []
  urlCounter = 0
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('File', NodeFile)
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL() {
      const url = 'blob:mock-' + String(++urlCounter)
      created.push(url)
      return url
    }

    static override revokeObjectURL(url: string) {
      revoked.push(url)
    }
  })
  readCopyMock.mockReset()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function accountsBridge() {
  return vi.fn(async () => ({ kind: 'accounts', current: 'a', canShare: false, options: [{ id: 'a', name: '甲' }] }))
}

it('CreatorAccounts drops stale replies and never reports binding release after unmount', async () => {
  const first = deferred<{ kind: 'accounts'; current: string; canShare: boolean; options: { id: string; name: string }[] }>()
  const second = deferred<{ kind: 'manual'; message: string }>()
  const bridge = vi.fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const onBinding = vi.fn()
  render(<CreatorAccounts platform="red" disabled={false} allowClear onBinding={onBinding} />)
  const manage = screen.getByRole('button', { name: '账号中心' })
  const clear = screen.getByRole('button', { name: '清除登录' })
  act(() => {
    fireEvent.click(manage)
    fireEvent.click(clear)
  })
  expect(bridge).toHaveBeenCalledTimes(2)
  expect(onBinding.mock.calls).toEqual([[true], [true]])
  await act(async () => {
    first.resolve({ kind: 'accounts', current: 'a', canShare: false, options: [{ id: 'a', name: '甲' }] })
  })
  expect(onBinding.mock.calls.filter(([pending]) => pending === false)).toEqual([])
  expect(screen.queryByText('甲')).toBeNull()
  await act(async () => { second.resolve({ kind: 'manual', message: '最新回包' }) })
  expect(screen.getByText('最新回包')).toBeTruthy()
  expect(onBinding.mock.calls.filter(([pending]) => pending === false)).toHaveLength(1)
  expect(screen.queryByText('甲')).toBeNull()
})

it('CreatorAccounts ignores a reply after the component unmounts', async () => {
  const pending = deferred<{ kind: 'accounts'; current: string; canShare: boolean; options: { id: string; name: string }[] }>()
  vi.stubGlobal('mediaDeskPlatforms', vi.fn(() => pending.promise))
  const onBinding = vi.fn()
  const view = render(<CreatorAccounts platform="red" disabled={false} onBinding={onBinding} />)
  fireEvent.click(screen.getByRole('button', { name: '账号中心' }))
  expect(onBinding.mock.calls).toEqual([[true]])
  view.unmount()
  await act(async () => {
    pending.resolve({ kind: 'accounts', current: 'a', canShare: false, options: [{ id: 'a', name: '甲' }] })
  })
  expect(onBinding.mock.calls).toEqual([[true]])
})

function editionWork(id: string): Work {
  return {
    id, channel: '小红书', revisions: [
      { title: '船头', body: '留白', tags: '#摄影', version: 1, reviewed: false },
    ],
  }
}

it('EditionDesk ignores stale refreshes after switching works and resets expanded state', async () => {
  const first = deferred<unknown>()
  const second = deferred<unknown>()
  const bridge = vi.fn()
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise)
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const open = vi.fn()
  const create = vi.fn()
  const update = vi.fn()
  const workA = editionWork('work-a')
  const workB = editionWork('work-b')
  const shelf = { works: [workA, workB], current: 'work-a', stamp: 's' }
  const { rerender } = render(<EditionDesk work={workA} shelf={shelf} editing={false} disabled={false}
    open={open} create={create} update={update} />)
  fireEvent.click(screen.getByRole('button', { name: '分账号交付' }))
  expect(screen.getByRole('button', { name: '分账号交付' }).getAttribute('aria-expanded')).toBe('true')
  rerender(<EditionDesk work={workB} shelf={{ ...shelf, current: 'work-b' }} editing={false} disabled={false}
    open={open} create={create} update={update} />)
  expect(screen.getByRole('button', { name: '分账号交付' }).getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('正在读取本机账号…')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '分账号交付' }))
  await waitFor(() => { expect(bridge).toHaveBeenCalledTimes(2) })
  await act(async () => {
    first.resolve({ kind: 'accounts', current: 'old', options: [{ id: 'old', name: '旧账号' }] })
  })
  expect(screen.queryByRole('button', { name: /旧账号/ })).toBeNull()
  await act(async () => {
    second.resolve({ kind: 'accounts', current: 'new', options: [{ id: 'new', name: '新账号' }] })
  })
  expect(screen.getByRole('button', { name: /新账号/ })).toBeTruthy()
})

it('EditionDesk clears its refresh timer and ignores a reply after unmount', async () => {
  const pending = deferred<unknown>()
  vi.stubGlobal('mediaDeskPlatforms', vi.fn(() => pending.promise))
  const work = editionWork('unmount-work')
  const shelf = { works: [work], current: work.id, stamp: 's' }
  const view = render(<EditionDesk work={work} shelf={shelf} editing={false} disabled={false}
    open={vi.fn()} create={vi.fn()} update={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: '分账号交付' }))
  view.unmount()
  await act(async () => {
    pending.resolve({ kind: 'accounts', current: 'a', options: [{ id: 'a', name: '迟到的账号' }] })
  })
  expect(screen.queryByRole('button', { name: /迟到的账号/ })).toBeNull()
})

const encoder = new TextEncoder()
function fileBytes(name: string) {
  return encoder.encode('内容-' + name)
}

async function sha(data: BufferSource) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
}

async function expectedBinding(files: string[]) {
  const hashes = await Promise.all(files.map(async file => sha(fileBytes(file))))
  const fields = ['red', 'a', 'work-1', 2, '标题', '正文', files, hashes]
  return await sha(encoder.encode(JSON.stringify(fields)).buffer)
}

function handoffTarget(files: string[], title = '标题') {
  return { platform: 'red', workId: 'work-1', version: 2, title, body: '正文', files }
}

it('useHandoffPreview reads four uncached files concurrently and keeps order and digests', async () => {
  vi.stubGlobal('mediaDeskPlatforms', accountsBridge())
  const files = Array.from({ length: 8 }, (_, i) => 'MediaDesk-file-' + String(i + 1) + '.png')
  const reads: { file: string; deferred: Deferred<NodeFile> }[] = []
  readCopyMock.mockImplementation((file: string) => {
    const pending = deferred<NodeFile>()
    reads.push({ file, deferred: pending })
    return pending.promise
  })
  const previews = new Set(files)
  const { result } = renderHook(() => useHandoffPreview(handoffTarget(files), true, 0, 'stamp', previews))
  await waitFor(() => { expect(reads.length).toBe(4) })
  expect(readCopyMock).toHaveBeenCalledTimes(4)
  await act(async () => {
    for (const index of [3, 2, 1, 0]) {
      const read = reads[index]!
      read.deferred.resolve(new NodeFile([fileBytes(read.file)], read.file))
    }
  })
  await waitFor(() => { expect(reads.length).toBe(8) })
  await act(async () => {
    for (const index of [7, 6, 5, 4]) {
      const read = reads[index]!
      read.deferred.resolve(new NodeFile([fileBytes(read.file)], read.file))
    }
  })
  const binding = { account: 'a', digest: await expectedBinding(files) }
  await waitFor(() => { expect(result.current.binding).toEqual(binding) })
  expect(Array.from(result.current.urls?.keys() ?? [])).toEqual(files)
  expect(created).toHaveLength(files.length)
  expect(result.current.urls?.get(files[0]!)).toBe(created[0])
  expect(result.current.urls?.get(files.at(-1)!)).toBe(created.at(-1))
})

it('useHandoffPreview keeps the 32 MiB total and 16 MiB preview limits without leaking URLs', async () => {
  vi.stubGlobal('mediaDeskPlatforms', accountsBridge())
  readCopyMock.mockImplementation(async (file: string) =>
    new NodeFile([new Uint8Array(33 * 1024 * 1024)], file))
  const huge = ['MediaDesk-huge.png']
  const total = renderHook(() => useHandoffPreview(handoffTarget(huge), true, 0, 'total', new Set()))
  await waitFor(() => { expect(total.result.current.message).toContain('无法核对本机账号或附件') })
  expect(total.result.current.binding).toBeUndefined()
  expect(created).toEqual([])
  cleanup()

  readCopyMock.mockClear()
  readCopyMock.mockImplementation(async (file: string) => {
    const size = file.endsWith('overflow.png') ? 1 : 4 * 1024 * 1024
    return new NodeFile([new Uint8Array(size)], file)
  })
  const previewFiles = Array.from({ length: 4 }, (_, i) => 'MediaDesk-p' + String(i) + '.png')
  previewFiles.push('MediaDesk-overflow.png')
  const preview = renderHook(() =>
    useHandoffPreview(handoffTarget(previewFiles), true, 0, 'preview', new Set(previewFiles)))
  await waitFor(() => { expect(preview.result.current.message).toContain('无法核对本机账号或附件') })
  expect(preview.result.current.binding).toBeUndefined()
  expect(created).toEqual([])
  expect(revoked).toEqual([])
})

it('useHandoffPreview drops in-flight reads on scope change or unmount and revokes preview URLs', async () => {
  vi.stubGlobal('mediaDeskPlatforms', accountsBridge())
  const files = ['MediaDesk-scope.png']
  const reads: Deferred<NodeFile>[] = []
  readCopyMock.mockImplementation(() => {
    const pending = deferred<NodeFile>()
    reads.push(pending)
    return pending.promise
  })
  const { result, rerender, unmount } = renderHook(
    ({ title }) => useHandoffPreview(handoffTarget(files, title), true, 0, 'scope', new Set(files)),
    { initialProps: { title: '原标题' } },
  )
  await waitFor(() => { expect(reads.length).toBe(1) })
  rerender({ title: '新标题' })
  await waitFor(() => { expect(reads.length).toBe(2) })
  await act(async () => {
    reads[0]!.resolve(new NodeFile([encoder.encode('旧内容')], files[0]!))
  })
  expect(created).toEqual([])
  await act(async () => {
    reads[1]!.resolve(new NodeFile([encoder.encode('新内容')], files[0]!))
  })
  await waitFor(() => { expect(result.current.binding).toBeDefined() })
  expect(created).toHaveLength(1)
  const url = created[0]!
  unmount()
  await waitFor(() => { expect(revoked).toContain(url) })
})
