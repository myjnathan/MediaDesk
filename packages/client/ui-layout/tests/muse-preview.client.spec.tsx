// @vitest-environment jsdom
/** Conversation file preview from click to recovery, close and session switch. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { File as NativeFile } from 'node:buffer'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { MusePreview } from '../src/client/MusePreview.tsx'

function layout(running = false, id = 'one' as SessionId) {
  const useSessions: AppFrameProps['useSessions'] = select => select({
    ids: [id], phase: 'ready', projectionsBySession: {},
    byId: { [id]: { id, displayTitle: '山脊', title: '山脊', running, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1 } },
  })
  return { useSessions, renderSlot: () => null }
}

const file = (name: string, text: string) => ({ ok: true, file: name, bytes: new TextEncoder().encode(text) })
const open = (path: string, sessionId = 'one') => {
  fireEvent(window, new CustomEvent('mediadesk:preview-file', { detail: { path, sessionId, cwd: '/Studio' } }))
}

beforeEach(() => { vi.stubGlobal('File', NativeFile) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('M7 opens only the active session, escapes HTML and returns focus without replacing the draft', async () => {
  const html = '<iframe src="about:blank"></iframe><script>throw Error()</script>'
  const read = vi.fn(async () => file('文档 2.html', html))
  vi.stubGlobal('mediaDeskMedia', read)
  render(<><button type="button">文档</button><section><textarea defaultValue="创作到一半" /><MusePreview layout={layout()} /></section></>)
  const origin = screen.getByRole('button')
  const draft = screen.getByRole('textbox')
  origin.focus()
  open('./文档 2.html', 'two')
  expect(read).not.toHaveBeenCalled()
  open('./文档 2.html')
  expect(await screen.findByText(html)).toBeTruthy()
  expect(read).toHaveBeenCalledWith({ op: 'preview', sessionId: 'one', path: './文档 2.html', cwd: '/Studio' })
  expect(screen.getByRole('region', { name: '文件预览' }).querySelector('iframe, script')).toBeNull()
  expect(screen.queryByText('用资料工作台打开')).toBeNull()
  expect(draft.inert).toBe(true)
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.queryByText(html)).toBeNull()
  expect(document.activeElement).toBe(origin)
  expect(screen.getByRole('textbox')).toBe(draft)
  expect(draft.inert).toBe(false)
})

it('M7 retries a missing result, hands bytes to the editor only on request and never runs a file', async () => {
  const read = vi.fn().mockResolvedValueOnce({ ok: false, error: '找不到文件。' }).mockResolvedValueOnce(file('notes.md', '作品二稿'))
  vi.stubGlobal('mediaDeskMedia', read)
  const submit = vi.fn()
  window.addEventListener('mediadesk:edit-file', submit)
  try {
    render(<MusePreview layout={layout()} />)
    open('notes.md')
    expect((await screen.findByRole('alert')).textContent).toContain('找不到')
    fireEvent.click(screen.getByText('重试'))
    expect(await screen.findByText('作品二稿')).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('用资料工作台打开'))
    expect(submit).toHaveBeenCalledOnce()
    expect(submit.mock.calls[0]?.[0]).toMatchObject({ detail: { name: 'notes.md' } })
    expect(screen.queryByRole('region')).toBeNull()
  } finally { window.removeEventListener('mediadesk:edit-file', submit) }
})

it('M7 refreshes a running result on completion and closes when the active session changes', async () => {
  const read = vi.fn().mockResolvedValueOnce({ ok: false, error: '文件仍在写入。' }).mockResolvedValueOnce(file('字幕.srt', '镜头三'))
  vi.stubGlobal('mediaDeskMedia', read)
  const view = render(<MusePreview layout={layout(true)} />)
  open('字幕.srt')
  expect(await screen.findByText(/任务进行中/)).toBeTruthy()
  await screen.findByRole('alert')
  view.rerender(<MusePreview layout={layout()} />)
  expect(await screen.findByText('镜头三')).toBeTruthy()
  view.rerender(<MusePreview layout={layout(false, 'two' as SessionId)} />)
  expect(screen.queryByText('镜头三')).toBeNull()
  expect(read).toHaveBeenCalledTimes(2)
})

it('M7 ignores a late read from a previous click after the next file opens', async () => {
  const waiting = Promise.withResolvers<ReturnType<typeof file>>()
  const read = vi.fn().mockReturnValueOnce(waiting.promise).mockResolvedValueOnce(file('new.txt', '第二份'))
  vi.stubGlobal('mediaDeskMedia', read)
  render(<MusePreview layout={layout()} />)
  open('old.txt')
  open('new.txt')
  expect(await screen.findByText('第二份')).toBeTruthy()
  await act(async () => { waiting.resolve(file('old.txt', '第一份')); await waiting.promise })
  expect(screen.queryByText('第一份')).toBeNull()
  expect(screen.getByText('第二份')).toBeTruthy()
  fireEvent(window, new Event('mediadesk:preview-dismiss'))
  expect(screen.queryByRole('region')).toBeNull()
})

it('edits text in the right pane, remembers a draft and retries a failed copy without mutating its source', async () => {
  let denied = true
  const bridge = vi.fn(async (request: { op:string }) => request.op === 'write'
    ? denied ? { ok:false, error:'磁盘空间不足' } : { ok:true,file:'MediaDesk-copy.md' }
    : file('旅行.md','山风'))
  vi.stubGlobal('mediaDeskMedia',bridge)
  const view = render(<MusePreview layout={layout()} />)
  open('旅行.md')
  await screen.findByText('山风')
  const field = screen.getByRole('textbox',{ name:'文件内容' })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.change(field,{ target:{ value:'一路听风' } })
  fireEvent.keyDown(window,{ key:'Escape' })
  open('旅行.md')
  expect(await screen.findByDisplayValue('一路听风')).toBeTruthy()
  fireEvent.click(screen.getByText('保存副本'))
  expect((await screen.findByRole('alert')).textContent).toContain('磁盘空间不足')
  denied=false
  fireEvent.click(screen.getByText('保存副本'))
  await screen.findByText('在访达显示')
  expect(bridge).toHaveBeenLastCalledWith({ op:'write',format:'md',text:'一路听风' })
  view.rerender(<MusePreview layout={layout(false,'two' as SessionId)} />)
  open('旅行.md','two')
  expect(await screen.findByDisplayValue('山风')).toBeTruthy()
  expect(screen.queryByDisplayValue('一路听风')).toBeNull()
})

it('opens references inside the same editable pane and returns to its list without a dialog', async () => {
  const read = vi.fn(async ({ op }: { op: string }) => op === 'list'
    ? { ok:true, files:[{ file:'参考.md', size:12, modified:10 }] }
    : file('参考.md','原始文字'))
  vi.stubGlobal('mediaDeskMedia', read)
  render(<section><MusePreview layout={layout()} /></section>)
  fireEvent(window, new Event('mediadesk:references'))
  fireEvent.click(await screen.findByRole('button',{ name:/参考.md/ }))
  const input = await screen.findByRole('textbox',{ name:'文件内容' })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.change(input,{ target:{ value:'局部修改' } })
  fireEvent.keyDown(window,{ key:'Escape' })
  fireEvent.click(await screen.findByRole('button',{ name:/参考.md/ }))
  expect((await screen.findByRole('textbox',{ name:'文件内容' }) as HTMLTextAreaElement).value).toBe('局部修改')
  expect(read).toHaveBeenCalledWith({ op:'read',file:'参考.md' })
})

it('keeps a loaded document usable while the same chat is generating', async () => {
  vi.stubGlobal('mediaDeskMedia', vi.fn(async () => file('旁白.md','编辑中的台词')))
  render(<MusePreview layout={layout(true)} />)
  open('旁白.md')
  expect((await screen.findByRole('button',{ name:'用资料工作台打开' }) as HTMLButtonElement).disabled).toBe(false)
})
