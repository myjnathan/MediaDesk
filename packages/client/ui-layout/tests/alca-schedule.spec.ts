/** M12-P. Read persisted plans with no DOM or platform bridge. */
import { expect, it } from 'vitest'
import { examples } from '../src/client/studio-store.ts'
import { agendaSnapshot, preparationDraft, type Pending } from '../src/client/creator-plans.ts'

const plan = { work: 'notes', title: '清晨', version: 2, done: false, id: 'p', at: 1850909100000 }
const edition = { title: '封面', body: '山', tags: '#晨', channel: '抖音', account: { id: 'default', name: '默认账号' },
  media: ['Sample-zh-2.jpg', 'Sample-zh-0.jpg'] }
const read = (entry: object) => agendaSnapshot(JSON.stringify({ memory: null, plans: [entry] })).state.plans[0]

it('keeps old task records readable and preserves the platform edition and page order', () => {
  expect(read(plan)).toEqual(plan)
  expect(read({ ...plan, edition })).toEqual({ ...plan, edition })
})
it.each([{ media: ['../personal.png'] }, { account: { name: '同名账号' } }, { channel: '新站' }])(
  'refuses unsafe edition data before local rendering %j', (invalid) => {
    expect(() => read({ ...plan, edition: { ...edition, ...invalid } })).toThrow()
  })

it('round-trips unfinished platform drafts and rejects invalid media rather than dropping other drafts', () => {
  const draft = { work: 'notes', version: 2, edition: { ...edition, title: '' }, date: '2099-01-02', time: '09:30', note: '' }
  const stamp = (row: object) => JSON.stringify({ memory: null, plans: [plan], pending: [row] })
  expect(agendaSnapshot(stamp(draft)).state).toEqual({ memory: null, plans: [plan], pending: [draft] })
  expect(() => agendaSnapshot(stamp({ ...draft, edition: { ...edition, media: ['../outside.png'] } }))).toThrow()
})

it('matches only the unassigned preparation slot, regardless of more recent account and plan entries', () => {
  const work = examples().works[0]!
  const row: Pending = { work: work.id, version: 1, date: '2099-01-02', time: '09:30', note: '',
    edition: { ...edition, channel: work.channel, checked: true, account: undefined } }
  const others: Pending[] = [
    { ...row, edition: { ...row.edition, account: edition.account } },
    { ...row, edition: { ...row.edition, channel: '抖音' } },
    { ...row, work: 'other' }, { ...row, version: 2 }, { ...row, planId: 'p' },
  ]
  expect(preparationDraft(others, work)).toBeUndefined()
  expect(preparationDraft([...others, row], work)).toBe(row)
})
