// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EditionReview } from '../src/client/EditionReview.tsx'
import { EditionDesk } from '../src/client/EditionDesk.tsx'
import { advise, compose } from '../src/client/creator-intent.ts'
import { attachPost,emptyBook,ingest,recordPreparation,saveBook,review,revoke } from '../src/client/edition-book.ts'
import type { Work } from '../src/client/studio-store.ts'
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
const rev={ version:1,title:'三张图',body:'构图',tags:'',reviewed:false,media:['a.png','b.png'] }
const work:Work={ id:'a',channel:'小红书',edition:{ source:'s',version:1,account:'mine',name:'湖' },revisions:[rev] }
const row={ work:'a',account:'mine',platform:'red',version:1,post:'boat' }
const sample={ source:'授权问卷',date:'2026-12-30',records:[{ ...row,attempts:4,successes:1,goal:'discussion' }] }
it('delivers a single format even for a comparison request',()=>{
  const words='不要图文，给我一条竖屏视频'
  expect(advise(words).format).toBe('视频')
  expect(compose({ words,evidence:'',dissent:'' },[],'抖音')).toContain('只做一份')
})
it('identifies superseded receipts and scopes them to account and file order',async()=>{
  const book=recordPreparation(emptyBook(),work,{ ...row,kind:'handover',files:rev.media,digest:'f'.repeat(64),request:'req' })
  saveBook(emptyBook(),book)
  const newer={ ...work,revisions:[{ ...rev,version:2 },rev] }
  const parent:Work={ id:'s',channel:'小红书',revisions:[rev] }
  const shelf={ stamp:'stamp',current:'s',works:[parent,newer] }
  vi.stubGlobal('mediaDeskPlatforms',async()=>({ kind:'accounts',current:'mine',options:[{ id:'mine',name:'湖' }] }))
  render(<EditionDesk shelf={shelf} work={parent} editing={false} disabled={false} create={vi.fn()} update={vi.fn()} open={vi.fn()}/>)
  fireEvent.click(screen.getByText('分账号交付'))
  expect(await screen.findByText(/需重新准备/)).toBeTruthy()
  cleanup()
  render(<EditionReview work={{ ...work,revisions:[{ ...rev,media:['b.png','a.png'] }] }} update={vi.fn()}/>)
  expect(screen.queryByText(/官网准备记录 ·/)).toBeNull()
})
it('tracks the exact metric, rejects relabeling and invalidates withdrawn evidence',()=>{
  const initial=attachPost(emptyBook(),work,1,'boat')
  const after=ingest(initial,sample,true)
  expect(ingest(after,sample,true)).toBe(after)
  for(const goal of ['learn','spend','reference'])expect(()=>ingest(after,{ ...sample,records:[{ ...sample.records[0],goal }] },true)).toThrow()
  expect(review(revoke(after,after.batches[0]!.id),work,1)).toBeUndefined()
  saveBook(emptyBook(),after)
  render(<EditionReview work={work} update={vi.fn()}/>)
  expect(screen.getByText(/讨论回应率 25%/)).toBeTruthy()
  expect(screen.getByText(/下一稿只试/)).toBeTruthy()
  fireEvent.click(screen.getByText('撤回这批反馈'))
  expect(screen.queryByText(/下一稿只试/)).toBeNull()
})
it('flags page counts and duplicate references, offers navigation and clears on correction',()=>{
  const pick=vi.fn()
  const panel=(title:string,media:string[])=><CreatorIntent work={work} text={{ title,body:'',tags:'' }} disabled={false} media={media}
    layout={{ renderSlot:()=>null } as AppFrameProps} locate={pick}/>
  const ui=render(panel('共3张图',['a.png','a.png']))
  expect(screen.getByText(/实际有 2 张/)).toBeTruthy()
  fireEvent.click(screen.getByText(/第 2 张与第 1 张重复/))
  expect(pick).toHaveBeenCalledWith(1)
  ui.rerender(panel('共2张图',['a.png','b.png']))
  expect(screen.queryByText(/重复|实际有/)).toBeNull()
})
import { CreatorIntent } from '../src/client/CreatorIntent.tsx'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
it('locates an exact account edition on the other platform but ignores an unrelated namesake or a missing source',async()=>{
  const parent:Work={ id:'s',channel:'小红书',revisions:[rev] }
  const mirror:Work={ id:'d',channel:'抖音',origin:{ family:'s',work:'s',version:1 },revisions:[rev] }
  const other:Work={ id:'d1',channel:'抖音',edition:{ source:'d',version:1,account:'other',name:'镜头' },revisions:[rev] }
  const unrelated:Work={ ...other,id:'d2',edition:{ source:'lost',version:1,account:'wrong',name:'镜头' } }
  const open=vi.fn()
  const panel=(works:Work[])=><EditionDesk shelf={{ works,current:'s',stamp:'ok' }} work={parent} editing={false}
    disabled={false} create={vi.fn()} update={vi.fn()} open={open}/>
  const ui=render(panel([parent,mirror,other,unrelated]))
  fireEvent.click(screen.getByText('分账号交付'))
  fireEvent.click(await screen.findByRole('button',{ name:/抖音 · 镜头 · other/ }))
  expect(open).toHaveBeenCalledWith(other)
  expect(screen.queryByText(/wrong/)).toBeNull()
  ui.rerender(panel([parent,other]))
  expect(screen.queryByText(/镜头/)).toBeNull()
})
it('keeps zero views and zero attempts distinct, including after restoring data',()=>{
  const start=attachPost(emptyBook(),work,1,'boat')
  for(const [attempts,views] of [[0,5000],[6,0]] as const){
    const after=ingest(start,{ ...sample,records:[{ ...row,goal:'reference',attempts,views,successes:0 }] },true)
    saveBook(emptyBook(),after)
    const ui=render(<EditionReview work={work} update={vi.fn()}/>)
    expect(Boolean(screen.queryByText(/下一稿只试/))).toBe(attempts>0)
    expect(screen.getByLabelText('反馈目标')).toHaveProperty('value','reference')
    ui.unmount()
    localStorage.clear()
  }
})
it('offers a real media check and reports undecodable material',async()=>{
  render(<CreatorIntent work={work} text={rev} disabled={false} media={['x.mp4']} layout={{ renderSlot:()=>null } as AppFrameProps}/>)
  fireEvent.click(screen.getByText('检查实际画面'))
  expect(await screen.findByText(/无法核验/)).toBeTruthy()
})
it('starts a bounded commission before import and can apply a real local draft',async()=>{
  const initial=attachPost(emptyBook(),work,1,'boat')
  saveBook(emptyBook(),initial)
  const apply=vi.fn<(w:Work)=>void>()
  render(<EditionReview work={work} update={apply}/>)
  fireEvent.change(screen.getByLabelText('反馈目标'),{ target:{ value:'discussion' } })
  fireEvent.click(screen.getByText('开启持续委托'))
  fireEvent.click(screen.getByRole('checkbox',{ name:/我有权/ }))
  fireEvent.change(screen.getByLabelText('选择反馈 JSON'),{ target:{ files:[new File([JSON.stringify(sample)],'lake.json')] } })
  fireEvent.click(await screen.findByText('采用委托候选'))
  expect(apply.mock.calls[0]?.[0].revisions[0]?.body).toMatch(/构图[\s\S]+？/)
  fireEvent.click(screen.getByText('撤回这批反馈'))
  expect(screen.queryByText('采用委托候选')).toBeNull()
})

import { commission,commissionedCopy,commissionStatus,control,deliveryAttempt,deliveryIssue,loadBook } from '../src/client/edition-book.ts'
import { inspectFrames } from '../src/client/media-audit.ts'
it('distinguishes movement, clipped video and incomplete sampling',()=>{
  const frame=(value:number)=>new Uint8ClampedArray(48*48*4).map((_,i)=>i%4===3?255:(i%32<16?value:255-value))
  const still=frame(15)
  expect(inspectFrames([still],0)).toEqual([])
  expect(inspectFrames([still,still,still,still,still],4).join()).toContain('变化很小')
  expect(inspectFrames([still,frame(180),still,frame(170),still],4)).toEqual([])
  expect(inspectFrames([still.fill(255)],0).join()).toContain('过亮')
  expect(inspectFrames([still.fill(0)],0).join()).toContain('透明')
  expect(()=>inspectFrames([still],1)).toThrow()
})
it('keeps one successful destination intact when another is retried and ignores stale tickets',()=>{
  const prior=recordPreparation(emptyBook(),work,{ ...row,kind:'handover',files:rev.media,digest:'a'.repeat(64),request:'red' })
  saveBook(emptyBook(),prior)
  const other:Work={ ...work,id:'b',channel:'抖音' }
  const digest='b'.repeat(64)
  deliveryAttempt(other,digest,'first',undefined,'unknown')
  deliveryAttempt(other,digest,'first','first','retry')
  expect(deliveryIssue(loadBook(),work)).toBeUndefined()
  expect(deliveryIssue(loadBook(),{ ...other,revisions:[{ ...rev,version:2 }] })).toBeUndefined()
  expect(()=>{ deliveryAttempt(other,'a'.repeat(64),'wrong','first','unknown') }).toThrow()
  deliveryAttempt(other,digest,'second','first','unknown')
  const ticket={ ...row,platform:'douyin',work:'b',kind:'handover',files:rev.media,digest }
  expect(()=>recordPreparation(loadBook(),other,{ ...ticket,request:'first' })).toThrow()
  const after=recordPreparation(loadBook(),other,{ ...ticket,request:'second' })
  expect(after.prepared.slice(1)).toEqual(prior.prepared)
  expect(after.issues).toEqual([])
  expect(after.posts).toEqual([])
})
it('spends only on new observations of the chosen account, goal and work, with no replay after withdrawal',()=>{
  const source={ ...work,revisions:[6,5,4,3,2,1].map(version=>({ ...rev,version })) }
  let book=emptyBook()
  for(const { version } of source.revisions)book=attachPost(book,source,version,'p'+String(version))
  const input=(version:number)=>({ ...sample,records:[{ ...sample.records[0],version,post:'p'+String(version) }] })
  book=control(book,source,'start','discussion')
  expect(()=>ingest(book,input(1),false)).toThrow()
  book=ingest(control(book,source,'pause','discussion'),input(1),true)
  book=control(book,source,'resume','discussion')
  expect(ingest(book,input(1),true)).toBe(book)
  expect(commissionedCopy(book,source,1)).toBeUndefined()
  book=ingest(book,input(2),true)
  expect(commissionedCopy(book,source,2)).toContain('三张图')
  book=revoke(book,review(book,source,2)?.batch.id??'')
  book=ingest(book,input(2),true)
  expect(commissionedCopy(book,source,2)).toBeUndefined()
  for(const v of [3,4,5,6])book=ingest(book,input(v),true)
  const m=commission(book,source)
  if(!m)throw Error()
  expect(m.runs.map(run=>run.version)).toEqual([2,3,4])
  expect(m.runs[0]?.copy).toBeUndefined()
  expect(commissionStatus(m)).toBe('full')
  expect(commissionStatus(m,m.start+604800000)).toBe('expired')
  saveBook(emptyBook(),book)
  expect(commissionedCopy(loadBook(),source,4)).toContain('三张图')
  expect(commission(loadBook(),{ ...source,channel:'抖音' })).toBeUndefined()
  const stopped=control(book,source,'stop','discussion')
  expect(control(stopped,source,'resume','discussion')).toBe(stopped)
})
