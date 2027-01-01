// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { File } from 'node:buffer'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { loadBook } from '../src/client/edition-book.ts'
import { Publish } from '../src/client/Publish.tsx'
import { examples, persist, readShelf, type Work } from '../src/client/studio-store.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

async function prepare(channel: '小红书' | '抖音' = '小红书', account?: string, failure?:'unknown'|'retry') {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 0, 600, 400))
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('File', File)
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL() { return 'blob:photo' }
    static override revokeObjectURL() {}
  })
  const files = [1,2,3,4].map(n => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(n) + '.png')
  const work: Work = { channel,id:'lake',revisions:[
    { title:'湖面',body:'构图',tags:'#摄影',media:files,version:1,reviewed:false },
  ] }
  if (account) work.edition = { source: 'parent', version: 1, account, name: '山野' }
  const shelf = persist(examples(), { works:[work],current:work.id,stamp:'' })
  let login = true
  const sent: object[] = []
  const bridge = vi.fn(async (r: { op:string }) => {
    if (r.op === 'accounts') return { kind:'accounts',current:'default',options:[{ id:'default',name:'主账号' }] }
    if (r.op === 'dock-login') return { kind:login?'waiting':'ready' }
    if (r.op === 'compose') {
      if(failure==='retry'){
        failure=undefined
        return { kind:'manual',notSubmitted:true,message:'未开始上传' }
      }
      if(failure==='unknown')throw Error('lost')
      sent.push(r)
      return login ? { kind:'manual',waitingForLogin:true,message:'等待登录' } : { kind:'handover',message:'已核对图片顺序' }
    }
    return { kind:'opened',message:'后台已打开' }
  })
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  vi.stubGlobal('mediaDeskMedia', vi.fn(async (r:{ file:string }) => ({
    ok:true,files:files.map(file=>({ file,size:16 })),bytes:new Uint8Array([files.indexOf(r.file)+1]).buffer,
  })))
  const view = render(<Publish work={work} stamp={shelf.stamp} exit={vi.fn()} materials={vi.fn()} />)
  if (account && account !== 'default') await view.findByText(/本稿绑定的账号/)
  else await waitFor(() => { expect((view.getByRole('button',{ name:'打开并填稿' }) as HTMLButtonElement).disabled).toBe(false) })
  return { view,bridge,files,sent,login:()=>{login=false}, click:(name:string)=>fireEvent.click(view.getByRole('button',{ name })) }
}

it.each(['小红书','抖音'] as const)('M19 %s dashboard offers explicit fill for this post, never uploads merely for logging in', async (channel) => {
  const t=await prepare(channel)
  t.click('进入后台')
  await t.view.findByText('后台已打开')
  t.login()
  expect(t.sent).toHaveLength(0)
  t.click('自动填入当前稿')
  await t.view.findByText('已核对图片顺序')
  expect(t.sent).toMatchObject([{ platform:channel === '小红书' ? 'red' : 'douyin',workId:'lake',files:t.files,title:'湖面',body:'构图\n\n#摄影' }])
})

it.each(['continue','douyin','leave','stale','hidden','still-login'])('M19 after a login interruption only the original explicit handoff can resume once (%s)',async (mode)=>{
  const t=await prepare(mode === 'douyin' ? '抖音' : '小红书')
  t.click('打开并填稿')
  await t.view.findByText('等待登录')
  if(mode==='leave') t.click('返回准备')
  if(mode==='stale') persist(readShelf(),readShelf())
  if(mode==='hidden') t.view.unmount()
  if(mode==='still-login'){
    t.bridge.mockImplementation(async ({ op }) => {
      if(op==='dock-login') return { kind:'ready' }
      if(op==='compose') t.sent.push({ op })
      return { kind:'manual',waitingForLogin:true,message:'等待登录' }
    })
    await t.view.findByText(/登录尚未完成/,{}, { timeout:2300 })
    await new Promise(r=>setTimeout(r,1100))
    expect(t.sent).toHaveLength(2)
    return
  }
  t.login()
  if(mode==='continue'||mode==='douyin'){
    await t.view.findByText('已核对图片顺序', {}, { timeout:2500 })
    expect(t.sent).toHaveLength(2)
    expect(t.sent[1]).toEqual(t.sent[0])
  }else{
    await new Promise(r=>setTimeout(r,1100))
    expect(t.sent).toHaveLength(1)
  }
})

it.each(['小红书','抖音'] as const)('M21 %s blocks an account mismatch before preparing any data', async (channel) => {
  const t = await prepare(channel, 'project')
  t.click('打开并填稿')
  expect(t.sent).toHaveLength(0)
  expect(loadBook().prepared).toHaveLength(0)
})

it.each(['小红书','抖音'] as const)('M21 %s records the exact ordered handover, never a published post', async (channel) => {
  const t = await prepare(channel, 'default')
  t.login()
  t.click('打开并填稿')
  await t.view.findByText('已核对图片顺序')
  t.click('返回准备')
  t.click('打开并填稿')
  await t.view.findByText('已核对图片顺序')
  await waitFor(() => { expect(t.sent).toHaveLength(2) })
  expect(loadBook().prepared).toHaveLength(1)
  expect(loadBook().prepared).toMatchObject([{ account:'default', work:'lake', version:1, files:t.files }])
  expect(loadBook().posts).toHaveLength(0)
})

it('M21 stale source invalidates a delayed handover without creating a receipt', async () => {
  const t = await prepare('小红书', 'default')
  t.bridge.mockImplementation(async ({ op }) => {
    if (op === 'compose') {
      const before = readShelf()
      persist(before, before)
      return { kind:'handover', message:'旧回执' }
    }
    return { kind:'opened', message:'模拟后台' }
  })
  t.click('打开并填稿')
  await waitFor(() => { expect(t.bridge.mock.calls.some(([req]) => req.op === 'compose')).toBe(true) })
  await t.view.findByRole('button', { name: '返回文案' })
  expect(loadBook().prepared).toHaveLength(0)
})

it.each(['小红书','抖音'] as const)('retries only the unsubmitted %s edition and retires the failure',async (channel)=>{
  const t=await prepare(channel,'default','retry')
  t.login()
  t.click('打开并填稿')
  await t.view.findByRole('button',{ name:'仅重试'+channel })
  expect(t.view.queryByRole('button',{ name:'仅重试'+(channel==='抖音'?'小红书':'抖音') })).toBeNull()
  expect(t.sent).toHaveLength(0)
  t.click('返回准备')
  t.click('仅重试'+channel)
  await t.view.findByText('已核对图片顺序')
  expect(t.sent).toHaveLength(1)
  expect(loadBook().prepared).toHaveLength(1)
  expect(loadBook().issues).toHaveLength(0)
})
it('never offers blind retry on ambiguous delivery',async()=>{
  const t=await prepare('小红书','default','unknown')
  t.login()
  t.click('打开并填稿')
  await t.view.findByText(/结果未知/)
  expect(t.view.queryByRole('button',{ name:/仅重试/ })).toBeNull()
  expect(loadBook().prepared).toHaveLength(0)
  const sent=()=>t.bridge.mock.calls.filter(([r])=>r.op==='compose')
  t.click('只核对小红书填稿页')
  await waitFor(()=>{expect(sent()).toHaveLength(2)})
  expect(sent()[1]?.[0]).toMatchObject({ readbackOnly:true,platform:'red' })
  const reset=await t.view.findByText('我已核对官网，未填入素材或文字')
  fireEvent.click(reset)
  await t.view.findByText('仅重试小红书')
  expect(sent()).toHaveLength(2)
})
