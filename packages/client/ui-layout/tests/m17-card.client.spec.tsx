// @vitest-environment jsdom
/** Studio, actual card layout and journal with deterministic local canvas output and desktop transport. */
import { citationPages } from '../src/client/card-edit.ts'
import { Buffer, File as NativeFile } from 'node:buffer'
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { ImageBatch } from '../src/client/ImageBatch.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { readShelf, persist } from '../src/client/studio-store.ts'
import { readJournal } from '../src/client/draft-journal.ts'
import { renderCard } from '../src/client/render-card.ts'
import * as media from '../src/client/studio-media.ts'

const instruction = '将封面图片中的“最远不是终点”改成“距离不是叙事终点”，保留原说明。'
const card = '最远不是终点\n沿途风景'
const hint = '；原卡标题「最远不是终点」；原卡说明「沿途风景」'
const file = (n:number) => 'MediaDesk-11111111-1111-4111-8111-' + String(n).padStart(12,'0') + '.png'
const ids = (count:number) => Array.from({ length:count },(_,i) => file(i))
const copies = new Map<string,Uint8Array>()
const readPNG = (id:string) => new TextDecoder().decode(copies.get(id)?.slice(8,-12))
const draft = () => readJournal(localStorage).entries[0]
const click = (name:string) => fireEvent.click(screen.getByRole('button',{ name }))
const save = vi.fn(async (bytes:Uint8Array) => {
  const id = file(copies.size+20)
  copies.set(id,bytes)
  return { ok:true,file:id }
})

beforeEach(() => {
  vi.stubGlobal('File',NativeFile)
  vi.stubGlobal('crypto',webcrypto)
  vi.stubGlobal('URL',{ createObjectURL:() => webcrypto.randomUUID(),revokeObjectURL:vi.fn() })
  vi.stubGlobal('Image',class { naturalWidth = 1080; naturalHeight = 1440; async decode() {} })
  vi.stubGlobal('mediaDeskMedia',async ({ op,file,bytes }:{ op:string;file:string;bytes:Uint8Array }) =>
    op === 'image' ? save(bytes) : { ok:true,bytes:copies.get(file) ?? new Uint8Array([1]) })
  const texts:string[] = []
  const canvas:Partial<CanvasRenderingContext2D> = {
    save:vi.fn(),restore:vi.fn(),translate:vi.fn(),rotate:vi.fn(),drawImage:vi.fn(),fillRect:vi.fn(),
    beginPath:vi.fn(),arc:vi.fn(),stroke:vi.fn(),fillText:(text) => { texts.push(text) },
    measureText:text => ({ width:text.length*36 }) as TextMetrics,
  }
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(canvas as CanvasRenderingContext2D)
  const cardBytes = () => new Uint8Array([
    137,80,78,71,13,10,26,10,...new TextEncoder().encode(texts.splice(0).join('|')),0,0,0,0,73,69,78,68,174,66,96,130,
  ])
  vi.spyOn(HTMLCanvasElement.prototype,'toDataURL').mockImplementation(() =>
    'data:image/png;base64,'+Buffer.from(cardBytes()).toString('base64'))
  vi.spyOn(media,'png').mockImplementation(async () => cardBytes())
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); copies.clear(); save.mockClear() })

type Reply = { ok:boolean; data?:{ id:string; revision:string; media:string[]; status:string; message:string } }
function open(files?:string[]) {
  if (files) {
    const shelf = readShelf()
    shelf.current = 'entry'
    shelf.works.unshift({ id:'entry',channel:'小红书',revisions:[
      { title:'作品原题',body:'作品正文',tags:'#旅行',media:files,version:2,reviewed:false },
    ] })
    persist(readShelf(),shelf)
  }
  let receive!:(request:object) => void
  const reply = vi.fn<(_id:string,result:Reply) => void>()
  vi.stubGlobal('mediaDeskStudio',{ subscribe:(cb:typeof receive) => { receive = cb; return () => {} },onCancel:() => () => {},reply })
  const id = 'one' as SessionId
  const useSessions:AppFrameProps['useSessions'] = select => select({
    ids:[id],phase:'ready',projectionsBySession:{},byId:{ [id]:{ id,displayTitle:'项目',running:false,retainedBy:{ mainView:1 },blank:false,updatedAt:1 } },
  })
  const layout = { useSessions,renderSlot:() => null } as AppFrameProps
  const view = render(<Studio page="创作" layout={layout} running={0} agenda={() => {}} materials={() => {}} back={() => {}}>{pane => pane}</Studio>)
  const send = (args:object) => {
    reply.mockClear()
    act(() =>{  receive({ args,sessionId:id,requestId:'query',expiresAt:Date.now()+10000 }) })
    return reply.mock.calls[0]![1]
  }
  const read = () => send({ area:'media',action:'get' })
  const get = () => read().data!
  const update = (text:string,read=get(),index=0) => send({
    area:'media',action:'update',id:read.id,revision:read.revision,mediaId:read.media[index],instruction:text,
  })
  return { read,get,update,close:view.unmount }
}

it.each([8,12])('replaces only the verified page at %i pages, undoes, redoes and recognizes it after restart',async (count) => {
  const files = ids(count)
  copies.set(file(0),new Uint8Array(await (await renderCard(card,0,count)).arrayBuffer()))
  const api = open(files)
  await screen.findByText('1 / '+String(count))
  const old = readShelf()
  const read = api.get()
  expect(api.update(instruction+hint,read).ok).toBe(true)
  await waitFor(() => { expect(draft()?.media?.[0]).toBe(file(21)) })
  const next = [file(21),...files.slice(1)]
  expect(readPNG(file(21))).toBe('01  /  '+String(count).padStart(2,'0')+'|距离不是叙事终点|沿途风景')
  expect(api.get()).toMatchObject({ status:'ready',media:next,cardEdit:{
    revision:read.revision,original:file(0),file:file(21),page:1,from:'最远不是终点',to:'距离不是叙事终点',
  } })
  expect(draft()).toMatchObject({ title:'作品原题',body:'作品正文',tags:'#旅行',media:next })
  expect(api.update(instruction,read).ok).toBe(false)
  expect(readShelf()).toEqual(old)
  expect(save).toHaveBeenCalledOnce()
  await screen.findByText('1 / '+String(count))
  click('撤销上次采用')
  await waitFor(() => { expect(draft()?.media).toEqual(files) })
  await screen.findByText('1 / '+String(count))
  click('重做')
  await waitFor(() => { expect(draft()?.media).toEqual(next) })
  api.close()
  const reopened = open()
  await screen.findByText('1 / '+String(count))
  expect(reopened.update('把封面中的“距离不是叙事终点”改为“复看旅程”，不要改其他页。').ok).toBe(true)
  await waitFor(() => { expect(draft()?.media?.[0]).toBe(file(22)) })
  expect(readPNG(file(22))).toContain('复看旅程|沿途风景')
  expect(readShelf()).toEqual(old)
  await screen.findByText('1 / '+String(count))
  click('保存版本')
  const revisions = readShelf().works[0]?.revisions
  expect(revisions?.[0]).toMatchObject({ version:3,title:'作品原题',media:[file(22),...files.slice(1)] })
  expect(revisions?.[1]).toEqual(old.works[0]?.revisions[0])
})

it.each(['普通照片','少了封面','来源不符','写入失败','暂存失败','排版超长'])('keeps the original and reports a safe failure for %s',async (reason) => {
  const missing = reason === '少了封面'
  const files = ids(8).slice(missing ? 1 : 0)
  const source = await renderCard(card,missing ? 1 : 0,8)
  if (reason !== '普通照片') copies.set(files[0]!,new Uint8Array(await source.arrayBuffer()))
  if (reason === '写入失败') save.mockRejectedValueOnce(new Error('/private/path'))
  const api = open(files)
  await screen.findByText('1 / '+String(files.length))
  if (reason === '暂存失败') {
    const set = Storage.prototype.setItem.bind(localStorage)
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(function (this:Storage,key,value) {
      if (key === 'mediadesk.local-drafts.v1') throw new Error('/private/draft')
      set(key,value)
    })
  }
  const command = reason === '排版超长' ? instruction.replace('距离不是叙事终点','字'.repeat(25)) : instruction
  const text = command+(reason === '来源不符' ? hint.replace('沿途风景','错误说明') : hint)
  expect(api.update(text).ok).toBe(true)
  if (reason === '暂存失败') {
    await waitFor(() => { expect(api.read()).toMatchObject({ ok:false,code:'storage' }) })
    expect(readShelf().works[0]?.revisions[0]?.media).toEqual(files)
  } else {
    await waitFor(() => { expect(api.get().status).toBe('error') })
    expect(api.get().media).toEqual(files)
  }
  expect(JSON.stringify(api.read())).not.toContain('/private/')
  expect(draft()).toBeUndefined()
  expect(save).toHaveBeenCalledTimes(['写入失败','暂存失败'].includes(reason) ? 1 : 0)
})

it('changes unquoted text with a colon and a separator, refusing an unspecified change or another slot',async () => {
  const source = await renderCard(card,0,8)
  copies.set(file(0),new Uint8Array(await source.arrayBuffer()))
  const api = open(ids(8))
  await screen.findByText('1 / 8')
  const request = '将封面图片中的最远不是终点，改成：距离不是叙事终点'+hint
  expect(api.update('图片中的没改').ok).toBe(false)
  expect(api.update(request,api.get(),1).ok).toBe(false)
  expect(api.update(request).ok).toBe(true)
  await waitFor(() => { expect(draft()?.media?.[0]).toBe(file(21)) })
  expect(readPNG(file(21))).toBe('01  /  08|距离不是叙事终点|沿途风景')
})

const cards = [card,...Array.from({ length:7 },(_,i) => '故事第'+String(i+2)+'段\n其他页说明')]
it('keeps the local card text in a new project and edits the resumed draft without another approval',async () => {
  let initial = true
  vi.stubGlobal('mediaDeskProjects',async ({ op,index,bytes }:{ op:string;index:number;bytes:Uint8Array }) => {
    if (op === 'initialDraft') {
      if (!initial) return
      initial = false
      return { channel:'小红书', title:'作品原题', body:'正文', tags:'#旅行', cards }
    }
    if (op === 'seedImage') {
      copies.set(file(index),bytes)
      return { ok:true,file:file(index) }
    }
    return { ok:true }
  })
  const first = open()
  await screen.findByText('1 / 8')
  expect(draft()?.media).toEqual(ids(8))
  first.close()
  const api = open()
  await screen.findByText('1 / 8')
  expect(api.update(instruction).ok).toBe(true)
  await waitFor(() => { expect(draft()?.media).toEqual([file(28),...ids(8).slice(1)]) })
  expect(readPNG(file(28))).toBe('01  /  08|距离不是叙事终点|沿途风景')
  expect(api.get()).toMatchObject({ source:'draft',title:'作品原题' })
  expect(screen.queryByRole('region',{ name:'确认工作室操作' })).toBeNull()
})

it('the approved card batch can edit a named page after restart without a source hint',async () => {
  const commit = vi.fn<(_ids:string[]) => void>()
  const view = render(<ImageBatch source={{ cards,paths:[],sessionId:'one' }} existing={[]} title="一篇图文" detail=""
    commit={commit} cancel={() => {}} />)
  fireEvent.click(await screen.findByRole('button',{ name:'确认保存 · 8 张' }))
  await waitFor(() => { expect(commit).toHaveBeenCalledOnce() })
  const files = commit.mock.calls[0]![0]
  expect(await citationPages(files,'故事第2段')).toEqual({ matches:[2], unknown:[] })
  expect(await citationPages([...files.slice(0,7),file(99)],'沿途风景')).toEqual({ matches:[1], unknown:[8] })
  view.unmount()
  const api = open(files)
  await screen.findByText('1 / 8')
  expect(api.update('将第2张图片中的“其他页说明”换成“新的说明”，保留原标题。',api.get(),1).ok).toBe(true)
  await waitFor(() => { expect(draft()?.media).toEqual([files[0],file(28),...files.slice(2)]) })
  expect(readPNG(file(28))).toBe('02  /  08|故事第2段|新的说明')
})

it('never commits after leaving the original project while waiting for export',async () => {
  const source = await renderCard(card,0,8)
  copies.set(file(0),new Uint8Array(await source.arrayBuffer()))
  const gate = Promise.withResolvers<{ ok:boolean;file:string }>()
  save.mockImplementationOnce(async (bytes) => { copies.set(file(21),bytes); return gate.promise })
  const api = open(ids(8))
  await screen.findByText('1 / 8')
  expect(api.update(instruction+hint).ok).toBe(true)
  await waitFor(() => { expect(save).toHaveBeenCalledOnce() })
  fireEvent(window,new Event('mediadesk:projects-changed'))
  await act(async () => { gate.resolve({ ok:true,file:file(21) }); await gate.promise })
  await screen.findByText('1 / 8')
  expect(api.get().media).toEqual(ids(8))
  expect(draft()).toBeUndefined()
})
