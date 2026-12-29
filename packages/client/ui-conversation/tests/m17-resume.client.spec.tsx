// @vitest-environment jsdom
import './control-row-dom.ts'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotTestRuntime, stubConfigForm, syncedConfig, usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import * as menus from '@deepseek-ai/dsh-client-ui-context-menu/client'
import * as drag from '@deepseek-ai/dsh-client-ui-file-drag/client'
import { apply, inject } from '../src/client/index.ts'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type { FileUploadValue } from '@deepseek-ai/dsh-client-file-upload/client'
import { brandString } from '@deepseek-ai/dsh-brand'
import * as attachments from '../../ui-attachment/src/client/index.ts'
import { attachmentBytes } from '../src/client/input/attachment-bytes.ts'
import type { InputHub } from '../src/client/input/hub.ts'

usePinnedBrowserLanguages('zh-CN')
const sid = brandString<SessionId>('chat-a')
const key = 'd76ec449-a6d5-4e82-a81f-71b6ce155616'
const notes = () => new File(['海风'], '笔记.txt', { type: 'text/plain' })
const saved = () => localStorage.setItem(`alca.attachments.1.${sid}`, JSON.stringify([key]))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('mediaDeskPreview', true)
  vi.stubGlobal('mediaDeskProjects', vi.fn(async () => ({ ok: true })))
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  vi.spyOn(attachmentBytes, 'remove').mockResolvedValue()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function Root({ renderSlot }: PropsRenderSlots<'main'>) {
  return <>{renderSlot('main', {}, { entryKey: 'conversation' })}</>
}

/** Actual composer, shell, attachment rail, and upload service boundary. Only disk and Host are simulated. */
async function open(blank = false, prepare?: () => Promise<void>) {
  const runtime = await SlotTestRuntime.create()
  onTestFinished(() => runtime.dispose())
  runtime.ctx.provide('uiWorkspace', { openSession: vi.fn() } as never)
  runtime.ctx.provide('configForms', { developerTools: { enabled: createSnapshotStore(true) }, get: () => stubConfigForm().scope } as never)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  runtime.ctx.provide('shortcuts', { catalog: createSnapshotStore([]) })
  await runtime.mount({ inject: [...menus.inject], apply: menus.apply }, syncedConfig({ resolutionTimeoutMs: 1000 }))
  await runtime.mount(drag)
  const prompt = vi.fn(async () => ({ ok: true as const, value: { accepted: true as const } }))
  runtime.fileUpload.upload = vi.fn(async () => {
    if (prepare) await prepare()
    return { ok: true as const, value: {
      receiptId: brandString<FileUploadValue['receiptId']>('fresh'),
      file: { attachmentId: AttachmentId(`sha256:${'a'.repeat(64)}`), name: '笔记.txt', bytes: 6 },
    } }
  })
  runtime.fileUpload.uploadImage = vi.fn(async () => ({ ok: true as const, value: {
    receiptId: brandString<FileUploadValue['receiptId']>('picture'),
    image: { attachmentId: AttachmentId(`sha256:${'b'.repeat(64)}`), bytes: 1, mediaType: 'image/png' as const, width: 1, height: 1 },
  } }))
  await runtime.workspaces.update((draft) => {
    draft.items = [{ workspaceId: 'w1', title: '工作室', path: '/studio', sessionIds: [sid] }] as never
  })
  await runtime.sessions.add({
    id: sid, summary: { cwd: '/studio', blank }, snapshot: { blank }, session: { prompt, loadOlder: vi.fn() },
  })
  runtime.sessions.retain(sid, { source: 'mainView', facets: { conversation: true } })
  await runtime.root.declare({ main: { kind: 'keyed', scope: 'root' } }, Root)
  await runtime.mount({ inject: [...inject], apply }, syncedConfig({ busyEnter: 'queue', maxConcurrentFileUploads: 2 }))
  await runtime.mount(attachments)
  const view = runtime.renderRoot()
  const editor = view.container.querySelector<HTMLElement>('[data-composer-input]')
  const picker = view.container.querySelector<HTMLInputElement>('input[type=file]')
  if (!editor || !picker) throw new Error('missing assembled composer')
  const shell = (runtime.ctx.conversation.input as InputHub).shell(sid)
  const state = () => view.container.querySelector('[data-attachment-state]')?.getAttribute('data-attachment-state')
  const check = async (expected?: string) => waitFor(() => expect(state()).toBe(expected))
  return { editor, picker, view, shell, prompt, check }
}

it('shows a failed local write, lets the author retry and clears the status on removal in a blank session', async () => {
  const save = vi.spyOn(attachmentBytes, 'save').mockResolvedValue().mockRejectedValueOnce(new Error('quota'))
  const b = await open(true)
  expect(b.picker.disabled).toBe(false)
  fireEvent.change(b.picker, { target: { files: [notes()] } })
  await b.check('unsaved')
  expect(b.view.getByText(/退出后可能丢失/)).toBeTruthy()
  act(() => { b.shell.setDraft('输入可以继续') })
  fireEvent.click(b.view.getByRole('button', { name: '重试保存' }))
  await b.check('saved')
  expect(save).toHaveBeenCalledTimes(2)
  fireEvent.click(b.view.getByRole('button', { name: '移除文件 笔记.txt' }))
  await b.check()
  expect(b.shell.snapshot.draft).toBe('输入可以继续')
  expect(b.prompt).not.toHaveBeenCalled()
})

it('keeps ordinary input editable through late recovery and requires a deliberate send after retry', async () => {
  saved()
  const pending = Promise.withResolvers<File>()
  vi.spyOn(attachmentBytes, 'read').mockReturnValueOnce(pending.promise).mockResolvedValue(notes())
  const b = await open()
  await b.check('loading')
  expect(b.editor.getAttribute('contenteditable')).toBe('true')
  act(() => { b.shell.setDraft('再写一句') })
  expect(b.view.getByRole('button', { name: '发送消息' }).hasAttribute('disabled')).toBe(true)
  fireEvent.keyDown(b.editor, { key: 'Enter' })
  await act(async () => { pending.reject(new Error('offline')) })
  await b.check('missing')
  expect(b.prompt).not.toHaveBeenCalled()
  fireEvent.click(b.view.getByRole('button', { name: '重试恢复' }))
  await b.check('saved')
  expect(b.view.getByText(/已恢复.*1/)).toBeTruthy()
  expect(b.shell.snapshot.draft).toBe('再写一句')
  expect(b.shell.snapshot.attachmentIds).toHaveLength(1)
  expect(b.prompt).not.toHaveBeenCalled()
  const send = b.view.getByRole('button', { name: '发送消息' })
  await waitFor(() => expect(send.hasAttribute('disabled')).toBe(false))
  b.prompt.mockResolvedValueOnce({ ok: false, error: new Error('busy') } as never)
  fireEvent.click(send)
  await waitFor(() => expect(b.prompt).toHaveBeenCalledOnce())
  await waitFor(() => expect(send.hasAttribute('disabled')).toBe(false))
  expect(b.shell.snapshot.draft).toBe('再写一句')
  expect(b.shell.snapshot.attachmentIds).toHaveLength(1)
  expect(attachmentBytes.remove).not.toHaveBeenCalled()
  fireEvent.click(send)
  await b.check()
  expect(b.prompt).toHaveBeenCalledTimes(2)
  expect(b.shell.snapshot.attachmentIds).toHaveLength(0)
  expect(attachmentBytes.remove).toHaveBeenCalledWith(sid, key)
})

it('drops only missing copies, preserving new attachments and the text the author is editing', async () => {
  saved()
  vi.spyOn(attachmentBytes, 'read').mockRejectedValue(new Error('unreadable'))
  vi.spyOn(attachmentBytes, 'save').mockResolvedValue()
  const b = await open()
  await b.check('missing')
  act(() => { b.shell.setDraft('保留') })
  expect(b.picker.disabled).toBe(false)
  fireEvent.change(b.picker, { target: { files: [notes()] } })
  fireEvent.click(b.view.getByRole('button', { name: '移除缺失附件' }))
  await b.check('saved')
  expect(attachmentBytes.remove).toHaveBeenCalledWith(sid, key)
  expect(b.shell.snapshot.draft).toBe('保留')
  expect(b.shell.snapshot.attachmentIds).toHaveLength(1)
  expect(b.prompt).not.toHaveBeenCalled()
})

it('accepts project text once while recovering and leaves a manually chosen media editor in place', async () => {
  saved()
  const pending = Promise.withResolvers<File>()
  vi.spyOn(attachmentBytes, 'read').mockReturnValueOnce(pending.promise)
  let received = false
  const bridge = vi.fn(async ({ op }: { op: string }) => {
    if (op === 'acceptDraft') received = false
    if (op === 'incomingDraft' && received) return {
      ok: true, activation: { ticket: 17, session: sid }, draft: { ticket: 17, auto: true, text: '切换时输入' },
    }
    return { ok: true }
  })
  vi.stubGlobal('mediaDeskProjects', bridge)
  const b = await open()
  await b.check('loading')
  act(() => { b.shell.setDraft('原有正文') })
  received = true
  act(() => { window.dispatchEvent(new Event('mediadesk:projects-changed')) })
  await waitFor(() => expect(b.shell.snapshot.draft).toMatch(/^原有正文\s+切换时输入$/u))
  act(() => { window.dispatchEvent(new CustomEvent('alca:media-target', {
    detail: { id: 'video-current', label: '海边', kind: 'movie', sessionId: sid },
  })) })
  expect(b.view.container.querySelector('[data-media-composer]')).toBeNull()
  fireEvent.click(b.view.getByRole('button', { name: '剪视频' }))
  const media = b.view.getByLabelText('给小雀留言')
  fireEvent.change(media, { target: { value: '只保留前四秒' } })
  await act(async () => { pending.resolve(notes()) })
  await b.check('saved')
  expect(b.view.getByDisplayValue('只保留前四秒')).toBe(media)
  fireEvent.click(b.view.getByRole('button', { name: '改文案' }))
  expect(b.shell.snapshot.draft).toMatch(/^原有正文\s+切换时输入$/u)
  expect(b.shell.snapshot.attachmentIds).toHaveLength(1)
  expect(b.prompt).not.toHaveBeenCalled()
})

it('removes a restored image and retries deleting its local copy without touching the remaining file', async () => {
  const second = '77302203-5af3-40e0-ba13-d9d21637a912'
  localStorage.setItem(`alca.attachments.1.${sid}`, JSON.stringify([key, second]))
  vi.spyOn(attachmentBytes, 'read').mockResolvedValueOnce(new File([Uint8Array.of(2)], '海.png', { type: 'image/png' }))
    .mockResolvedValueOnce(notes())
  vi.mocked(attachmentBytes.remove).mockRejectedValueOnce(new Error('offline'))
  const b = await open()
  await b.check('saved')
  expect(b.view.getByText(/已恢复.*2/)).toBeTruthy()
  fireEvent.click(b.view.getByRole('button', { name: '移除图片 海.png' }))
  await b.check('unsaved')
  fireEvent.click(b.view.getByRole('button', { name: '重试清理' }))
  await b.check('saved')
  expect(attachmentBytes.remove).toHaveBeenCalledTimes(2)
  expect(attachmentBytes.remove).toHaveBeenLastCalledWith(sid, key)
  expect(b.view.getByRole('button', { name: '移除文件 笔记.txt' })).toBeTruthy()
  expect(b.shell.snapshot.attachmentIds).toHaveLength(1)
  expect(b.prompt).not.toHaveBeenCalled()
})

it('distinguishes a restored local CSV from conversation preparation, retry and explicit sending', async () => {
  saved()
  vi.spyOn(attachmentBytes, 'read').mockResolvedValue(new File(['a,b'], '夜航索引.csv', { type: 'text/csv' }))
  const pending = Promise.withResolvers<undefined>()
  const prepare = vi.fn(async () => {}).mockReturnValueOnce(pending.promise)
  const admitted = Promise.withResolvers<undefined>()
  try {
    const b = await open(false, prepare)
    await waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    expect(b.view.getByText('夜航索引.csv')).toBeTruthy()
    expect(b.view.queryAllByText(/上传中|已恢复.*个附件/)).toHaveLength(0)
    expect(b.view.getByText('准备中…')).toBeTruthy()
    expect(b.view.getByText(/正在为当前会话准备附件.*尚未发送/)).toBeTruthy()
    const send = b.view.getByRole('button', { name: '发送消息' })
    expect(send.hasAttribute('disabled')).toBe(true)
    act(() => { b.shell.setDraft('再写一句') })
    fireEvent.keyDown(b.editor, { key: 'Enter' })
    expect(b.prompt).not.toHaveBeenCalled()
    await act(async () => { pending.reject(new Error('offline')) })
    expect(b.view.getByText(/本机副本已保留.*附件准备失败/)).toBeTruthy()
    expect(send.hasAttribute('disabled')).toBe(true)
    fireEvent.click(b.view.getByRole('button', { name: '重新准备 夜航索引.csv' }))
    await waitFor(() => expect(send.hasAttribute('disabled')).toBe(false))
    expect(b.view.getByText(/已恢复 1 个附件.*尚未发送/)).toBeTruthy()
    expect(b.shell.snapshot.draft).toBe('再写一句')
    expect(b.prompt).not.toHaveBeenCalled()
    b.prompt.mockImplementationOnce(async () => {
      await admitted.promise
      return { ok: true, value: { accepted: true } } as const
    })
    fireEvent.click(send)
    await waitFor(() => expect(b.prompt).toHaveBeenCalledOnce())
    expect(b.view.getByText('正在发送附件…')).toBeTruthy()
    expect(b.view.queryByText(/尚未发送/)).toBeNull()
    await act(async () => { admitted.resolve(undefined) })
    await b.check()
    expect(b.prompt).toHaveBeenCalledOnce()
  } finally {
    pending.resolve(undefined)
    admitted.resolve(undefined)
  }
})
