// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { StudioRequests } from '../src/client/StudioRequests.tsx'

type Request = {requestId:string;sessionId:string;expiresAt:number;args:unknown}
function mounted() {
  const reply=vi.fn()
  const commit=vi.fn(()=>({ok:true,message:'完成'}))
  let receive:(r:Request)=>void = () => { throw Error('not subscribed') }
  let cancel:(id:string)=>void = () => { throw Error('not subscribed') }
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(handler:typeof receive)=>{receive=handler;return ()=>{}},
    onCancel:(handler:typeof cancel)=>{cancel=handler;return ()=>{}},
    reply,
  })
  const prepare=vi.fn(()=>({title:'移除临时稿《海》',detail:'可以恢复',commit}))
  const view=(id='one' as SessionId,blocked=false)=>{
    const useSessions: AppFrameProps['useSessions'] = select => select({
      ids:[id],phase:'ready',projectionsBySession:{},
      byId:{[id]:{id,displayTitle:'海',title:'海',running:true,retainedBy:{mainView:1},blank:false,updatedAt:1}},
    })
    return <StudioRequests layout={{useSessions}} blocked={blocked} prepare={prepare}/>
  }
  const {rerender}=render(view())
  const send=(requestId='x',sessionId='one')=>act(()=>{receive({requestId,sessionId,expiresAt:Date.now()+1200,args:{}})})
  return {prepare,reply,send,commit,cancel:()=>act(()=>{cancel('x')}),switchSession:()=>{rerender(view('two' as SessionId))}}
}
beforeEach(()=>{
  vi.useFakeTimers()
  const show=function(this:HTMLDialogElement){this.open=true}
  const close=function(this:HTMLDialogElement){this.open=false}
  Object.assign(HTMLDialogElement.prototype,{showModal:show,close})
})
afterEach(()=>{cleanup(); Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal'); Reflect.deleteProperty(HTMLDialogElement.prototype,'close'); vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks()})
it('rejects a wrong session before any reads and will not replace a pending approval',()=>{
  const a=mounted()
  a.send('unknown','foreign')
  expect(a.prepare).not.toHaveBeenCalled()
  a.send();a.send('second')
  expect(a.prepare).toHaveBeenCalledTimes(1)
  expect(a.commit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'确认移除'}))
  expect(a.commit).toHaveBeenCalledTimes(1)
  expect(a.reply.mock.calls.map(row=>row[1].ok)).toEqual([false,false,true])
})
for(const mode of ['reject','expire','switch','cancel']) {
  it('prevents a delayed commit after '+mode,()=>{
    const a=mounted()
    a.send()
    const confirm=screen.getByRole('button',{name:'确认移除'})
    if(mode==='switch')a.switchSession()
    if(mode==='reject')fireEvent.click(screen.getByRole('button',{name:'取消'}))
    if(mode==='cancel')a.cancel()
    if(mode==='expire')act(()=>{vi.advanceTimersByTime(1500)})
    fireEvent.click(confirm)
    expect(a.reply).toHaveBeenCalledExactlyOnceWith('x',expect.objectContaining({ok:false}))
    expect(a.commit).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
}
