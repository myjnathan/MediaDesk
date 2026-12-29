// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectStrip } from '../src/client/ProjectStrip.tsx'
import { useProjectSwitch } from '../src/client/ProjectSwitch.tsx'

const source = { ok:true, current:'a', rows:[{ id:'a', name:'原项目' }, { id:'b', name:'湖畔' }, { id:'c', name:'山居' }] }
const button = (name:string) => screen.getByRole('button',{ name })
const draft = () => screen.getByRole<HTMLTextAreaElement>('textbox')
function Desk() {
  const switching = useProjectSwitch()
  return <>
    <ProjectStrip switching={switching}/>
    <div inert={!!switching.pending}>原稿</div>
    {switching.panel}
  </>
}
type Request = { op:string; id:string; ticket:number; text:string }
async function mount(reply:(r: Request) => unknown) {
  const bridge = vi.fn(async (r:Request) => r.op==='list' ? source : reply(r))
  vi.stubGlobal('mediaDeskProjects',bridge)
  await act(async () => { render(<Desk/>) })
  return bridge
}
afterEach(()=>{ cleanup(); vi.unstubAllGlobals() })

it('accepts text before startup, keeps the newest choice and restores each cancelled project independently',async()=>{
  const slow = Promise.withResolvers<object>()
  const next = Promise.withResolvers<object>()
  const again = Promise.withResolvers<object>()
  let bStarts=0
  const bridge = await mount(({ op,id })=>op==='stage' ? id==='b' ? ++bStarts===1 ? slow.promise : again.promise : next.promise : source)
  fireEvent.click(button('湖畔'))
  expect(draft().getAttribute('aria-label')).toContain('湖畔')
  expect(document.activeElement).toBe(draft())
  expect(screen.getByText('原稿').hasAttribute('inert')).toBe(true)
  fireEvent.input(draft(),{ target:{ value:'海风' } })
  fireEvent.click(button('山居'))
  expect(draft().value).toBe('')
  fireEvent.input(draft(),{ target:{ value:'山林' } })
  await act(async()=>{slow.resolve({ ok:true,ticket:1 })})
  expect(document.activeElement).toBe(draft())
  expect(draft().value).toBe('山林')
  fireEvent.click(button('取消切换'))
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByText('原稿').hasAttribute('inert')).toBe(false)
  fireEvent.click(button('山居'))
  expect(draft().value).toBe('山林')
  fireEvent.keyDown(draft(),{ key:'Escape' })
  await act(async()=>{next.resolve({ ok:true,ticket:2 })})
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op:'activate' }))
  await act(async()=>{fireEvent.click(button('湖畔'))})
  expect(draft().value).toBe('海风')
})

it('does not activate during IME, captures input up to the activation receipt, and never submits',async()=>{
  const ready=Promise.withResolvers<object>()
  const activated=Promise.withResolvers<object>()
  const bridge=await mount(({ op })=>op==='stage'?ready.promise:op==='activate'?activated.promise:{ ok:true })
  fireEvent.click(button('湖畔'))
  fireEvent.compositionStart(draft())
  fireEvent.input(draft(),{ target:{ value:'水' } })
  fireEvent.keyDown(draft(),{ key:'Enter',isComposing:true })
  await act(async()=>{ready.resolve({ ok:true,ticket:7 })})
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op:'activate' }))
  fireEvent.compositionEnd(draft())
  fireEvent.input(draft(),{ target:{ value:'水面' } })
  await waitFor(()=>{expect(bridge).toHaveBeenCalledWith({ op:'activate',id:'b',ticket:7 })})
  fireEvent.input(draft(),{ target:{ value:'水面波纹' } })
  await act(async()=>{activated.resolve({ ok:true })})
  expect(bridge.mock.calls.filter(([r])=>r.op==='deliver')).toEqual([[{ op:'deliver',ticket:7,text:'水面波纹' }]])
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(bridge.mock.calls.some(([r])=>r.op==='send')).toBe(false)
})

it('keeps failed input editable and retries without mixing old failures',async()=>{
  const retry=Promise.withResolvers<object>()
  let count=0
  await mount(({ op })=>op==='stage'&&++count===1 ? { ok:false } : retry.promise)
  await act(async()=>{fireEvent.click(button('湖畔'))})
  expect(document.querySelector('[data-project-switch="error"]')).toBeTruthy()
  fireEvent.input(draft(),{ target:{ value:'还可以写' } })
  fireEvent.click(button('重试'))
  expect(draft().value).toBe('还可以写')
  expect(document.activeElement).toBe(draft())
  fireEvent.click(button('取消切换'))
  await act(async()=>{retry.reject(Error('过期'))})
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('retains failed B while switching through C and clears the source copy only after host acceptance',async()=>{
  const bridge=await mount(({ op,id })=>op==='stage' ? id==='b' ? { ok:false } : { ok:true,ticket:3 } : { ok:true })
  await act(async()=>{fireEvent.click(button('湖畔'))})
  fireEvent.input(draft(),{ target:{ value:'水面' } })
  fireEvent.click(button('返回原项目'))
  await act(async()=>{fireEvent.click(button('山居'))})
  expect(bridge).toHaveBeenCalledWith({ op:'deliver',ticket:3,text:'',parked:[{ id:'b',text:'水面' }] })
  expect(screen.queryByText('已留字')).toBeNull()
})

it('keeps the last composition with B if C is chosen before compositionend',async()=>{
  const wait=Promise.withResolvers<object>()
  await mount(()=>wait.promise)
  fireEvent.click(button('湖畔'))
  fireEvent.compositionStart(draft())
  fireEvent.input(draft(),{ target:{ value:'hai' } })
  fireEvent.click(button('山居'))
  expect(draft().getAttribute('aria-label')).toContain('湖畔')
  await act(async()=>{
    fireEvent.compositionEnd(draft())
    fireEvent.input(draft(),{ target:{ value:'海' } })
  })
  expect(draft().getAttribute('aria-label')).toContain('山居')
  expect(draft().value).toBe('')
  fireEvent.click(button('湖畔'))
  expect(draft().value).toBe('海')
})

it('locks old workspace controls while leaving other project selectors and cancel enabled',async()=>{
  const wait=Promise.withResolvers<object>()
  await mount(()=>wait.promise)
  fireEvent.click(button('湖畔'))
  for (const name of ['新项目','重命名 原项目','新建对话','扩展中心','项目文件夹']) {
    expect(button(name).closest('[inert],:disabled')).not.toBeNull()
  }
  for (const name of ['原项目','山居','取消切换']) expect(button(name).closest('[inert],:disabled')).toBeNull()
  fireEvent.click(button('取消切换'))
  expect(button('新项目').closest('[inert],:disabled')).toBeNull()
})
