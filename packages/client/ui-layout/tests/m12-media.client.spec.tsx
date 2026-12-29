// @vitest-environment jsdom
/** Run the Studio and journal together. Only codecs and desktop IPC are fixtures here. */
import { File as NativeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { StudioWelcome } from '../src/client/StudioCompanion.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { readShelf, persist } from '../src/client/studio-store.ts'
import { readJournal } from '../src/client/draft-journal.ts'
import * as media from '../src/client/studio-media.ts'

const stem = (n:number) => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(n)
const photos = [1,2,3].map(x => stem(x) + '.png')
const changed = stem(4) + '.png'
const movie = stem(1) + '.mp4'
let target = ''
let assetId = ''
const listen = (event: Event) => {
  if (!(event instanceof CustomEvent)) return
  const detail: unknown = event.detail
  target = detail && typeof detail === 'object' && 'id' in detail && typeof detail.id === 'string' ? detail.id : ''
  assetId = detail && typeof detail === 'object' && 'assetId' in detail && typeof detail.assetId === 'string' ? detail.assetId : ''
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
function send(prompt: string, id = target) {
  const request = new CustomEvent('alca:media-prompt', { cancelable: true, detail:{ id, prompt } })
  act(() => { window.dispatchEvent(request) })
  return request.defaultPrevented
}
function studio(files: string[] | null, welcome = false) {
  if (files) {
    const shelf = readShelf()
    shelf.current = 'entry'
    shelf.works.unshift({ id:'entry', channel:'小红书', revisions:[
      { title:'旅行', body:'记录', tags:'#旅行', media:files, version:2, reviewed:false },
    ] })
    persist(readShelf(),shelf)
  }
  const component = (id: SessionId, page = '创作') => {
    const useSessions: AppFrameProps['useSessions'] = select => select({
      ids:id ? [id] : [], phase:'ready', projectionsBySession:{},
      byId:id ? { [id]:{ id, displayTitle:'项目', running:false, retainedBy:{ mainView:1 }, blank:false, updatedAt:1 } } : {},
    })
    const layout = { useSessions, renderSlot: () => null } as AppFrameProps
    return <Studio page={page} layout={layout} running={0} agenda={() => {}} materials={() => {}} back={() => {}}>
      {pane => <>{welcome && <StudioWelcome {...layout} blank />}{pane}</>}
    </Studio>
  }
  const view = render(component('one' as SessionId))
  return (session = 'two', page = '创作') => { view.rerender(component(session as SessionId, page)) }
}
const draftFiles = () => readJournal(localStorage).entries[0]?.media

beforeEach(() => {
  target = ''
  assetId = ''
  window.addEventListener('alca:media-target', listen)
  vi.stubGlobal('File', NativeFile)
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('URL', { createObjectURL: () => webcrypto.randomUUID(), revokeObjectURL: vi.fn() })
  vi.stubGlobal('Image', class { naturalWidth = 300; naturalHeight = 400; async decode() {} })
  vi.stubGlobal('mediaDeskMedia', vi.fn(async ({ op, file }) => {
    if (op === 'read') return { ok:true, bytes:new Uint8Array([file === changed ? 9 : 1]) }
    if (op === 'image') return { ok:true, file:changed }
    return { ok:false, error:'无法渲染' }
  }))
  vi.spyOn(media, 'png').mockResolvedValue(new Uint8Array([9]))
  const canvas:Partial<CanvasRenderingContext2D> = {
    save:vi.fn(), restore:vi.fn(), translate:vi.fn(), rotate:vi.fn(), drawImage:vi.fn(), fillRect:vi.fn(),
  }
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(canvas as CanvasRenderingContext2D)
})
afterEach(() => {
  cleanup()
  window.removeEventListener('alca:media-target', listen)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('selects only photo 3, compares, adopts to a draft, undoes, redoes, then saves a separate revision', async () => {
  studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  const old = target
  expect(send('第 3 张调暖一点')).toBe(true)
  await screen.findByRole('button', { name:'采用到暂存稿' })
  expect(send('调暗一点', old)).toBe(false)
  expect(send('每张提亮')).toBe(false)
  expect(send('第2张提亮')).toBe(false)
  expect(draftFiles()).toBeUndefined()
  click('看原稿')
  click('看修改后')
  click('微调')
  expect(screen.getByLabelText<HTMLInputElement>('冷暖').value).toBe('25')
  fireEvent.change(screen.getByLabelText('亮度'), { target:{ value:'12' } })
  click('采用到暂存稿')
  const adopted = [photos[0], photos[1], changed]
  await waitFor(() =>{  expect(draftFiles()).toEqual(adopted) })
  expect(readShelf().works[0]?.revisions[0]?.media).toEqual(photos)
  click('撤销上次采用')
  await waitFor(() =>{  expect(draftFiles()).toEqual(photos) })
  click('重做')
  await waitFor(() =>{  expect(draftFiles()).toEqual(adopted) })
  click('保存版本')
  expect(readShelf().works[0]?.revisions.map(r => r.media)).toEqual([adopted,photos])
})

it('uses original timestamps across trims, manual ranges, speed, captions and rejected rendering', async () => {
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({ kind:'movie', url:'blob:test', duration:18, file }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio([movie])
  await waitFor(() =>{  expect(target).not.toBe('') })
  expect(send('剪掉开头 2 秒')).toBe(true)
  expect(screen.getByText(/^16 秒 ·/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('入点'),{ target:{ value:'2.5' } })
  fireEvent.blur(screen.getByLabelText('入点'))
  click('保留选段')
  expect(screen.getByText(/^15.5 秒 ·/)).toBeTruthy()
  expect(send('6 到 9 秒放慢到 0.5 倍')).toBe(true)
  expect(send('加字幕「山谷的晨光」')).toBe(true)
  const summary = screen.getByRole('region',{ name:'待采用的修改' })
  expect(summary.textContent).toContain('剪掉开头 2 秒')
  expect(summary.textContent).toContain('保留选段')
  expect(summary.textContent).toContain('6 到 9 秒放慢到 0.5 倍')
  expect(summary.textContent).toContain('山谷的晨光')
  expect(send('剪掉开头 99 秒')).toBe(false)
  expect(screen.getByText(/^18.5 秒 ·/)).toBeTruthy()
  click('采用到暂存稿')
  await screen.findByText(/无法渲染/)
  expect(draftFiles()).toBeUndefined()
  click('放弃')
  expect(screen.getByText(/^18 秒 ·/)).toBeTruthy()
})

it('ignores a late copy after switching sessions and rejects a previous target', async () => {
  const swap = studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  const old = target
  const result = Promise.withResolvers<{ ok:boolean;file:string }>()
  const render = vi.fn(() => result.promise)
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) => op === 'image' ? render() : { ok:true, bytes:new Uint8Array([1]) })
  expect(send('提亮12%')).toBe(true)
  click('采用到暂存稿')
  await waitFor(() =>{  expect(render).toHaveBeenCalledOnce() })
  swap()
  expect(send('调暖', old)).toBe(false)
  await act(async () => { result.resolve({ ok:true,file:changed }) })
  expect(draftFiles()).toBeUndefined()
})

it('M14 preserves later text while committing an explicitly adopted manual export', async () => {
  studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  const result = Promise.withResolvers<{ ok:boolean;file:string }>()
  const render = vi.fn(() => result.promise)
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) => op === 'image' ? render() : { ok:true, bytes:new Uint8Array([1]) })
  expect(send('提亮12%')).toBe(true)
  click('采用到暂存稿')
  await waitFor(() =>{  expect(render).toHaveBeenCalledOnce() })
  fireEvent.change(screen.getByLabelText('正文'), { target:{ value:'还没写完' } })
  await act(async () => { result.resolve({ ok:true,file:changed }) })
  expect(readJournal(localStorage).entries[0]?.body).toBe('还没写完')
  await waitFor(() => { expect(draftFiles()).toEqual([changed,...photos.slice(1)]) })
  expect(readJournal(localStorage).entries[0]?.body).toBe('还没写完')
  expect(localStorage.getItem('alca.media-edit.v1:' + changed)).not.toBeNull()
})

it('imports a clip into a separate draft and keeps the earlier article', async () => {
  const decode = media.decodeMedia
  vi.spyOn(media,'decodeMedia').mockImplementation(async (file) => {
    if (file.name.endsWith('.mp4')) return { kind:'movie', url:'blob:test', duration:18, file }
    return decode(file)
  })
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  fireEvent.change(screen.getByLabelText('正文'), { target:{ value:'继续写照片' } })
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) =>
    op === 'clip' ? { ok:true,file:movie } : { ok:true, bytes:new Uint8Array([1]) })
  const opened = vi.spyOn(HTMLInputElement.prototype,'click')
  act(() => { window.dispatchEvent(new CustomEvent('alca:media-import',{ detail:{ id:target } })) })
  expect(opened).toHaveBeenCalledOnce()
  fireEvent.change(screen.getByLabelText('导入图片或视频'), { target:{ files:[new File(['video'],'我的短片.mp4')] } })
  await waitFor(() =>{  expect(readJournal(localStorage).entries).toHaveLength(2) })
  const { active,entries } = readJournal(localStorage)
  expect(entries.find(note => note.id === active)).toMatchObject({ title:'我的短片',media:[movie] })
  expect(entries.find(note => note.id !== active)).toMatchObject({ body:'继续写照片', media:photos })
  expect(readShelf().works[0]?.revisions[0]?.media).toEqual(photos)
})

it('re-encodes both edits from the same source using original coordinates after two adoptions', async () => {
  const next = stem(2) + '.mp4'
  const last = stem(3) + '.mp4'
  const requests: { cuts:object[]; bytes:Uint8Array }[] = []
  vi.stubGlobal('mediaDeskMedia', async (req:{ op:string;file:string;cuts:object[];bytes:Uint8Array }) => {
    if (req.op === 'read') return { ok:true,bytes:new Uint8Array([req.file === movie ? 1 : 9]) }
    requests.push(req)
    return { ok:true,file:requests.length === 1 ? next : last }
  })
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({ kind:'movie', url:'blob:test', duration:18, file }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio([movie])
  await waitFor(() =>{  expect(target).not.toBe('') })
  for (const instruction of ['剪掉开头 2.5 秒','6 到 9 秒放慢到 0.5 倍','选段调暖一点','加字幕「山谷的晨光」']) {
    expect(send(instruction)).toBe(true)
  }
  click('采用到暂存稿')
  await waitFor(() =>{  expect(draftFiles()).toEqual([next]) })
  for (const instruction of ['11 到 12 秒加速到 2 倍','加字幕「第二处」','选段提亮12%']) {
    expect(send(instruction)).toBe(true)
  }
  expect(screen.getByText(/^18 秒 ·/)).toBeTruthy()
  click('采用到暂存稿')
  await waitFor(() =>{  expect(draftFiles()).toEqual([last]) })
  expect(requests.map(r => [...r.bytes])).toEqual([[1],[1]])
  expect(requests[1]?.cuts).toEqual([
    { start:2.5,end:6,speed:1 },
    { start:6,end:9,speed:.5,grade:{ light:0,warm:25,saturation:0,zoom:100 },caption:{ text:'山谷的晨光',position:'底部',tone:'白色' } },
    { start:9,end:11,speed:1 },
    { start:11,end:12,speed:2,grade:{ light:12,warm:0,saturation:0,zoom:100 },caption:{ text:'第二处',position:'底部',tone:'白色' } },
    { start:12,end:18,speed:1 },
  ])
  click('撤销上次采用')
  await waitFor(() =>{  expect(draftFiles()).toEqual([next]) })
  expect(screen.getByText(/^18.5 秒 ·/)).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('入点').value).toBe('6')
  expect(screen.getByLabelText<HTMLInputElement>('出点').value).toBe('9')
})

it('restores the media prompt identity after switching back while retired instructions stay invalid', async () => {
  const switchTo = studio(photos)
  await waitFor(() =>{  expect(assetId).not.toBe('') })
  const original = assetId
  const firstTarget = target
  switchTo()
  await waitFor(() =>{  expect(assetId).not.toBe('') })
  expect(assetId).not.toBe(original)
  switchTo('one')
  await waitFor(() =>{  expect(assetId).not.toBe('') })
  expect(assetId).toBe(original)
  expect(send('放大 15%', firstTarget)).toBe(false)
  expect(send('放大 15%')).toBe(true)
})

it('mutes only 6–9 seconds from the range controls and identifies that range in the adoption summary', async () => {
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({ kind:'movie', url:'blob:test', duration:18, file }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio([movie])
  await waitFor(() =>{  expect(target).not.toBe('') })
  fireEvent.change(screen.getByLabelText('选段开始'),{ target:{ value:'6' } })
  fireEvent.change(screen.getByLabelText('选段结束'),{ target:{ value:'9' } })
  const player = screen.getByLabelText<HTMLVideoElement>('作品视频')
  click('静音')
  const summary = screen.getByRole('region',{ name:'待采用的修改' })
  expect(summary.textContent).toContain('00:06.0–00:09.0 静音')
  for (const time of [4,7,12]) {
    player.currentTime = time
    fireEvent.timeUpdate(player)
    expect(player.muted).toBe(time === 7)
  }
  click('恢复原声')
  player.currentTime = 7
  fireEvent.timeUpdate(player)
  expect(player.muted).toBe(false)
})

const activeNote = () => {
  const snapshot = readJournal(localStorage)
  return snapshot.entries.find(d => d.id === snapshot.active)
}
async function addVideo(title:string) {
  const file = (title === 'B' ? stem(1) : stem(2)) + '.mp4'
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) =>
    op === 'clip' ? { ok:true,file } : { ok:true, bytes:new Uint8Array([1]) })
  fireEvent.change(screen.getByLabelText('导入图片或视频'), { target:{ files:[new File(['video'],title + '.mp4')] } })
  await waitFor(() =>{  expect(activeNote()).toMatchObject({ title,media:[file] }) })
}
function videoStudio() {
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({ kind:'movie', url:'blob:test', duration:18, file }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  return studio([movie])
}

it('opens saved A from the library without mistaking imported B for an edit of A', async () => {
  const view = videoStudio()
  await addVideo('B')
  view('one','作品')
  fireEvent.click(screen.getByRole('button',{ name:/旅行/ }))
  view('one')
  expect(activeNote()).toBeUndefined()
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('记录')
  expect(readJournal(localStorage).entries.map(d => d.title)).toEqual(['B'])
})
it('keeps B and C as independent imported drafts when C changes platform twice', async () => {
  videoStudio()
  await addVideo('B')
  await addVideo('C')
  const original = activeNote()
  click('抖音')
  fireEvent.change(screen.getByLabelText('正文'), { target:{ value:'独立配文' } })
  click('小红书')
  expect(activeNote()).toEqual(original)
  click('抖音')
  expect(activeNote()).toMatchObject({ title:'C',body:'独立配文' })
  expect(readJournal(localStorage).entries).toHaveLength(3)
})
it('remembers each session’s selected draft without exposing an unrelated import on first switch', async () => {
  const view = videoStudio()
  await addVideo('B')
  const first = activeNote()
  view('two')
  expect(activeNote()).toBeUndefined()
  await addVideo('C')
  const second = activeNote()
  view('one')
  expect(activeNote()).toEqual(first)
  view('two')
  expect(activeNote()).toEqual(second)
})

it('restores different saved works when switching sessions in either direction', async () => {
  const view = studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  view('two','作品')
  fireEvent.click(screen.getByRole('button',{ name:/X 英文.*版本/ }))
  view('two')
  expect(readShelf().current).toBe('sample-1')
  view('one')
  expect(readShelf().current).toBe('entry')
  view('two')
  expect(readShelf().current).toBe('sample-1')
})

it('reunites an unsaved variant with a sibling saved first without picking up B', async () => {
  videoStudio()
  await addVideo('B')
  await addVideo('C')
  const original = activeNote()
  click('抖音')
  fireEvent.change(screen.getByLabelText('正文'), { target:{ value:'独立配文' } })
  click('保存版本')
  const sibling = readShelf().current
  click('小红书')
  expect(activeNote()).toEqual(original)
  click('抖音')
  expect(activeNote()).toBeUndefined()
  expect(readShelf().current).toBe(sibling)
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('独立配文')
})

it('prioritizes the chosen import over its older underlying current draft after a session round trip', async () => {
  const view = videoStudio()
  fireEvent.change(screen.getByLabelText('正文'), { target:{ value:'先写这里' } })
  await addVideo('B')
  view('two')
  expect(activeNote()?.body).toBe('先写这里')
  view('one')
  expect(activeNote()?.title).toBe('B')
  view('one','作品')
  fireEvent.click(screen.getByRole('button',{ name:/旅行/ }))
  expect(activeNote()?.body).toBe('先写这里')
})

it('remembers different photo targets of the same work across sessions', async () => {
  const view = studio(photos)
  await waitFor(() =>{  expect(target).not.toBe('') })
  click('第 2 张配图')
  await waitFor(() =>{  expect(readJournal(localStorage).positions.entry).toBe(1) })
  await waitFor(() =>{  expect(assetId).not.toBe('') })
  const first = assetId
  view('two')
  click('第 3 张配图')
  await waitFor(() =>{  expect(readJournal(localStorage).positions.entry).toBe(2) })
  view('one')
  await waitFor(() =>{  expect(readJournal(localStorage).positions.entry).toBe(1) })
  await waitFor(() =>{  expect(assetId).toBe(first) })
})

it('reads legacy imports without family and never guesses that two old imports belong together', async () => {
  const previous = { base:'entry', channel:'小红书', kind:'fresh', version:2, body:'旧稿', tags:'',media:[movie] }
  localStorage.setItem('mediadesk.local-drafts.v1', JSON.stringify({
    active:'old-c', positions:{}, entries:[{ ...previous,id:'old-b', title:'旧 B' },{ ...previous,id:'old-c',title:'旧 C' }],
  }))
  videoStudio()
  click('抖音')
  click('小红书')
  expect(activeNote()?.id).toBe('old-c')
  expect(readJournal(localStorage).entries.find(d => d.id === 'old-b')?.title).toBe('旧 B')
})

it('M12-M reports the actual third-page preview locally and clears the explanation on discard', async () => {
  studio(photos, true)
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('第 3 张调暖一点')).toBe(true)
  const status = await screen.findByLabelText('小雀的本地修改记录')
  expect(status.textContent).toContain('第 3 张调暖一点')
  expect(status.textContent).toContain('第 3 张 · 共 3 张')
  expect(status.textContent).toContain('原稿未改动')
  click('放弃')
  expect(screen.queryByLabelText('小雀的本地修改记录')).toBeNull()
})

const rendered = stem(2) + '.mp4'
const final = stem(3) + '.mp4'
const key = 'alca.media-edit.v1:' + rendered
async function retimed() {
  const exports: { bytes:Uint8Array; cuts:unknown[] }[] = []
  vi.stubGlobal('mediaDeskMedia', async (req:{ op:string; file:string; bytes:Uint8Array; cuts:unknown[] }) => {
    if (req.op === 'read') return { ok:true, bytes:new Uint8Array([req.file === movie ? 1 : 9]) }
    exports.push(req)
    return { ok:true, file:exports.length === 1 ? rendered : final }
  })
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({
    kind:'movie', url:'blob:test', duration:file.name === movie ? 18 : 18.5, file,
  }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio([movie,stem(1) + '.png'])
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('剪掉开头 2.5 秒')).toBe(true)
  expect(send('6 到 9 秒放慢到 0.5 倍')).toBe(true)
  expect(send('加字幕「山谷的晨光」')).toBe(true)
  click('采用到暂存稿')
  await waitFor(() => { expect(activeNote()?.media?.[0]).toBe(rendered) })
  return exports
}

it.each(['remount','saved','reordered'])('deletes the original half-speed interval after %s', async (step) => {
  const exports = await retimed()
  if (step === 'saved') click('保存版本')
  if (step === 'reordered') click('后移')
  if (step === 'remount') {
    cleanup()
    studio(null)
  }
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('删掉 6 到 9 秒')).toBe(true)
  expect(screen.getByText(/秒 · 本地短片/).textContent).toBe('12.5 秒 · 本地短片')
  click('采用到暂存稿')
  await waitFor(() => { expect(activeNote()?.media).toContain(final) })
  expect([...(exports[1]?.bytes ?? [])]).toEqual([1])
  expect(exports[1]?.cuts).toEqual([{ start:2.5,end:6,speed:1 },{ start:9,end:18,speed:1 }])
})

it('restores the selection, source clock, captions and speed on a real remount', async () => {
  await retimed()
  cleanup()
  studio(null)
  const player = await screen.findByLabelText<HTMLVideoElement>('作品视频')
  expect(screen.getByLabelText<HTMLInputElement>('入点').value).toBe('6')
  expect(screen.getByLabelText<HTMLInputElement>('出点').value).toBe('9')
  player.currentTime = 7
  fireEvent.timeUpdate(player)
  expect(player.playbackRate).toBe(.5)
  expect(screen.getByText('山谷的晨光')).toBeTruthy()
  player.currentTime = 10
  fireEvent.timeUpdate(player)
  expect(player.playbackRate).toBe(1)
})

it.each(['invalid','missing','changed','copy'])('blocks an unsafe edit when stored media is %s', async (failure) => {
  await retimed()
  cleanup()
  if (failure === 'invalid') localStorage.setItem(key,'{bad json')
  else vi.stubGlobal('mediaDeskMedia', async ({ file }:{ file:string }) => {
    if (file === movie && failure === 'missing') return { ok:false,error:'找不到文件' }
    if (file === movie) return { ok:true,bytes:new Uint8Array([failure === 'changed' ? 8 : 1]) }
    return { ok:true,bytes:new Uint8Array([failure === 'copy' ? 3 : 9]) }
  })
  studio(null)
  await waitFor(() => { expect(screen.queryByRole('alert')?.textContent).toMatch(/原件|记录|副本/) })
  expect(send('删掉 6 到 9 秒')).toBe(false)
  expect(activeNote()?.media?.[0]).toBe(rendered)
})
it('preserves picture parameters on reorder without applying the grade on top of a rendered PNG', async () => {
  studio(photos)
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('调暖一点')).toBe(true)
  click('采用到暂存稿')
  await waitFor(() => { expect(activeNote()?.media?.[0]).toBe(changed) })
  click('后移')
  cleanup()
  studio(null)
  await waitFor(() => { expect(target).not.toBe('') })
  click('微调')
  expect(screen.getByLabelText<HTMLInputElement>('冷暖').value).toBe('25')
  expect(send('调冷一点')).toBe(true)
  expect(screen.getByLabelText<HTMLInputElement>('冷暖').value).toBe('0')
})

it.each(['video','remove'])('exits enlarged picture mode when switching to %s', async (action) => {
  const decode = media.decodeMedia
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => file.name.endsWith('.mp4')
    ? { kind:'movie',url:'blob:test',duration:18,file } : decode(file))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  const png = stem(1) + '.png'
  studio(action === 'video' ? [png,movie] : [png])
  fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'还在写' } })
  await screen.findByLabelText('放大看图')
  click('放大看图')
  expect(screen.queryByLabelText('正文')).toBeNull()
  click(action === 'video' ? '第 2 MP4' : '从作品移除')
  expect(screen.queryByLabelText<HTMLTextAreaElement>('正文')?.value).toBe('还在写')
  expect(screen.queryByRole('button',{ name:'保存版本' })).toBeTruthy()
})

it.each(['range','file','source','checksum'])('rejects malformed %s before using a stored recipe', async (part) => {
  await retimed()
  cleanup()
  const record = JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string,unknown>
  if (part === 'source') record.source = '../other-project.mp4'
  if (part === 'file') record.file = final
  if (part === 'range') record.range = { start:12,end:19 }
  if (part === 'checksum') record.range = { start:6,end:10 }
  localStorage.setItem(key,JSON.stringify(record))
  const read = vi.spyOn(media,'readCopy')
  studio(null)
  expect((await screen.findByRole('alert')).textContent).toMatch(/记录/)
  expect(read).not.toHaveBeenCalledWith('../other-project.mp4')
  expect(send('半速')).toBe(false)
  expect(activeNote()?.media?.[0]).toBe(rendered)
})
it('preserves a pre-metadata project and treats its immutable copy as the available source', async () => {
  const note = { id:'entry',base:'entry',kind:'current',version:2,title:'旧作',channel:'小红书',body:'未保存',tags:'',media:[rendered] }
  const raw = JSON.stringify({ entries:[note],active:'entry',positions:{} })
  localStorage.setItem('mediadesk.local-drafts.v1',raw)
  vi.spyOn(media,'decodeMedia').mockImplementation(async file => ({ kind:'movie',url:'blob:old',duration:18.5,file }))
  vi.spyOn(HTMLMediaElement.prototype,'pause').mockImplementation(() => {})
  studio([movie])
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('删掉 6 到 9 秒')).toBe(true)
  expect(screen.getByText(/^15.5 秒 ·/)).toBeTruthy()
  expect(localStorage.getItem(key)).toBeNull()
  expect(localStorage.getItem('mediadesk.local-drafts.v1')).toBe(raw)
})
it('does not replace the draft if the recipe cannot be stored', async () => {
  studio(photos)
  await waitFor(() => { expect(target).not.toBe('') })
  expect(send('调暖一点')).toBe(true)
  const write = Storage.prototype.setItem.bind(localStorage)
  vi.spyOn(Storage.prototype,'setItem').mockImplementation((id,value) => {
    if (id.startsWith('alca.media-edit.v1:')) throw Error('quota')
    write(id,value)
  })
  click('采用到暂存稿')
  expect((await screen.findByRole('alert')).textContent).toContain('无法保存副本的编辑记录')
  expect(activeNote()).toBeUndefined()
  expect(readShelf().works[0]?.revisions[0]?.media).toEqual(photos)
})

it('opens a separate companion video and returns to the exact unsaved photo text', async () => {
  const shelf = readShelf()
  shelf.works.push({ id: 'clip', channel: '抖音', revisions: [
    { title: '海边', body: '晨光', tags: '', media: [movie], version: 1, reviewed: false },
  ] })
  persist(readShelf(), shelf)
  studio(photos, true)
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '未完成的旅行' } })
  const button = (name: string) => screen.getByRole('button', { name })
  fireEvent.click(button('关联同题视频'))
  fireEvent.change(screen.getByLabelText('选择同题视频'), { target: { value: 'clip' } })
  fireEvent.click(button('确认关联'))
  fireEvent.click(button('同题视频 · 海边'))
  await waitFor(() => { expect(readShelf().current).toBe('clip') })
  expect(readShelf().works.find(w => w.id === 'entry')?.revisions[0]?.title).toBe('旅行')
  fireEvent.click(button('同题图文 · 未完成的旅行'))
  expect(screen.getByDisplayValue('未完成的旅行')).toBeTruthy()
  expect(draftFiles()).toEqual(photos)
})

it('keeps keyboard focus on the artwork as the next picture loads', async () => {
  studio(photos)
  await screen.findByText('1 / 3')
  const zoom = screen.getByRole('button', { name:'放大看图' })
  zoom.focus()
  fireEvent.keyDown(zoom, { key:'ArrowRight' })
  await screen.findByText('2 / 3')
  expect(document.activeElement === zoom).toBe(true)
  fireEvent.keyDown(zoom, { key:'ArrowRight' })
  await screen.findByText('3 / 3')
  expect(document.activeElement === zoom).toBe(true)
})

it('keeps focus on the album controls across loads so an arrow key can follow a click', async () => {
  studio(photos)
  await screen.findByText('1 / 3')
  const next = screen.getByRole('button', { name:'下一张' })
  next.focus()
  fireEvent.click(next)
  await screen.findByText('2 / 3')
  expect(document.activeElement).toBe(next)
  fireEvent.keyDown(next, { key:'ArrowRight' })
  await screen.findByText('3 / 3')
})

function conversation() {
  type Reply = { ok:boolean; data?:{ id:string; revision:string; media:string[]; selected:number; status:string } }
  const reply = vi.fn<(_id:string,result:Reply) => void>()
  let receive!: (request:object) => void
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(callback:typeof receive) => { receive = callback; return () => {} },
    onCancel:() => () => {}, reply,
  })
  vi.stubGlobal('fetch', async () => new Response('image'))
  const send = (args:unknown,sessionId='one') => {
    reply.mockClear()
    act(() => { receive({ args,sessionId,requestId:'query',expiresAt:Date.now()+10000 }) })
    expect(reply).toHaveBeenCalledOnce()
    return reply.mock.calls[0]![1]
  }
  const get = (sessionId='one') => send({ area:'media',action:'get' },sessionId)
  const update = ({ id,revision }:NonNullable<Reply['data']>, mediaId:string,instruction:string,sessionId='one') =>
    send({ area:'media',action:'update',id,revision,mediaId,instruction },sessionId)
  return { get,update,send }
}

const samples = [0,1,2,3,4].map(i => 'Sample-zh-' + String(i) + '.jpg')
for (const files of [samples,[1,2,3,4,5].map(i => stem(i)+'.png'),[1,2,3,4,5,6,7,8,9].map(i => stem(i)+'.png')]) {
  it('M14 removes one photo, undoes and retries without changing adjacent files in ' + String(files[0]) + ' × ' + String(files.length),async () => {
    const api = conversation()
    studio(files === samples ? null : files)
    await waitFor(() => { expect(target).not.toBe('') })
    const response = api.get()
    expect(response).toMatchObject({ ok:true,data:{ media:files,mediaCount:files.length,selected:1,source:files===samples?'sample':'work' } })
    expect(api.get('').data).toEqual(response.data)
    const old = readShelf()
    const second = files[1]!
    const remaining = [files[0],...files.slice(2)]
    for (const undo of [true,false]) {
      expect(api.update(api.get().data!,second,'删除第二张')).toMatchObject({ ok:true,data:{ status:'applying',selected:2,mediaId:second } })
      await waitFor(() => { expect(draftFiles()).toEqual(remaining) })
      expect(screen.queryByRole('region',{ name:'待采用的修改' })).toBeNull()
      if (undo) {
        fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'新段落' } })
        click('撤销移除')
        expect(draftFiles()).toEqual(files)
        expect(readJournal(localStorage).entries[0]?.body).toBe('新段落')
      }
    }
    expect(readShelf()).toEqual(old)
    expect(api.get().data).toMatchObject({ source:'draft',media:remaining })
    expect(api.update(response.data!,second,'删除第二张').ok).toBe(false)
    click('保存版本')
    expect(api.get().data?.media).toEqual(remaining)
    expect(readShelf().works[0]?.revisions[1]).toEqual(old.works[0]?.revisions[0])
  })
}

it('M13 uses the actual foreground draft and invalidates stale revisions even after switching back',async () => {
  const api = conversation()
  const view = studio(photos)
  await screen.findByText('1 / 3')
  click('第 2 张配图')
  fireEvent.change(screen.getByLabelText('标题'),{ target:{ value:'暂存的标题' } })
  const draft = api.get().data
  expect(draft).toMatchObject({ title:'暂存的标题',selected:2,source:'draft',media:photos })
  view('two')
  expect(api.get().ok).toBe(false)
  expect(api.update(draft!,photos[1]!,'删除第二张','two').ok).toBe(false)
  view('one')
  await screen.findByText('2 / 3')
  expect(api.update(draft!,photos[1]!,'删除第二张').ok).toBe(false)
  const beforeReturn = api.get().data!
  fireEvent(window,new Event('mediadesk:projects-changed'))
  const now = api.get().data!
  expect(now.revision).not.toBe(beforeReturn.revision)
  expect(api.update(beforeReturn,photos[1]!,'删除第二张').ok).toBe(false)
  for (const op of ['删除第二张','删除第一张和第二张','第二张调暖','删除作品','删除第 99 张']) {
    expect(api.update(now,photos[0]!,op).ok).toBe(false)
  }
  expect(api.update(now,photos[0]!,'第一张调暖一点').ok).toBe(true)
  await waitFor(() => { expect(draftFiles()).toEqual([changed,...photos.slice(1)]) })
  expect(api.get().data).toMatchObject({ title:'暂存的标题',selected:1 })
})

it('M14 trims automatically, preserves edits, and undoes only the video',async () => {
  const api = conversation()
  const clip = vi.fn(async (req:{ op:string }) => req.op==='read'?{ ok:true,bytes:new Uint8Array([1]) }:{ ok:true,file:rendered })
  vi.stubGlobal('mediaDeskMedia',clip)
  videoStudio()
  await waitFor(() => { expect(target).not.toBe('') })
  const reading = api.get()
  expect(reading).toMatchObject({ ok:true,data:{ media:[movie] } })
  expect(api.update(reading.data!,movie,'剪掉开头 2 秒')).toMatchObject({ ok:true,data:{ status:'applying' } })
  fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'新的片尾文字' } })
  await waitFor(() => { expect(draftFiles()).toEqual([rendered]) })
  expect(screen.getByText(/^16 秒 ·/)).toBeTruthy()
  expect(clip).toHaveBeenCalledWith(expect.objectContaining({ op:'clip',mute:false,cuts:[{ start:2,end:18,speed:1 }] }))
  click('撤销上次采用')
  await waitFor(() => { expect(draftFiles()).toEqual([movie]) })
  expect(readJournal(localStorage).entries[0]?.body).toBe('新的片尾文字')
})

it('M13 exposes no sample while a new project is loading',async () => {
  const api = conversation()
  const seed = Promise.withResolvers<object>()
  vi.stubGlobal('mediaDeskProjects',({ op }:{ op:string }) => op==='initialDraft'?seed.promise:Promise.resolve({ ok:true }))
  studio(null,true)
  expect(api.get('').ok).toBe(false)
  expect(screen.queryByRole('button',{ name:/山水之间，留白的艺术/ })).toBeNull()
  expect(screen.queryByRole('textbox',{ name:'标题' })).toBeNull()
  await act(async () => { seed.resolve({ channel:'小红书',title:'新稿',body:'本项目的正文' }) })
  expect(api.get('').data).toMatchObject({ source:'draft',title:'新稿',mediaCount:0,selected:0 })
})

it('M13 limits the sessionless bridge to a foreground media read, including before the first conversation',() => {
  const api = conversation()
  const view = studio(null)
  view('')
  const read = api.get('')
  expect(read).toMatchObject({ ok:true,data:{ media:samples,handoff:[],sample:true } })
  expect(api.send({ area:'works',action:'list' },'').ok).toBe(false)
  expect(api.send({ area:'media',action:'get',id:'entry' },'').ok).toBe(false)
  expect(api.update(read.data!,samples[1]!,'删除第二张','').ok).toBe(false)
  expect(readJournal(localStorage).token).toBeNull()
})

it('M13 keeps the implicit album during a text edit, then leaves an explicitly empty album empty after saving',async () => {
  const api = conversation()
  studio(null)
  fireEvent.change(screen.getByLabelText('标题'),{ target:{ value:'保留示例页' } })
  expect(api.get().data).toMatchObject({ media:samples,source:'draft',sample:true })
  for (const media of [...samples].reverse()) {
    const read = api.get().data!
    expect(api.update(read,media,'删除第'+String(read.media.length)+'张').ok).toBe(true)
    await waitFor(() => { expect(draftFiles()).toEqual(read.media.slice(0,-1)) })
  }
  expect(api.get().data).toMatchObject({ media:[],selected:0 })
  click('撤销移除')
  expect(draftFiles()).toEqual(samples.slice(0,1))
  expect(api.update(api.get().data!,samples[0]!,'删除第一张').ok).toBe(true)
  await waitFor(() => { expect(draftFiles()).toEqual([]) })
  click('保存版本')
  expect(api.get().data).toMatchObject({ media:[],selected:0,title:'保留示例页' })
  cleanup()
  studio(null,true)
  expect(api.get().data).toMatchObject({ media:[],selected:0 })
  expect(screen.getByRole('button',{ name:/保留示例页/ }).querySelector('img')).toBeNull()
})

it('M14 reports a failed second-photo render after restoring the first selection and allows a fresh retry',async () => {
  const api = conversation()
  studio(photos)
  await screen.findByText('1 / 3')
  const first = api.get().data!
  const bridge = Reflect.get(window,'mediaDeskMedia')
  const image = vi.fn(() => ({ ok:false,error:'无法写入 /private/example.png' }))
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) => op === 'image' ? image() : { ok:true, bytes:new Uint8Array([1]) })
  expect(api.update(first,photos[1]!,'第二张调暖').ok).toBe(true)
  await waitFor(() => { expect(image).toHaveBeenCalledOnce() })
  const failed = api.get().data!
  expect(failed).toMatchObject({ status:'error',selected:1,media:photos })
  expect(JSON.stringify(failed)).not.toContain('/private/')
  expect(draftFiles()).toBeUndefined()
  expect(api.update(first,photos[1]!,'第二张调暖').ok).toBe(false)
  vi.stubGlobal('mediaDeskMedia',bridge)
  expect(api.update(failed,photos[1]!,'第二张调暖').ok).toBe(true)
  await waitFor(() => { expect(draftFiles()).toEqual([photos[0],changed,photos[2]]) })
})

it.each(['stay','session','project','journal'] as const)('M14 while rendering the second photo, protect the latest target (%s)',async (mode) => {
  const api = conversation()
  const view = studio(photos)
  await screen.findByText('1 / 3')
  const first = api.get().data!
  fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'先改正文' } })
  const reply = Promise.withResolvers<{ ok:boolean;file:string }>()
  const render = vi.fn(() => reply.promise)
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op:string }) => op === 'image' ? render() : { ok:true, bytes:new Uint8Array([1]) })
  expect(api.update(first,photos[1]!,'第二张调暖').ok).toBe(true)
  await waitFor(() => { expect(render).toHaveBeenCalledOnce() })
  expect(api.get().data?.status).toBe('applying')
  fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'背景文字' } })
  if (mode === 'session') { view('two'); view('one') }
  if (mode === 'project') fireEvent(window,new Event('mediadesk:projects-changed'))
  if (mode === 'journal') localStorage.setItem(journalKey,JSON.stringify({ ...readJournal(localStorage), revision:'external' }))
  await act(async () => { reply.resolve({ ok:true,file:changed }) })
  await waitFor(() => { expect(screen.queryByText(/正在生成并核对副本/)).toBeNull() })
  if (mode === 'stay') {
    await waitFor(() => { expect(draftFiles()).toEqual([photos[0],changed,photos[2]]) })
    expect(api.get().data).toMatchObject({ status:'ready',selected:2 })
    fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'撤销前再改' } })
    click('撤销上次采用')
    await waitFor(() => { expect(draftFiles()).toEqual(photos) })
    expect(readJournal(localStorage).entries[0]?.body).toBe('撤销前再改')
  } else {
    expect(draftFiles()).toEqual(photos)
    expect(readJournal(localStorage).entries[0]?.body).toBe('背景文字')
    expect(localStorage.getItem('alca.media-edit.v1:' + changed)).toBeNull()
  }
  expect(api.update(first,photos[1]!,'删除第二张').ok).toBe(false)
})

it('M14 accepts a scoped media edit during preparation and returns to the new local draft',async () => {
  const api = conversation()
  studio(photos)
  await screen.findByText('1 / 3')
  click('发布准备')
  expect(api.update(api.get().data!,photos[1]!,'删除第二张').ok).toBe(true)
  await waitFor(() => { expect(draftFiles()).toEqual([photos[0],photos[2]]) })
  expect(screen.queryByRole('region',{ name:'发布准备' })).toBeNull()
  expect(readShelf().works[0]?.revisions[0]?.media).toEqual(photos)
  click('保存并准备')
  expect(screen.getByRole('region',{ name:'发布准备' }).textContent).toContain('版本 3')
})

const eightPhotos = Array.from({ length:8 },(_,i) => stem(i+1) + '.png')
const journalKey = 'mediadesk.local-drafts.v1'

it('M13-A1 starts a blank work without claiming a save or adding an unfinished item', async () => {
  const api = conversation()
  const view = studio(eightPhotos)
  await screen.findByText('1 / 8')
  click('第 4 张配图')
  const before = readJournal(localStorage)
  click('＋ 新建')
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe('')
  expect(screen.queryByText('已在本机暂存')).toBeNull()
  expect(readJournal(localStorage)).toEqual(before)
  click('抖音')
  expect(readJournal(localStorage).entries).toEqual([])
  view('two')
  expect(api.get('two').data).toMatchObject({ id:'entry',media:eightPhotos,selected:4 })
  view('one')
  expect(readJournal(localStorage).entries).toEqual([])
  cleanup()
  studio(null)
  expect(api.get('').data).toMatchObject({ id:'entry',media:eightPhotos,selected:4 })
  click('＋ 新建')
  fireEvent.change(screen.getByLabelText('话题'),{ target:{ value:'#新稿' } })
  expect(activeNote()).toMatchObject({ tags:'#新稿',kind:'fresh' })
  cleanup()
  studio(null)
  expect(screen.getByLabelText<HTMLTextAreaElement>('话题').value).toBe('#新稿')
  expect(screen.getByText('已恢复上次暂存的修改')).toBeDefined()
})

it('M13-A1 recovers the saved eight-page work, then changes pages, edits and saves without reviving a blank draft', async () => {
  const api = conversation()
  const shelf = readShelf()
  const version = { version:1, title:'八张照片', body:'正文', tags:'#照片', media:eightPhotos, reviewed:false }
  shelf.works.unshift({ id:'album', channel:'小红书', revisions:[version] })
  shelf.current = 'album'
  persist(readShelf(),shelf)
  const blank = { id:'placeholder', base:'album', kind:'fresh', channel:'小红书', version:1, title:'', body:'', tags:'' }
  const other = { ...blank, id:'keep', body:'另一个草稿' }
  const original = JSON.stringify({ revision:'r1', entries:[other,blank], active:blank.id, positions:{ album:4 }, removed:[] })
  localStorage.setItem(journalKey,original)
  const view = studio(null)
  expect(screen.getByLabelText<HTMLTextAreaElement>('标题').value).toBe(version.title)
  expect(screen.queryByText('已恢复上次暂存的修改')).toBeNull()
  expect(localStorage.getItem(journalKey)).toBe(original)
  expect(api.get('').data).toMatchObject({ id:'album',source:'work',selected:5,media:eightPhotos })
  expect(api.get().data).toEqual(api.get('').data)
  await screen.findByText('5 / 8')
  click('第 6 张配图')
  expect(readJournal(localStorage).active).toBeNull()
  expect(JSON.parse(localStorage.getItem(journalKey)!)).toMatchObject({ active:null })
  view('two')
  view('one')
  expect(api.get('').data).toMatchObject({ id:'album',selected:6,media:eightPhotos })
  fireEvent.change(screen.getByLabelText('正文'),{ target:{ value:'修改后的正文' } })
  expect(activeNote()).toMatchObject({ kind:'current', id:'album',media:eightPhotos })
  click('保存版本')
  cleanup()
  studio(null)
  expect(api.get('').data).toMatchObject({ id:'album',source:'work',selected:6,media:eightPhotos })
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('修改后的正文')
  expect(readJournal(localStorage)).toMatchObject({ active:null,entries:[other,blank] })
  expect(readShelf().works[0]?.revisions[1]).toEqual(version)
})
