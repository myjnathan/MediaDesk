// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { File as NativeFile } from 'node:buffer'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImageBatch } from '../src/client/ImageBatch.tsx'

beforeEach(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.open = true },
    close(this: HTMLDialogElement) { this.open = false },
  })
  vi.stubGlobal('File',NativeFile)
  vi.stubGlobal('Image',class {
    naturalWidth = 2
    naturalHeight = 2
    decode() { return Promise.resolve() }
  })
  vi.stubGlobal('crypto',webcrypto)
  const urls = new Set()
  vi.stubGlobal('URL',{
    createObjectURL: () => {
      const label = 'blob:' + webcrypto.randomUUID()
      urls.add(label)
      return label
    },
    revokeObjectURL: (id: string) => urls.delete(id),
  })
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype,'close')
  vi.unstubAllGlobals()
})

function sample(index:number) {
  // The browser decode step is mocked. This fixture covers writes after successful decoding.
  const bytes = new Uint8Array(50)
  bytes.set([137,80,78,71,13,10,26,10,index])
  bytes.set([0,0,0,0,73,69,78,68,174,66,96,130],38)
  return new File([bytes],'cards/'+String(index)+'.png')
}

it('never attaches a partial batch when the last export fails', async () => {
  const commit = vi.fn()
  let n = 0
  const media = vi.fn(() => Promise.resolve(++n === 8 ? { ok:false,error:'磁盘空间不足' } : { ok:true,file:'copy-'+String(n) }))
  vi.stubGlobal('mediaDeskMedia',media)
  const view=render(<ImageBatch source={Array.from({ length:8 },(_,i)=>sample(i))} existing={[]}
    title="八张配图" detail="临时稿" commit={commit} cancel={vi.fn()} />)
  const submit=await view.findByRole('button',{ name:/确认加入.*8 张/ })
  expect(media).not.toHaveBeenCalled()
  fireEvent.click(submit)
  const error=await view.findByRole('alert')
  expect(error.textContent).toContain('本次未加入作品')
  expect(error.textContent).toContain('副本保留在资料中')
  expect(media).toHaveBeenCalledTimes(8)
  expect(commit).not.toHaveBeenCalled()
})

it('withdrawing an approval during export prevents subsequent writes and any attachment',async () => {
  const commit=vi.fn()
  let release=() => {}
  const result=new Promise((resolve) => { release=() => { resolve({ ok:true,file:'copy.png' }) } })
  const media=vi.fn(()=>result)
  vi.stubGlobal('mediaDeskMedia',media)
  const view=render(<ImageBatch source={[sample(1),sample(2)]} existing={[]}
    title="两张图片" detail="临时稿" commit={commit} cancel={vi.fn()} />)
  fireEvent.click(await view.findByRole('button',{ name:/确认加入.*2 张/ }))
  await waitFor(()=>{ expect(media).toHaveBeenCalledTimes(1) })
  view.unmount()
  release()
  await result
  await new Promise((resolve) => { setTimeout(resolve,15) })
  expect(media).toHaveBeenCalledTimes(1)
  expect(commit).not.toHaveBeenCalled()
})

it('uses the local object URLs in model approval, never reading an unsaved File as a copy ID', async () => {
  const paths=['cards/01.png','cards/02.png']
  const post={ channel:'小红书', copy:{ title:'海边', body:'正文', tags:'#生活' }, paths, existing:[] }
  const media=vi.fn(async (req:{ op:string;path:string }) => {
    if(req.op !== 'preview') throw Error('unexpected local copy read')
    return { ok:true, file:req.path, bytes:new Uint8Array(await sample(1).arrayBuffer()) }
  })
  vi.stubGlobal('mediaDeskMedia',media)
  const view=render(<ImageBatch source={{ paths,sessionId:'s',cwd:'/project' }} existing={[]} post={post}
    title="海边" detail="正文" commit={vi.fn()} cancel={vi.fn()} />)
  await view.findByRole('button',{ name:/确认保存.*2 张/ })
  fireEvent.click(view.getByRole('button',{ name:'下一张' }))
  expect(view.getByText('2 / 2')).toBeTruthy()
  expect(media).toHaveBeenCalledTimes(2)
  expect(view.queryByRole('alert')).toBeNull()
  expect(view.container.querySelectorAll('img[src^="blob:"]')).toHaveLength(3)
})
