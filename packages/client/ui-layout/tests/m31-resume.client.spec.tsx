// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen } from '@testing-library/react'
import { afterEach,expect,it } from 'vitest'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { CreatorIntent } from '../src/client/CreatorIntent.tsx'

const layout={ renderSlot:()=>null } as AppFrameProps
function show(title='日出',id='alpha'){
  return <CreatorIntent layout={layout} identity={id} media={[]} disabled={false}
    text={{ title,body:'观察',tags:'' }} work={{ id,channel:'小红书',revisions:[] }}/>
}
function openPanel(label:RegExp){
  const panel=screen.getByText(label).closest('details')
  if(!panel)throw Error('missing panel')
  panel.open=true
  fireEvent(panel,new Event('toggle'))
}
function fill(label:string,value:string){
  fireEvent.change(screen.getByLabelText(label),{ target:{ value } })
}
afterEach(()=>{cleanup();localStorage.clear()})
it('M31 replaces a broken checkpoint only when restarting a local task',()=>{
  localStorage.setItem('alca.run.1.alpha','{')
  render(show())
  expect(localStorage.getItem('alca.run.1.alpha')).toBe('{')
  openPanel(/^执行委托/)
  fireEvent.click(screen.getByText('开始整理'))
  expect(screen.getByText(/执行委托 · 已整理/)).toBeTruthy()
})
it('M31 treats an exact checkpoint as read only across edits and accounts',()=>{
  const { rerender }=render(show())
  openPanel(/^执行委托/)
  fireEvent.click(screen.getByText('开始整理'))
  rerender(show('日出','beta'))
  openPanel(/^执行委托/)
  expect(screen.getByText('开始整理')).toBeTruthy()
  rerender(show('新日出'))
  openPanel(/^执行委托/)
  expect(screen.getByText('开始整理')).toBeTruthy()
  rerender(show())
  expect(screen.getByText(/执行委托 · 已整理/)).toBeTruthy()
})
it('M33 revising the subject invalidates endorsements but keeps notes',()=>{
  render(show())
  openPanel(/^选题对照/)
  fill('选题 A','日出')
  fill('选题 B','倒影')
  fill('来源 1','课堂')
  fill('观察 1','提问频繁')
  fill('倾向 1','A')
  expect(screen.getByText(/优先试 A/)).toBeTruthy()
  fill('选题 A','地铁')
  expect(screen.queryByText(/优先试 A/)).toBeNull()
  expect(screen.getByLabelText('观察 1')).toHaveProperty('value','提问频繁')
  fill('倾向 1','B')
  expect(screen.getByText(/优先试 B/)).toBeTruthy()
})
it('M31 restores keyboard focus after a one-shot action disappears',()=>{
  render(show())
  openPanel(/^执行委托/)
  const trigger=screen.getByText('开始整理')
  const section=trigger.closest('details')
  if(!section)throw Error()
  section.open=true
  trigger.focus()
  fireEvent.click(trigger)
  expect(document.activeElement===section.querySelector('summary')).toBe(true)
  if(document.activeElement)fireEvent.keyDown(document.activeElement,{ key:'Escape' })
  expect(section.open).toBe(false)
})
it('M33 warns at the input limits for citations and observations',()=>{
  render(show())
  openPanel(/^选题对照/)
  fill('来源 1','文'.repeat(256))
  fill('观察 1','句'.repeat(300))
  expect(screen.getByText(/来源已到 256/)).toBeTruthy()
  expect(screen.getByText(/观察已到 300/)).toBeTruthy()
})
it('M35.1 mounts only active controls and preserves notes when reopened',()=>{
  render(show())
  expect(screen.queryByLabelText('制作要求')).toBeNull()
  expect(screen.queryByLabelText('选题 A')).toBeNull()
  const panel=screen.getByText('选题对照').closest('details')
  if(!panel)throw Error('missing panel')
  const toggle=(open:boolean)=>{
    panel.open=open
    fireEvent(panel,new Event('toggle'))
  }
  toggle(true)
  fill('选题 A','水面')
  toggle(false)
  expect(screen.queryByLabelText('选题 A')).toBeNull()
  toggle(true)
  expect(screen.getByLabelText('选题 A')).toHaveProperty('value','水面')
})
