// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MusePreview } from '../src/client/MusePreview.tsx'

afterEach(() => {cleanup();vi.unstubAllGlobals()})
const session={ id:'old',title:'原会话',cwd:'/old',retainedBy:{ mainView:1 } }
const layout={ useSessions:(pick: (input:object)=>unknown)=>pick({ byId:{ old:session } }),renderSlot:()=>null }
it('opens a session tree and returns to the unchanged work',async()=>{
  const view=render(<><textarea defaultValue="原稿"/><MusePreview layout={layout as never}/></>)
  fireEvent(window,new Event('mediadesk:files'))
  const tree=await view.findByRole('region',{ name:'会话文件' })
  expect(tree).toBeTruthy()
  fireEvent.click(view.getByRole('button',{ name:'返回作品' }))
  expect(view.queryByRole('region',{ name:'会话文件' })).toBeNull()
  expect(view.getByDisplayValue('原稿')).toBeTruthy()
})

import { File as NativeFile } from 'node:buffer'
import { waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { apply, inject } from '../../ui-sidebar-files/src/client/index.ts'

async function bridge(){
  const ctx = new Context()
  const list = vi.fn(async (_id:string,path:string) => ({ ok:true,value:{ truncated:false,entries:path === '.'
    ? [{ type:'directory',name:'cards' },{ type:'file',name:'文案.txt' },{ type:'file',name:'.hidden' }]
    : [{ type:'file',name:'10.png' },{ type:'file',name:'2.png' }] } }))
  const search = vi.fn(async ()=>({ ok:true,value:{ matches:[{ type:'file',path:'cards/2.png' }],truncated:false,incomplete:false } }))
  const register=()=>()=>{}
  ctx.provide('sessions',{ list:{ getSnapshot:()=>({ byId:{ old:session } }) } } as never)
  ctx.provide('slots',{ inject:register,registerFactory:register,register } as never)
  ctx.provide('locale',{ bind:()=>()=>'',register } as never)
  ctx.provide('sidebarRightTabs',{ register,entries:()=>[] } as never)
  ctx.provide('sidebarRight',{ commandTarget: () => undefined } as never)
  ctx.provide('remote',{ workspaceFiles:{ list,search } } as never)
  ctx.provide('remote:workspaceFiles',{ list,search } as never)
  vi.stubGlobal('mediaDeskPreview',true)
  const fiber=ctx.plugin({ inject:[...inject],apply })
  await fiber.await()
  return { fiber,list,search }
}
it('uses the native directory service, refuses another session and retains checked pages across searches and previews',async()=>{
  const { fiber,list,search }=await bridge()
  vi.stubGlobal('File',NativeFile)
  const media=vi.fn(async({ path }:{ path:string })=>({ ok:true,file:path,bytes:new TextEncoder().encode('原文') }))
  vi.stubGlobal('mediaDeskMedia',media)
  const received=vi.fn()
  window.addEventListener('mediadesk:import-files',received)
  try {
    const view=render(<MusePreview layout={layout as never}/>)
    for (const detail of [{ sessionId:'other',path:'.' },{ sessionId:'old',path:'../other' }]) {
      const bad = new CustomEvent('mediadesk:workspace-files',{ cancelable:true,detail:{
        ...detail,query:'',signal:new AbortController().signal,complete:vi.fn(),
      } })
      expect(window.dispatchEvent(bad)).toBe(true)
    }
    expect(list).not.toHaveBeenCalled()
    fireEvent(window,new Event('mediadesk:files'))
    fireEvent.click(await view.findByText('cards'))
    expect(view.queryByText('.hidden')).toBeNull()
    fireEvent.click(await view.findByLabelText('选择 cards/10.png'))
    fireEvent.click(view.getByText('文案.txt'))
    expect(await view.findByText('原文')).toBeTruthy()
    fireEvent.click(view.getByText('返回目录'))
    expect((view.getByLabelText('选择 cards/10.png') as HTMLInputElement).checked).toBe(true)
    fireEvent.change(view.getByRole('searchbox'),{ target:{ value:'2.png' } })
    fireEvent.click(await view.findByLabelText('选择 cards/2.png'))
    expect(search).toHaveBeenCalledWith('old',expect.objectContaining({ query:'2.png' }),expect.anything())
    fireEvent.click(view.getByText('加入当前作品'))
    await waitFor(()=>{ expect(received).toHaveBeenCalledOnce() })
    expect(received.mock.calls[0]?.[0].detail.files.map((f:File)=>f.name)).toEqual(['cards/2.png','cards/10.png'])
    expect(media).toHaveBeenCalledWith({ op:'preview',sessionId:'old',cwd:'/old',path:'cards/2.png' })
    expect(view.queryByRole('region')).toBeNull()
  } finally {
    window.removeEventListener('mediadesk:import-files',received)
    await fiber.dispose()
  }
})
it('reviews 8 ordered images and 2 text files in a chat ZIP, leaving the overview unchecked until requested',async()=>{
  vi.stubGlobal('File',NativeFile)
  const release=vi.fn()
  vi.stubGlobal('URL',{ createObjectURL:()=> 'blob:test',revokeObjectURL:release })
  const pages=Array.from({ length:8 },(_,i)=>'cards/0'+(i+1)+'.png')
  const names=['总览.png','标题.txt','文案.md',...pages].reverse()
  vi.stubGlobal('mediaDeskMedia',vi.fn(async({ op }:{ op:string })=>op==='preview'
    ? { ok:true,file:'发布包.zip',bytes:Uint8Array.of(1) }
    : { ok:true,entries:names.map(name=>({ name,bytes:new TextEncoder().encode('测试 '+name) })) }))
  const received=vi.fn()
  window.addEventListener('mediadesk:import-files',received)
  try {
    const view=render(<MusePreview layout={layout as never}/>)
    fireEvent(window,new CustomEvent('mediadesk:preview-file',{ detail:{ sessionId:'old',cwd:'/old',path:'发布包.zip' } }))
    const checked=await view.findAllByRole('checkbox',{ checked:true })
    expect(checked.map(el=>el.getAttribute('aria-label'))).toEqual(pages.map(name=>'选择 '+name))
    expect((view.getByLabelText('选择 总览.png') as HTMLInputElement).checked).toBe(false)
    fireEvent.click(view.getByText('文案.md'))
    expect(await view.findByText('测试 文案.md')).toBeTruthy()
    expect(received).not.toHaveBeenCalled()
    fireEvent.click(view.getByText('加入当前作品'))
    expect(received.mock.calls[0]?.[0].detail.files.map((f:File)=>f.name)).toEqual(pages)
    expect(received.mock.calls[0]?.[0].detail.selected).toBe(true)
    expect(release).toHaveBeenCalledTimes(9)
    expect(view.queryByRole('region')).toBeNull()
  } finally { window.removeEventListener('mediadesk:import-files',received) }
})

it('cancels a pending image handoff when the session starts work and restores the controls when idle',async()=>{
  const { fiber }=await bridge()
  const pending=Promise.withResolvers<unknown>()
  vi.stubGlobal('mediaDeskMedia',vi.fn(()=>pending.promise))
  const received=vi.fn()
  window.addEventListener('mediadesk:import-files',received)
  const active={ ...layout,useSessions:(pick:(input:object)=>unknown)=>pick({ byId:{ old:{ ...session,running:true } } }) }
  try {
    const view=render(<MusePreview layout={layout as never}/>)
    fireEvent(window,new Event('mediadesk:files'))
    fireEvent.click(await view.findByText('cards'))
    fireEvent.click(await view.findByLabelText('选择 cards/2.png'))
    fireEvent.click(view.getByText('加入当前作品'))
    expect(view.getByText('正在读取…')).toBeTruthy()
    view.rerender(<MusePreview layout={active as never}/>)
    expect((view.getByText('加入当前作品') as HTMLButtonElement).disabled).toBe(false)
    pending.resolve({ ok:true,file:'2.png',bytes:Uint8Array.of(1) })
    await pending.promise
    view.rerender(<MusePreview layout={layout as never}/>)
    expect(received).not.toHaveBeenCalled()
    expect((view.getByText('加入当前作品') as HTMLButtonElement).disabled).toBe(false)
  } finally {
    window.removeEventListener('mediadesk:import-files',received)
    await fiber.dispose()
  }
})
