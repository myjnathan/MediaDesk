// @vitest-environment jsdom
/** Studio with synthetic desktop IPC and media bytes. No website or desktop process. */
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { readJournal } from '../src/client/draft-journal.ts'
import { persist, readShelf } from '../src/client/studio-store.ts'

afterEach(()=>{
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('keeps the active Red draft, reopens the Douyin export and gates editing on loaded video',async ()=>{
  vi.stubGlobal('crypto',webcrypto)
  vi.stubGlobal('URL',{createObjectURL:()=> 'blob:export',revokeObjectURL:vi.fn()})
  vi.stubGlobal('mediaDeskMedia',async ()=>({ok:true,bytes:new Uint8Array([1])}))
  let receive!:(request:object)=>void
  type Result = {ok:boolean;data?:{id:string;draftKey:string;status:string}}
  const reply = vi.fn<(_id:string,result:Result)=>void>()
  vi.stubGlobal('mediaDeskStudio',{subscribe:(listener:typeof receive)=>{receive=listener;return ()=>{}},onCancel:()=>()=>{},reply})
  const sessionId = 'one' as SessionId
  const useSessions:AppFrameProps['useSessions'] = select=>select({
    ids:[sessionId],phase:'ready',projectionsBySession:{},
    byId:{[sessionId]:{id:sessionId,displayTitle:'摄影',running:false,retainedBy:{mainView:1},blank:false,updatedAt:1}},
  })
  const layout = {useSessions,renderSlot:()=>null} as AppFrameProps
  const shelf = readShelf()
  shelf.current='source'
  shelf.works.unshift({id:'source',channel:'小红书',revisions:[
    {version:1,title:'教学图解',body:'湖面',tags:'#构图',reviewed:false,media:[]},
  ]})
  persist(readShelf(),shelf)
  const mount = ()=>render(<Studio page="创作" layout={layout} running={0} agenda={()=>{}} materials={()=>{}} back={()=>{}}>
    {pane=>pane}
  </Studio>)
  const ask = (args:object)=>{
    reply.mockClear()
    act(()=>{receive({args:{area:'media',...args},sessionId,requestId:'read',expiresAt:Date.now()+10000})})
    return reply.mock.calls[0]![1]
  }
  const first = mount()
  const job = webcrypto.randomUUID()
  const send = (revision:string)=>ask({action:'motion',id:'source',revision,job,auto:true,
    title:'摄影副本',mediaId:'MediaDesk-'+job+'.mp4'})
  const stale = ask({action:'get'}).data!.draftKey
  const body = screen.getByLabelText('正文')
  body.focus()
  fireEvent.change(body,{target:{value:'作者手改'}})
  expect(send(stale).ok).toBe(false)
  expect(send(ask({action:'get'}).data!.draftKey).data?.status).toBe('offered')
  expect(document.activeElement).toBe(body)
  expect(readJournal(localStorage).active).toBe('source')
  first.unmount()
  mount()
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('作者手改')
  fireEvent.click(screen.getByRole('button',{name:/查看剪映成片/}))
  const video = await screen.findByLabelText('摄影副本')
  const edit = screen.getByRole<HTMLButtonElement>('button',{name:'编辑抖音稿'})
  expect(edit.disabled).toBe(true)
  Object.defineProperties(video,{videoWidth:{value:720},videoHeight:{value:1280},duration:{value:17}})
  fireEvent.loadedData(video)
  expect(edit.disabled).toBe(false)
  expect(screen.queryByRole('button',{name:'截取'})).toBeNull()
  expect(readJournal(localStorage).entries.filter(note=>note.channel==='抖音')).toHaveLength(1)
  fireEvent.click(screen.getByRole('button',{name:'返回原稿'}))
  expect(screen.getByLabelText<HTMLTextAreaElement>('正文').value).toBe('作者手改')
})
