import { afterEach, expect, it, vi } from 'vitest'
import { planStudio } from '../src/client/studio-actions.ts'
import { emptyJournal } from '../src/client/draft-journal.ts'
import { examples } from '../src/client/studio-store.ts'

afterEach(() => { vi.unstubAllGlobals() })

it('offers local recovery only on fresh work cards and checks the original draft token before export', () => {
  let token: string | null = null
  vi.stubGlobal('localStorage', { getItem: (key:string) => key.includes('drafts') ? token : null })
  const state = { shelf:examples(), journal:emptyJournal(), changed:vi.fn() }
  const input = { action:'create', area:'works', title:'标题', body:'正文', cards:['正面\n第一页'] }
  for (const args of [{ ...input, area:'creation' }, { action:'create', area:'works', title:'文字', body:'正文' },
    { action:'create', area:'works', title:'图片', body:'正文', images:['picture.png'] }]) {
    expect(planStudio(args, state)).not.toHaveProperty('canSaveCards')
  }
  const plan = planStudio(input, state)
  expect(plan).toHaveProperty('canSaveCards')
  if (!('commit' in plan)) return
  expect(plan.canSaveCards?.()).toBe(true)
  token = JSON.stringify({ entries:[],active:null,positions:{},revision:'changed' })
  expect(plan.canSaveCards?.()).toBe(false)
  expect(state.changed).not.toHaveBeenCalled()
})

it('allows independent reads while a work is pending and refuses stale writes', () => {
  let token: string | null = null
  vi.stubGlobal('localStorage', { getItem: (key:string) => key.includes('drafts') ? token : null })
  const state = { shelf:examples(), journal:emptyJournal(), changed:vi.fn() }
  const work = planStudio({ action:'create', area:'works', title:'新稿',body:'核对' }, state)
  if (!('commit' in work)) throw Error('missing approval')
  expect(planStudio({ area:'works', action:'list' },state)).toMatchObject({ ok:true })
  token = JSON.stringify({ entries:[],active:null,positions:{},revision:'changed' })
  expect(work.commit()).toMatchObject({ ok:false })
  expect(state.changed).not.toHaveBeenCalled()
})
