// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { planStudio } from '../src/client/studio-actions.ts'
import { readJournal, writeJournal } from '../src/client/draft-journal.ts'
import { readShelf } from '../src/client/studio-store.ts'

afterEach(() => { localStorage.clear() })

function plan(args: unknown) {
  return planStudio(args,{ shelf:readShelf(),journal:readJournal(localStorage),changed:() => {} })
}
function result(args: unknown) {
  const p = plan(args)
  const r = 'commit' in p ? p.commit() : p
  expect(r.ok,r.message).toBe(true)
  return r.data as { id: string; revision:string; title:string; body:string; removed:boolean }
}
for (const area of ['creation','materials','works','tasks']) {
  it(area + ' proposals are inert until a decision, stale revisions cannot erase a later edit', () => {
    const title='码头的一天', body='留出 17 米距离。'
    const create={ area,action:'create',title,body }
    expect(plan(create)).toHaveProperty('commit')
    expect(localStorage.length).toBe(0)
    const { id,revision }=result(create)
    const original=result({ area,action:'get',id })
    expect(original).toMatchObject({ title,body,revision })
    const old={ area,id,revision,action:'delete' }
    const pending=plan(old)
    expect(pending).toHaveProperty('commit')
    const next=result({ area,id,revision,action:'update',body:'留出 19 米距离。' })
    expect(next.revision).not.toBe(revision)
    expect(plan(old)).toMatchObject({ ok:false })
    if ('commit' in pending) {
      let changed=false
      try { changed=pending.commit().ok } catch { /* conflict */ }
      expect(changed).toBe(false)
    }
    const removed=result({ ...old,revision:next.revision })
    expect(removed.removed).toBe(true)
    const restored=result({ area,id,revision:removed.revision,action:'restore' })
    expect(restored.removed).toBe(false)
    expect(result({ area,id,action:'get' }).body).toBe('留出 19 米距离。')
  })
}
it('rejects paths, destinations, identity injection and field smuggling', () => {
  const base={ area:'works',action:'create',body:'text',title:'name' }
  for (const extra of [{ path:'../test' },{ id:'sample-0' },{ channel:'other' },{ workId:'x' },{ sessionId:'x' },{ action:'publish' },{ done:true },{ body:5 }]) {
    expect(plan({ ...base,...extra })).toMatchObject({ ok:false })
  }
  expect(localStorage.length).toBe(0)
})
it('only author edits can move a work with unsaved changes, and delete cannot race a draft', () => {
  const { id,revision }=result({ area:'works',action:'get',id:'sample-0' })
  const remove={ area:'works',id,revision,action:'delete' }
  const pending=plan(remove)
  const note={ id,base:id,kind:'current' as const,channel:'小红书' as const,version:1,body:'新的内容',title:'新标题',tags:'' }
  writeJournal(localStorage,readJournal(localStorage),[note],id,{ [id]:2 })
  expect(plan(remove)).toMatchObject({ ok:false,code:'busy' })
  if (!('commit' in pending)) throw Error('expected proposal')
  expect(pending.commit()).toMatchObject({ ok:false,code:'conflict' })
  expect(readJournal(localStorage).entries[0]).toEqual(note)
  expect(readShelf().current).toBe(id)
})


it('reports visible sample pages in order without treating them as publishable attachments', () => {
  const query = plan({ area:'works', action:'get', id:'sample-0' })
  expect(query).toMatchObject({ ok:true, data:{
    mediaCount:5, media:[0,1,2,3,4].map(i=>'Sample-zh-'+i+'.jpg'), source:'sample', attachmentCount:0,
  } })
  expect(plan({ area:'works',action:'list' })).toMatchObject({ data:[
    { mediaCount:5 }, { mediaCount:4 }, { mediaCount:5 },
  ] })
})
