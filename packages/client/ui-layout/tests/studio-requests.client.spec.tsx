// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { StudioRequests } from '../src/client/StudioRequests.tsx'

type Request = { requestId:string;sessionId:string;expiresAt:number;args:unknown }
function mounted() {
  const reply=vi.fn()
  const commit=vi.fn(()=>({ ok:true,message:'完成' }))
  let receive:(r:Request)=>void = () => { throw Error('not subscribed') }
  let cancel:(id:string)=>void = () => { throw Error('not subscribed') }
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(handler:typeof receive)=>{receive=handler;return ()=>{}},
    onCancel:(handler:typeof cancel)=>{cancel=handler;return ()=>{}},
    reply,
  })
  const prepare=vi.fn(()=>({ title:'移除临时稿《海》',detail:'可以恢复',commit }))
  const view=(id='one' as SessionId,blocked=false)=>{
    const useSessions: AppFrameProps['useSessions'] = select => select({
      ids:[id],phase:'ready',projectionsBySession:{},
      byId:{ [id]:{ id,displayTitle:'海',title:'海',running:true,retainedBy:{ mainView:1 },blank:false,updatedAt:1 } },
    })
    return <StudioRequests layout={{ useSessions }} blocked={blocked} prepare={prepare}/>
  }
  const { rerender }=render(view())
  const send=(requestId='x',sessionId='one',args:unknown={})=>{ act(()=>{receive({ requestId,sessionId,expiresAt:Date.now()+1200,args })}) }
  return { prepare,reply,send,commit,cancel:()=>{ act(()=>{cancel('x')}) },switchSession:()=>{rerender(view('two' as SessionId))} }
}
beforeEach(()=>{
  vi.useFakeTimers()
})
afterEach(()=>{cleanup(); vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks()})
it('rejects a wrong session before any reads and will not replace a pending approval',()=>{
  const a=mounted()
  a.send('unknown','foreign')
  expect(a.prepare).not.toHaveBeenCalled()
  a.send();a.send('second')
  expect(a.prepare).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('region',{ name:'确认工作室操作' })).toBeTruthy()
  expect(a.commit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{ name:'确认移除' }))
  expect(a.commit).toHaveBeenCalledTimes(1)
  expect(a.reply.mock.calls.map(row=>row[1].ok)).toEqual([false,false,true])
})
for(const mode of ['reject','escape','expire','switch','cancel']) {
  it('prevents a delayed commit after '+mode,()=>{
    const a=mounted()
    a.send()
    const confirm=screen.getByRole('button',{ name:'确认移除' })
    if(mode==='escape')fireEvent.keyDown(confirm,{ key:'Escape' })
    if(mode==='switch')a.switchSession()
    if(mode==='reject')fireEvent.click(screen.getByRole('button',{ name:'取消' }))
    if(mode==='cancel')a.cancel()
    if(mode==='expire')act(()=>{vi.advanceTimersByTime(1500)})
    fireEvent.click(confirm)
    expect(a.reply).toHaveBeenCalledExactlyOnceWith('x',expect.objectContaining({ ok:false }))
    expect(a.commit).not.toHaveBeenCalled()
    expect(screen.queryByRole('region',{ name:'确认工作室操作' })).toBeNull()
  })
}
it('reviews a new project without writing to the source workspace',()=>{
  const a=mounted()
  const seed={ area:'projects',action:'create',projectName:'手术机器人',channel:'小红书',title:'谁在操作？',body:'给读者的导语' }
  a.send('new','one',seed)
  expect(screen.getByText(/新建项目.*手术机器人/)).toBeTruthy()
  expect(a.prepare).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{ name:'取消' }))
  expect(a.reply).toHaveBeenCalledWith('new',expect.objectContaining({ ok:false }))
  a.send('new2','one',seed)
  fireEvent.click(screen.getByRole('button',{ name:'确认新建' }))
  expect(a.reply).toHaveBeenCalledWith('new2',expect.objectContaining({ ok:true }))
  expect(a.commit).not.toHaveBeenCalled()
})

const project = { area: 'projects', action: 'create', projectName: '手术机器人', channel: '小红书',
  title: '谁在操作？', body: '给读者的导语', cards: ['封面\n第一页', '分工\n第二页', '提问\n第三页'] }

it('rejects incomplete cards or source file requests without offering a text-only approval', () => {
  const a = mounted()
  for (const extra of [{ cards: [] }, { cards: ['标题'] }, { cards: Array(13).fill('标题\n说明') },
    { images: ['secret.png'] }, { channel: undefined }]) {
    a.send('new', 'one', { ...project, ...extra })
    expect(screen.queryByRole('region')).toBeNull()
    expect(a.reply).toHaveBeenLastCalledWith('new', expect.objectContaining({ ok: false }))
  }
})

it('reviews the entire new project album without saving copies in the original project', async () => {
  const media = vi.fn()
  vi.stubGlobal('mediaDeskMedia', media)
  vi.stubGlobal('URL', { createObjectURL: (file: File) => 'blob:' + file.name, revokeObjectURL: vi.fn() })
  const cards = await import('../src/client/render-card.ts')
  const draw = vi.spyOn(cards, 'renderCard').mockImplementation(async (_, i) => new File(['png'], i + '.png'))
  const a = mounted()
  for (const decision of ['取消', '确认新建']) {
    await act(async () => { a.send(decision, 'one', project) })
    expect(screen.getByText(/新建项目.*手术机器人/)).toBeTruthy()
    expect(screen.getByText(project.body)).toBeTruthy()
    expect(a.reply).toHaveBeenLastCalledWith(decision,expect.objectContaining({ ok:false,code:'project_review_ready' }))
    expect(a.commit).not.toHaveBeenCalled()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(draw.mock.calls).toEqual(project.cards.map((card, index) => [card, index, 3]))
    draw.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '下一张' }))
    expect(screen.getByText('2 / 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(decision) }))
    expect(a.reply).toHaveBeenLastCalledWith(decision, expect.objectContaining({ ok: decision === '确认新建' }))
  }
  expect(media).not.toHaveBeenCalled()
  expect(a.prepare).not.toHaveBeenCalled()
})

it('keeps approvals separate across two live sessions, including an intervening read and a background result', () => {
  const reply = vi.fn()
  const commit = vi.fn((title: string) => ({ ok: true, message: title }))
  const prepare = vi.fn((arg: unknown) => {
    if (typeof arg !== 'string') return { ok: true, message: '只读' }
    return { title: arg, detail: '核对', commit: () => commit(arg) }
  })
  let receive!: (r:Request) => void
  vi.stubGlobal('mediaDeskStudio', {
    subscribe: (fn: typeof receive) => { receive = fn; return () => {} },
    onCancel: () => () => {}, reply,
  })
  const ids = ['a','b'] as SessionId[]
  const view = (current:string) => {
    const useSessions: AppFrameProps['useSessions'] = select => select({
      ids, phase:'ready', projectionsBySession:{},
      byId: Object.fromEntries(ids.map(id => [id, { id,displayTitle:id,running:true,
        retainedBy:{ mainView: Number(id === current) },blank:false,updatedAt:1 }])),
    })
    return <StudioRequests layout={{ useSessions }} blocked={false} prepare={prepare}/>
  }
  const send = (id:string,sessionId:string,args:unknown) => act(() => {
    receive({ requestId:id,sessionId,args,expiresAt:Date.now()+1500 })
  })
  const app = render(view('a'))
  send('one','a','保存甲')
  const old = screen.getByRole('button',{ name:'确认保存' })
  send('read','a',{ area:'works', action:'list' })
  expect(reply).toHaveBeenCalledExactlyOnceWith('read',{ ok:true,message:'只读' })
  app.rerender(view('b'))
  fireEvent.click(old)
  expect(screen.queryByText('保存甲')).toBeNull()
  send('two','b','保存乙')
  expect(screen.getByText('保存乙')).toBeTruthy()
  app.rerender(view('a'))
  expect(screen.getByText('保存甲')).toBeTruthy()
  expect(commit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{ name:'确认保存' }))
  expect(commit).toHaveBeenCalledExactlyOnceWith('保存甲')
  act(() => { vi.advanceTimersByTime(1800) })
  app.rerender(view('b'))
  expect(screen.queryByText('保存乙')).toBeNull()
  expect(reply.mock.calls.map(([id,r])=>[id,r.ok])).toEqual([['read',true],['one',true],['two',false]])
  send('three','a','保存丙')
  expect(screen.queryByText('保存丙')).toBeNull()
  app.rerender(view('a'))
  expect(screen.getByText('保存丙')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{ name:'取消' }))
  expect(reply).toHaveBeenLastCalledWith('three',expect.objectContaining({ ok:false }))
})

it('supersedes only an uncommitted album of the same name and rejects the old click',async()=>{
  vi.stubGlobal('URL',{ createObjectURL:()=> 'blob:picture',revokeObjectURL:vi.fn() })
  const cards=await import('../src/client/render-card.ts')
  vi.spyOn(cards,'renderCard').mockImplementation(async (_,i)=>new File(['png'],i+'.png'))
  const a=mounted()
  await act(async()=>{a.send('original','one',project)})
  const old=screen.getByRole('button',{ name:'确认新建 · 3 张' })
  const next={ ...project,cards:[project.cards[0],project.cards[2]] }
  a.send('other','one',{ ...next,projectName:'无关项目' })
  expect(a.reply).toHaveBeenLastCalledWith('other',expect.objectContaining({ ok:false }))
  await act(async()=>{a.send('revised','one',next)})
  expect(old.isConnected).toBe(false)
  fireEvent.click(old)
  expect(a.reply.mock.calls.some(([_,result])=>result.ok)).toBe(false)
  fireEvent.click(screen.getByRole('button',{ name:'确认新建 · 2 张' }))
  expect(a.reply).toHaveBeenLastCalledWith('revised',expect.objectContaining({ ok:true }))
})
