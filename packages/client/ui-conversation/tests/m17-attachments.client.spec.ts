// @vitest-environment jsdom
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { FileUploadValue } from '@deepseek-ai/dsh-client-file-upload/client'
import { attachmentBytes } from '../src/client/input/attachment-bytes.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate, SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { ComposerBlockRegistry } from '../src/client/input/blocks.ts'
import { InputHub } from '../src/client/input/hub.ts'
import { ConversationController } from '../src/client/service.ts'
import { zh } from '../src/client/locales.ts'

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('mediaDeskProjects', vi.fn(async () => ({ ok: true })))
  vi.stubGlobal('mediaDeskPreview', true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function open(name = 'a', blank = false) {
  const id = brandString<SessionId>(name)
  const runtime = await SlotTestRuntime.create()
  const upload = vi.fn(async () => ({ ok: true as const, value: {
    receiptId: brandString<FileUploadValue['receiptId']>('new-file-receipt'),
    file: { attachmentId: AttachmentId(`sha256:${'a'.repeat(64)}`), name: '笔记.txt', bytes: 3 },
  } }))
  runtime.fileUpload.upload = upload
  runtime.fileUpload.uploadImage = vi.fn(async () => ({ ok: true as const, value: {
    receiptId: brandString<FileUploadValue['receiptId']>('new-image-receipt'),
    image: { attachmentId: AttachmentId(`sha256:${'b'.repeat(64)}`), mediaType: 'image/png' as const, bytes: 1, width: 1, height: 1 },
  } }))
  const prompt = vi.fn(async () => ({ ok: true as const, value: { accepted: true as const } }))
  await runtime.sessions.add({ id, snapshot: { blank }, session: { prompt } })
  const reference = runtime.sessions.retain(id)
  await reference.ready
  onTestFinished(async () => { await runtime.dispose() })
  const hub = new InputHub(runtime.ctx, makeTranslate(zh, {}))
  await runtime.ctx.plugin(ConversationController, {
    input: hub, blocks: new ComposerBlockRegistry(), maxConcurrentFileUploads: createSnapshotStore(2),
  }).await()
  const root = runtime.ctx.get('conversation') as ConversationController
  const shell = hub.shellFor(reference.binding)
  const add = (...files: File[]) => {
    const ids = root.createDrafts(id, files, true).map(item => item.id)
    expect(shell.addAttachments(ids)).toBe(true)
    return ids
  }
  const drafts = () => root.resolveDraftAttachments(shell.snapshot.attachmentIds)
  const wait = async (status: string) => vi.waitFor(() => expect(shell.attachmentDraft?.state.getSnapshot()).toBe(status))
  return { shell, runtime, root, add, drafts, prompt, reference, wait, upload }
}

const notes = () => new File([Uint8Array.of(0, 5, 255)], '笔记.txt', { type: 'text/plain', lastModified: 567 })

it('warns when local storage fails while keeping usable attachments and new input', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const a = await open()
  a.add(notes())
  a.shell.setDraft('继续写')
  await vi.waitFor(() => expect(a.shell.notices.getSnapshot()?.text).toMatch(/本机/))
  expect(a.shell.snapshot.draft).toBe('继续写')
  expect(a.drafts()).toHaveLength(1)
  expect(a.prompt).not.toHaveBeenCalled()
})

/** Transaction boundary only. Exercise the production serialization and recovery code in jsdom. */
function partition() {
  const data = new Map<string, { data: Blob }>()
  const store = {
    put: (record: { data: Blob }, key: string[]) => data.set(JSON.stringify(key), record),
    get: (key: string[]) => ({ result: data.get(JSON.stringify(key)) }),
    delete: (key: string[]) => ({ result: data.delete(JSON.stringify(key)) }),
  }
  const database = {
    close: () => {},
    transaction: () => {
      const tx = { objectStore: () => store, oncomplete: () => {} }
      queueMicrotask(() => tx.oncomplete())
      return tx
    },
  }
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = { result: database, onsuccess: () => {} }
      queueMicrotask(() => request.onsuccess())
      return request
    },
  })
  return data
}

const picture = () => new File([Uint8Array.of(11)], '海.png', { type: 'image/png' })

it('rebuilds names, bytes, ordering, previews and uploads within one project and session only', async () => {
  const disk = partition()
  const a = await open()
  const original = a.add(picture(), notes())
  await a.wait('saved')
  const contents = await Promise.all([...disk.values()].map(item => new Promise<number[]>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve([...new Uint8Array(reader.result as ArrayBuffer)])
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(item.data)
  })))
  expect(contents).toEqual([[11], [0, 5, 255]])
  expect(JSON.stringify([...disk.values()])).not.toMatch(/receipt|blob:|path/)
  expect((await open('other')).drafts()).toEqual([])
  localStorage.setItem('dsh.conversation.a', JSON.stringify({ draft: { text: '上次输入', references: [] } }))
  const restarted = await open()
  await restarted.wait('saved')
  expect(restarted.shell.snapshot.draft).toBe('上次输入')
  expect(restarted.drafts().map(item => [item.kind, item.file.name, item.file.size])).toEqual([
    ['image', '海.png', 1], ['file', '笔记.txt', 3],
  ])
  expect(restarted.drafts()[1]?.file.lastModified).toBe(567)
  expect(restarted.shell.snapshot.attachmentIds).not.toEqual(original)
  expect(restarted.upload).toHaveBeenCalledOnce()
  expect(restarted.prompt).not.toHaveBeenCalled()
  partition()
  const elsewhere = await open()
  await elsewhere.wait('missing')
  expect(elsewhere.drafts()).toHaveLength(0)
})

it('retries missing reads without duplicating available files, overwriting new input, or sending', async () => {
  partition()
  const a = await open()
  a.add(picture(), notes())
  await a.wait('saved')
  vi.spyOn(attachmentBytes, 'read').mockRejectedValueOnce(new Error('bad copy'))
  const b = await open()
  await b.wait('missing')
  b.shell.setDraft('新的输入')
  b.shell.submit()
  expect(b.prompt).not.toHaveBeenCalled()
  expect(b.drafts()).toHaveLength(1)
  b.shell.attachmentDraft?.retry()
  await b.wait('saved')
  expect(b.drafts().map(draft => draft.file.name)).toEqual(['海.png', '笔记.txt'])
  expect(b.shell.snapshot.draft).toBe('新的输入')
  expect(b.prompt).not.toHaveBeenCalled()
})

it('preserves new additions during late recovery and admits no premature message', async () => {
  partition()
  const a = await open()
  a.add(picture())
  await a.wait('saved')
  const pending = Promise.withResolvers<File>()
  vi.spyOn(attachmentBytes, 'read').mockReturnValueOnce(pending.promise)
  const b = await open('a', true)
  b.shell.setDraft('旧文')
  expect(b.shell.requestDraftInitialization({ prompt: '新字', whenDraftExists: 'append' }, true)).toBe('applied')
  b.add(notes())
  b.shell.submit()
  await b.wait('loading')
  pending.resolve(picture())
  await b.wait('saved')
  expect(b.shell.snapshot.draft).toMatch(/^旧文\s+新字$/u)
  expect(b.drafts().map(draft => draft.file.name)).toEqual(['海.png', '笔记.txt'])
  expect(b.prompt).not.toHaveBeenCalled()
})

it('removal and accepted admission clear exactly their copies, refused admission leaves a retry', async () => {
  const disk = partition()
  const a = await open()
  const [image] = a.add(picture(), notes())
  if (!image) throw new Error('missing image')
  await a.wait('saved')
  expect(a.shell.removeAttachment(image)).toBe(true)
  await vi.waitFor(() => expect(disk.size).toBe(1))
  const b = await open()
  await b.wait('saved')
  b.prompt.mockResolvedValueOnce({ ok: false, error: new Error('busy') } as never)
  b.shell.submit()
  await vi.waitFor(() => expect(b.prompt).toHaveBeenCalledOnce())
  await vi.waitFor(() => expect(b.shell.snapshot.phase).toBe('plain'))
  expect(b.drafts()).toHaveLength(1)
  const c = await open()
  await c.wait('saved')
  c.shell.submit()
  await c.wait('empty')
  expect(c.prompt).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(disk.size).toBe(0))
  expect((await open()).drafts()).toEqual([])
})

it('recovers from quota failure, then discards a corrupt copy only by explicit request', async () => {
  const disk = partition()
  vi.spyOn(attachmentBytes, 'save').mockRejectedValueOnce(new Error('quota'))
  const a = await open()
  a.add(notes())
  await a.wait('unsaved')
  a.shell.attachmentDraft?.retry()
  await a.wait('saved')
  for (const record of disk.values()) record.data = new Blob([])
  const b = await open()
  await b.wait('missing')
  b.add(picture())
  b.shell.attachmentDraft?.forgetMissing()
  await b.wait('saved')
  const c = await open()
  await c.wait('saved')
  expect(c.drafts().map(item => item.file.name)).toEqual(['海.png'])
})

it('removed sessions do not revive late writes', async () => {
  const disk = partition()
  const a = await open()
  a.add(notes())
  await a.runtime.sessions.remove('a')
  await a.runtime.flush()
  expect(disk.size).toBe(0)
  expect(localStorage.getItem('alca.attachments.1.a')).toBeNull()
})

it('does not restore into a closed session or leak its delayed result to another composer', async () => {
  partition()
  const a = await open()
  a.add(notes())
  await a.wait('saved')
  const pending = Promise.withResolvers<File>()
  vi.spyOn(attachmentBytes, 'read').mockReturnValueOnce(pending.promise)
  const b = await open()
  await b.wait('loading')
  const other = await open('another')
  other.shell.setDraft('另一个会话')
  b.reference.release()
  await b.runtime.flush()
  pending.resolve(notes())
  await b.runtime.flush()
  expect(b.upload).not.toHaveBeenCalled()
  expect(other.drafts()).toHaveLength(0)
  expect(other.shell.snapshot.draft).toBe('另一个会话')
  const restarted = await open()
  await restarted.wait('saved')
  expect(restarted.drafts()).toHaveLength(1)
})

it('tombstones removals even when cleanup is unavailable, then retries without clearing new work', async () => {
  const disk = partition()
  const a = await open()
  const [id] = a.add(notes())
  if (!id) throw new Error('missing file')
  await a.wait('saved')
  vi.spyOn(attachmentBytes, 'remove').mockRejectedValueOnce(new Error('disk offline'))
  a.shell.removeAttachment(id)
  await a.wait('unsaved')
  expect((await open()).drafts()).toEqual([])
  a.add(picture())
  await a.wait('saved')
  expect(disk.size).toBe(1)
  const restart = await open()
  await restart.wait('saved')
  expect(restart.drafts().map(draft => draft.file.name)).toEqual(['海.png'])
})
