// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import { planStudio } from '../src/client/studio-actions.ts'
import { readShelf, type Copy } from '../src/client/studio-store.ts'
import { readJournal, writeJournal } from '../src/client/draft-journal.ts'
import { StudioRequests } from '../src/client/StudioRequests.tsx'

type Request = { turn?:number;requestId:string;sessionId:string;expiresAt:number;args:unknown }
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
afterEach(()=>{cleanup();localStorage.clear(); vi.unstubAllGlobals();vi.useRealTimers();vi.restoreAllMocks()})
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

function writing(area:'works'|'creation'='creation') {
  let receive!: (r:Request) => void
  let cancel!: (id:string) => void
  const reply = vi.fn()
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(handler:typeof receive)=>{ receive=handler; return ()=>{} },
    onCancel:(handler:typeof cancel)=>{ cancel=handler; return ()=>{} }, reply,
  })
  const shelf = readShelf()
  const id = shelf.current
  const original = shelf.works.find(row => row.id === id)!.revisions[0]!
  const active = () => readJournal(localStorage).entries[0] ?? original
  const prepare = (args:unknown) => {
    if (args && typeof args==='object' && 'area' in args && args.area==='media' && 'action' in args && args.action==='get') {
      return { ok:true,message:'素材',data:{ id,revision:'media',title:active().title } }
    }
    return planStudio(args,{ shelf:readShelf(),journal:readJournal(localStorage),changed:vi.fn() })
  }
  const write = (patch:Partial<Copy>) => {
    const { title, body, tags } = { ...active(), ...patch }
    const note = { id,base:id,version:original.version,kind:'current' as const,channel:'小红书' as const,title,body,tags }
    writeJournal(localStorage,readJournal(localStorage),[note],id,{ [id]:2 })
  }
  if (area==='creation') write({ title:'初稿',body:'海边',tags:'#夏天' })
  const ids = ['one','two'] as SessionId[]
  const apply = vi.fn((patch:Partial<Copy>) => { write(patch); app.rerender(view()); return true })
  const view = (session='one') => {
    const useSessions:AppFrameProps['useSessions'] = select => select({
      ids,phase:'ready',projectionsBySession:{},
      byId:Object.fromEntries(ids.map(id=>[id,{ id,displayTitle:id,running:true,
        retainedBy:{ mainView:Number(session===id) },blank:false,updatedAt:1 }])),
    })
    return <StudioRequests layout={{ useSessions }} prepare={prepare} blocked={false}
      textEditor={{ id,scope:'current',text:active(),apply }}/>
  }
  const app = render(view())
  let turn:number | undefined
  const send = (args:unknown,sessionId='one',ttl=1500) => {
    reply.mockClear()
    act(()=>{ receive({ args,sessionId,...(turn !== undefined && { turn }),requestId:'edit',expiresAt:Date.now()+ttl }) })
    return reply.mock.calls[0]?.[1]
  }
  const read = (action='get') => {
    const result = send({ area,action,...(action==='get' && { id }) })
    const row = action==='get' ? result.data : result.data.find((r:{ id:string })=>r.id===id)
    return { area,id,revision:row.revision,action:'update' }
  }
  return { read,send,active,apply,shelf,turn:(next:number | undefined) => { turn=next },cancel:()=>act(()=>{cancel('edit')}),
    manual:(patch:Partial<Copy>) => { write(patch); app.rerender(view()) },
    swap:(session:string) => { app.rerender(view(session)) } }
}
const undoLabel = '撤销小雀的文字修改'
const clickText = (name:string) => fireEvent.click(screen.getByRole('button',{ name }))

for (const area of ['works','creation'] as const) {
  it('merges a title after a manual paragraph and undoes just that title from '+area,()=>{
    const a = writing(area)
    const { title, body } = a.active()
    const token = a.read(area==='works'?'list':'get')
    a.manual({ body:'手写正文' })
    const args = { ...token,title:'后来的标题',body }
    expect(a.send(args)).toMatchObject({ ok:true })
    expect(a.apply).toHaveBeenCalledExactlyOnceWith({ title:'后来的标题' })
    expect(screen.queryByLabelText('确认工作室操作')).toBeNull()
    expect(a.send(args)).toMatchObject({ ok:false })
    a.manual({ tags:'#新话题' })
    clickText(undoLabel)
    expect(a.active()).toMatchObject({ title,body:'手写正文',tags:'#新话题' })
    expect(readShelf()).toEqual(a.shelf)
    expect(readJournal(localStorage).positions).toEqual({ 'sample-0':2 })
  })
}
it('keeps conflicts inline with the latest text and applies only the author’s choice',()=>{
  const a = writing()
  const token = a.read()
  a.manual({ title:'作者' })
  a.send({ ...token,title:'建议',tags:'#日落' })
  expect(a.active()).toMatchObject({ title:'作者',tags:'#日落' })
  expect(screen.queryByLabelText('确认工作室操作')).toBeNull()
  a.manual({ title:'新标题',body:'我在写' })
  const compare = screen.getByRole('region',{ name:'文字修改对比' })
  expect(compare.textContent).toContain('新标题')
  expect(compare.textContent).toContain('建议')
  clickText('采用小雀的建议')
  expect(a.active()).toMatchObject({ title:'建议',body:'我在写' })
  clickText(undoLabel)
  expect(a.active()).toMatchObject({ title:'新标题',body:'我在写' })
})
for (const end of ['keep','switch','expire','cancel']) {
  it('retires a conflicting proposal after '+end,()=>{
    const a = writing()
    const token = a.read()
    a.manual({ title:'作者' })
    a.send({ ...token,title:'建议' })
    const stale = screen.getByRole('button',{ name:'采用小雀的建议' })
    if (end==='keep') clickText('保留我的修改')
    if (end==='switch') { a.swap('two'); a.swap('one') }
    if (end==='expire') act(()=>{ vi.advanceTimersByTime(1600) })
    if (end==='cancel') a.cancel()
    expect(stale.isConnected).toBe(false)
    fireEvent.click(stale)
    expect(a.apply).not.toHaveBeenCalled()
    expect(a.active().title).toBe('作者')
  })
}
it('rejects background, expired, forged, returned and failed writes without offering whole-work approval',()=>{
  const a = writing()
  const args = { ...a.read(),title:'改标题' }
  expect(a.send(args,'two')).toMatchObject({ ok:false })
  expect(a.send(args,'one',-1)).toMatchObject({ ok:false })
  expect(a.send({ ...args,revision:'forged' })).toMatchObject({ ok:false })
  a.swap('two'); a.swap('one')
  expect(a.send(args)).toMatchObject({ ok:false })
  expect(a.apply).not.toHaveBeenCalled()
  a.apply.mockReturnValueOnce(false)
  expect(a.send({ ...a.read(),title:'无法保存' })).toMatchObject({ ok:false })
  expect(a.active().title).toBe('初稿')
  expect(screen.queryByLabelText('确认工作室操作')).toBeNull()
  expect(screen.queryByRole('button',{ name:undoLabel })).toBeNull()
})
it('requires the usual separate decision to delete an entire draft after a read',()=>{
  const a = writing()
  a.send({ ...a.read(),action:'delete' })
  expect(screen.getByRole('region',{ name:'确认工作室操作' })).toBeTruthy()
  expect(a.apply).not.toHaveBeenCalled()
  clickText('取消')
  expect(a.active().title).toBe('初稿')
})

it('retires a manually replaced field even if the author later restores the same words',()=>{
  const a = writing()
  expect(a.send({ ...a.read(), title:'小雀标题',tags:'#海风' })).toMatchObject({ ok:true })
  a.manual({ title:'手写' })
  a.manual({ title:'小雀标题' })
  clickText(undoLabel)
  expect(a.active()).toMatchObject({ title:'小雀标题',tags:'#夏天' })
})

it('keeps echoed or empty text from overwriting the active work and saves no spurious undo step',()=>{
  const a = writing()
  const args = a.read()
  a.manual({ title:'我改过了' })
  a.send({ ...args,title:'初稿',body:'海边' })
  expect(a.send({ ...a.read(),title:'',body:'' })).toMatchObject({ ok:false })
  expect(a.apply).not.toHaveBeenCalled()
  expect(a.active()).toMatchObject({ title:'我改过了',body:'海边' })
  expect(screen.queryByRole('button',{ name:undoLabel })).toBeNull()
})

for (const area of ['works','creation'] as const) {
  for (const source of ['list','get','media']) {
    it('preserves author edits between a same-turn '+source+' and '+area+'.get',()=>{
      const a = writing(area)
      a.turn(0)
      if (source==='media') expect(a.send({ area:'media',action:'get' }).ok).toBe(true)
      else a.read(source)
      a.manual({ title:'手写标题' })
      const args = a.read()
      a.manual({ body:'继续写正文' })
      expect(a.send({ ...args,title:'替换建议',tags:'#旅行' })).toMatchObject({
        ok:false,code:'conflict',data:{ fields:['tags'],conflicts:['title'] },
      })
      expect(a.active()).toMatchObject({ title:'手写标题',body:'继续写正文',tags:'#旅行' })
      a.manual({ title:'手写新标题' })
      clickText('采用小雀的建议')
      expect(a.active().title).toBe('替换建议')
      clickText(undoLabel)
      expect(a.active()).toMatchObject({ title:'手写新标题',body:'继续写正文',tags:'#旅行' })
      expect(a.send({ ...args,title:'重放' }).ok).toBe(false)
    })
  }
}

it('uses the first editor copy across areas even when works returns a saved revision',()=>{
  const a = writing()
  a.turn(3)
  const work = a.send({ area:'works',action:'get',id:a.shelf.current })
  expect(work.ok).toBe(true)
  a.manual({ title:'我的修改' })
  expect(a.send({ ...a.read(),title:'同回合替换' }).ok).toBe(false)
  expect(a.active().title).toBe('我的修改')
  clickText('保留我的修改')
  expect(a.send({ ...a.read(),title:'再试一次' }).ok).toBe(false)
  act(()=>{ vi.advanceTimersByTime(1600) })
  expect(screen.queryByRole('region',{ name:'文字修改对比' })).toBeNull()
  expect(a.active().title).toBe('我的修改')
})

it('rejects borrowed credentials and late reads while a new turn gets its own starting copy',()=>{
  const a = writing()
  const legacy = a.read()
  a.turn(3)
  expect(a.send({ ...legacy,title:'冒用' }).ok).toBe(false)
  const first = a.read()
  a.turn(undefined)
  expect(a.send({ ...first,title:'跳过回合' }).ok).toBe(false)
  a.turn(4)
  expect(a.send({ ...first,title:'冒用' }).ok).toBe(false)
  a.manual({ title:'新指令之前的手写' })
  const fresh = a.read()
  a.turn(3)
  expect(a.send({ area:'creation',action:'list' }).ok).toBe(false)
  expect(a.send({ ...first,title:'迟到' }).ok).toBe(false)
  a.turn(4)
  expect(a.send({ ...fresh,title:'新指令' }).ok).toBe(true)
  clickText(undoLabel)
  expect(a.active().title).toBe('新指令之前的手写')
})

it('ignores empty-session media probes, rejected reads and unrelated works',()=>{
  const a = writing()
  a.turn(8)
  expect(a.send({ area:'media',action:'get' },'').ok).toBe(true)
  expect(a.send({ area:'creation',action:'get',id:'absent' }).ok).toBe(false)
  const other = a.shelf.works.find(row => row.id !== a.shelf.current)
  expect(a.send({ area:'works',action:'get',id:other?.id }).ok).toBe(true)
  a.manual({ title:'正文写作前' })
  expect(a.send({ ...a.read(),title:'授权替换' }).ok).toBe(true)
  expect(a.active().title).toBe('授权替换')
})
