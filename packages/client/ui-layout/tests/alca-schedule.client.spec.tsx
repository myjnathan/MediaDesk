// @vitest-environment jsdom
/** M12-P. Exercise local scheduling and recovery without visiting a website. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Agenda } from '../src/client/CreatorAgenda.tsx'
import { agendaSnapshot } from '../src/client/creator-plans.ts'
import { DraftShelf, WorkLibrary } from '../src/client/WorkLibrary.tsx'
import { Publish } from '../src/client/Publish.tsx'
import { RemovedTasks } from '../src/client/ProjectNotes.tsx'
import { examples, persist, readShelf, reviseWork, selectWork, type Work } from '../src/client/studio-store.ts'

afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals() })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
const original = reviseWork(examples().works[0]!, { title: '山谷', body: '晨雾', tags: '#春', media: ['Sample-zh-2.jpg', 'Sample-zh-0.jpg'] })

it('keeps an independent account, copy and ordered pages after history rotates and the author reschedules', async () => {
  const bridge = vi.fn(async (_request: { op: string }) => ({ kind: 'accounts', current: 'default',
    options: [{ id: 'default', name: '默认账号' }, { id: 'project', name: '工作账号' }] }))
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const choose = vi.fn()
  const view = render(<Agenda work={original} works={[original]} choose={choose} />)
  click('安排当前稿')
  await screen.findByRole('option', { name: '工作账号' })
  type('目标账号', 'project')
  type('平台正文', '傍晚')
  type('计划备注', '周末发')
  expect(screen.getByText(/账号不一致/)).toBeTruthy()
  click('存到日历')
  const first = agendaSnapshot().state.plans[0]!
  expect(first).toMatchObject({ work: original.id, version: 2, body: '周末发',
    edition: { media: ['Sample-zh-2.jpg', 'Sample-zh-0.jpg'], account: { id: 'project' }, body: '傍晚' } })
  view.unmount()
  let changed = original
  for (let i = 0; i < 16; i++) changed = reviseWork(changed, { title: '后来' + String(i), body: '新文案', tags: '', media: [] })
  render(<Agenda work={changed} works={[changed]} choose={choose} />)
  click('查看计划 山谷')
  expect(screen.getByText('傍晚')).toBeTruthy()
  expect(screen.queryByText('新文案')).toBeNull()
  expect(screen.getByText(/工作账号/)).toBeTruthy()
  expect(screen.getAllByRole('img', { name: /第 .* 张/ }).map(image => image.getAttribute('alt'))).toEqual(['第 1 张', '第 2 张'])
  click('推迟一天')
  const later = agendaSnapshot().state.plans[0]!
  expect(later.at).toBeGreaterThan(first.at)
  expect(later).toEqual({ ...first, at: later.at })
  click('查看新版')
  expect(choose).toHaveBeenCalledWith(changed)
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('refuses a repeated or past arrangement and keeps the existing plan unchanged', () => {
  render(<Agenda work={original} works={[original]} choose={vi.fn()} />)
  click('安排当前稿')
  type('计划日期', '2010-01-01')
  click('存到日历')
  expect(screen.getByText(/未来/)).toBeTruthy()
  type('计划日期', '2099-01-01')
  click('存到日历')
  const saved = agendaSnapshot().state.plans
  click('安排当前稿')
  type('计划日期', '2099-01-01')
  click('存到日历')
  expect(screen.getByText(/已有这条计划/)).toBeTruthy()
  expect(agendaSnapshot().state.plans).toEqual(saved)
})

it('keeps archived versions separate from works in progress', () => {
  render(<WorkLibrary works={[original]} current={original.id} choose={vi.fn()} create={vi.fn()} />)
  expect(screen.getByRole('heading', { name: /作品库/ })).toBeTruthy()
  click('归档')
  expect(screen.queryByText('山谷')).toBeNull()
  click('查看归档')
  expect(screen.getByText('山谷')).toBeTruthy()
  click('恢复作品')
  click('查看全部作品')
  expect(screen.getByText('山谷')).toBeTruthy()
})

it('resumes the selected journal entry and blocks scheduling a hidden base while a draft is active', () => {
  const draft = { id: 'unfinished', channel: original.channel, title: '临时笔记', tags: '', body: '下次继续',
    kind: 'fresh' as const, version: 2, base: original.id }
  const reopen = vi.fn()
  const view = render(<DraftShelf entries={[draft]} blocked={false} reopen={reopen} />)
  fireEvent.click(screen.getByText('继续编辑'))
  expect(reopen).toHaveBeenCalledWith(draft)
  view.unmount()
  render(<Agenda work={original} works={[original]} choose={vi.fn()} hasDraft />)
  expect(screen.getByRole('button', { name: '安排当前稿' }).hasAttribute('disabled')).toBe(true)
  expect(screen.getByText(/请先保存/)).toBeTruthy()
})

it('keeps notes and manual review through date filters, removal and task restoration', () => {
  const { unmount } = render(<Agenda work={original} works={[original]} choose={vi.fn()} />)
  type('运营笔记', '三月')
  click('安排当前稿')
  type('计划日期', '2099-01-01')
  click('存到日历')
  const scheduled = agendaSnapshot().state.plans[0]!
  click('上周')
  expect(screen.queryByText('山谷')).toBeNull()
  click('查看全部')
  click('查看计划 山谷')
  type('复盘记录', '复盘现场')
  click('移除')
  click('确认移除')
  expect(agendaSnapshot().state.plans).toEqual([])
  unmount()
  render(<RemovedTasks />)
  click('已移除的任务 · 1')
  click('恢复任务')
  expect(agendaSnapshot().state.plans).toEqual([{ ...scheduled, recap: '复盘现场' }])
  expect(agendaSnapshot().state.notebook).toBe('三月')
})

it('shows the exact saved text of legacy tasks, never the latest as a fallback', () => {
  const newer = reviseWork(original, { title: '新标题', body: '新文案', tags: '' })
  agendaSnapshot().save({ plans: [{ id: 'old', work: original.id, version: 2, title: '回忆', at: Date.now(), done: false }] })
  const view = render(<Agenda work={newer} works={[newer]} choose={vi.fn()} />)
  click('查看计划 回忆')
  expect(screen.getByText('晨雾')).toBeTruthy()
  expect(screen.queryByText('新文案')).toBeNull()
  view.rerender(<Agenda work={newer} works={[]} choose={vi.fn()} />)
  expect(screen.getByText(/找不到当时的版本/)).toBeTruthy()
  expect(screen.queryByText('新文案')).toBeNull()
})

// Use the same persisted selection and revision as Studio, including across remounts.
function saveCurrent(work: Work) {
  const shelf = readShelf()
  return persist(shelf, selectWork(shelf, work)).stamp
}

it('lets publishing preparation save only a local platform edition and returns to the author', () => {
  const bridge = vi.fn()
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  const work = examples().works[1]!
  const exit = vi.fn()
  render(<Publish work={work} stamp={saveCurrent(work)} materials={vi.fn()} exit={exit} />)
  click('用这版安排')
  type('平台正文', '另一份独立文案')
  type('发布平台', 'YouTube')
  expect(screen.queryByDisplayValue('另一份独立文案')).toBeNull()
  type('发布平台', work.channel)
  expect(screen.getByDisplayValue('另一份独立文案')).toBeTruthy()
  click('存到日历')
  expect(bridge).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: '打开并填稿' })).toBeNull()
  expect(screen.getByText(/已存到运营日历/)).toBeTruthy()
  click('返回文案')
  expect(exit).toHaveBeenCalledOnce()
})

it('rechecks the selected local identity and missing media before a read-only preview', async () => {
  let active = 'project'
  const bridge = vi.fn(async (request: { op: string }) => {
    if (request.op !== 'accounts') throw Error('Unexpected website operation')
    return { kind: 'accounts', current: active, options: [{ id: 'default', name: '摄影' }, { id: 'project', name: '旅行' }] }
  })
  const file = 'MediaDesk-11111111-1111-4111-8111-111111111111.png'
  let found = false
  const media = vi.fn(async ({ op }: { op: string }) => ({
    ok: op === 'list', files: found ? [{ file, size: 5000000 }] : [],
  }))
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  vi.stubGlobal('mediaDeskMedia', media)
  const work = reviseWork(original, { ...original.revisions[0]!, media: [file] })
  render(<Agenda work={work} works={[work]} choose={vi.fn()} />)
  click('安排当前稿')
  await screen.findByRole('option', { name: '摄影' })
  type('目标账号', 'project')
  await screen.findByText(/未找到 1 份副本/)
  click('看平台效果')
  await screen.findByRole('alert')
  expect(screen.queryByRole('heading', { name: '平台效果' })).toBeNull()
  active = 'default'
  found = true
  click('看平台效果')
  await screen.findByText(/目标账号与本机当前账号不符/)
  active = 'project'
  click('看平台效果')
  await screen.findByRole('heading', { name: '平台效果' })
  expect(screen.getByText('晨雾')).toBeTruthy()
  expect(agendaSnapshot().state.plans).toHaveLength(0)
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
  click('返回安排')
  expect(await screen.findByDisplayValue('旅行')).toBeTruthy()
})

it('cannot postpone onto a duplicate slot or overwrite a concurrently changed plan', () => {
  const first = new Date(2099, 0, 2, 9, 15)
  const second = new Date(2099, 0, 3, 9, 15)
  const edition = { channel: original.channel, title: '初春', body: '林间', tags: '#路线', media: [] }
  const plan = { title: '初春', edition, id: '1', work: original.id, version: 2, done: false, at: first.getTime() }
  const plans = [plan, { ...plan, title: '次日', id: '2', at: second.getTime() }]
  agendaSnapshot().save({ plans })
  render(<Agenda work={original} works={[original]} choose={vi.fn()} />)
  click('查看计划 初春')
  click('推迟一天')
  expect(screen.getByText(/已有这条计划/)).toBeTruthy()
  expect(agendaSnapshot().state.plans).toEqual(plans)
  click('调整计划')
  localStorage.setItem('mediadesk.agenda.v1', JSON.stringify({ memory: null, plans: [plans[1]] }))
  click('存到日历')
  expect(screen.getByText(/已在其他窗口更新/)).toBeTruthy()
  expect(agendaSnapshot().state.plans).toEqual([plans[1]])
})

const photos = [1, 2, 3].map(n => 'MediaDesk-11111111-1111-4111-8111-11111111111' + String(n) + '.png')
const chosenFiles = [photos[0]!, photos[2]!]
function stubDirectory() {
  const accounts = vi.fn(async ({ op }: { op: string }) => {
    if (op !== 'accounts') throw Error('Unexpected website operation')
    return { kind: 'accounts', current: 'project', options: [{ id: 'default', name: '摄影' }, { id: 'project', name: '旅行' }] }
  })
  vi.stubGlobal('mediaDeskPlatforms', accounts)
  vi.stubGlobal('mediaDeskMedia', async ({ op }: { op: string }) => ({
    ok: op === 'list', files: [...photos, photos[0]!.replace('.png', '.mp4')].map(file => ({ file, size: 5000000 })),
  }))
  return accounts
}

it('uses only checked pages in publication order and excludes reference documents and sample pages', async () => {
  stubDirectory()
  const media = [photos[0]!, 'Sample-zh-2.jpg', photos[1]!, photos[0]!.replace('.png', '.pdf'), photos[2]!]
  const work = reviseWork(original, { ...original.revisions[0]!, media })
  render(<Publish work={work} stamp={saveCurrent(work)} materials={vi.fn()} exit={vi.fn()} />)
  await screen.findByText(/本机交接上限/)
  fireEvent.click(screen.getByRole('checkbox', { name: '第 2 张配图' }))
  click('用这版安排')
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.media).toEqual(chosenFiles)
})

it.each([
  { files: ['Sample-zh-0.jpg'], reason: /示例/ },
  { files: [photos[0]!, photos[0]!.replace('.png', '.mp4')], reason: /分开交接/ },
  { files: [photos[0]!.replace('.png', '.pdf')], reason: /参考文档|PNG/ },
])('rejects unsupported media for platform previews $files', async ({ files, reason }) => {
  const bridge = stubDirectory()
  const work = reviseWork(original, { ...original.revisions[0]!, media: files })
  render(<Agenda work={work} works={[work]} choose={vi.fn()} />)
  click('安排当前稿')
  await screen.findByRole('option', { name: '旅行' })
  type('目标账号', 'project')
  click('看平台效果')
  expect((await screen.findByRole('alert')).textContent).toMatch(reason)
  expect(screen.queryByRole('heading', { name: '平台效果' })).toBeNull()
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('persists platform drafts through navigation and saving only the other channel, scoped to version and account', async () => {
  stubDirectory()
  const mount = () => render(<Agenda work={original} works={[original]} choose={vi.fn()} />)
  const first = mount()
  click('安排当前稿')
  await screen.findByRole('option', { name: '旅行' })
  type('目标账号', 'project')
  type('平台标题', '旅行手记')
  type('平台正文', '清晨写下的独立正文')
  type('计划备注', '留给明早')
  type('计划日期', '2099-01-02')
  type('目标账号', 'default')
  expect(screen.queryByDisplayValue('清晨写下的独立正文')).toBeNull()
  type('平台标题', '摄影笔记')
  type('目标账号', 'project')
  expect(screen.getByDisplayValue('旅行手记')).toBeTruthy()
  type('发布平台', '抖音')
  type('平台标题', '今晚的抖音')
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.title).toBe('今晚的抖音')
  first.unmount()
  const second = mount()
  click('安排当前稿')
  expect(screen.getByDisplayValue('旅行手记')).toBeTruthy()
  expect(screen.getByDisplayValue('清晨写下的独立正文')).toBeTruthy()
  expect(screen.getByDisplayValue('留给明早')).toBeTruthy()
  expect(screen.getByDisplayValue('2099-01-02')).toBeTruthy()
  type('平台标题', '再次修改')
  second.unmount()
  const newer = reviseWork(original, { title: '新版', body: '版本三', tags: '' })
  const next = render(<Agenda work={newer} works={[newer]} choose={vi.fn()} />)
  click('安排当前稿')
  expect(screen.queryByDisplayValue('再次修改')).toBeNull()
  next.unmount()
  render(<DraftShelf entries={[]} blocked={false} reopen={vi.fn()} />)
  fireEvent.click(screen.getByText('再次修改'))
  expect(screen.getByDisplayValue('清晨写下的独立正文')).toBeTruthy()
  click('存到日历')
  const { plans, pending } = agendaSnapshot().state
  expect(plans).toHaveLength(2)
  expect(plans[0]).toMatchObject({ version: 2, edition: { title: '再次修改', account: { id: 'project' } } })
  expect(pending?.map(p => p.edition.title)).toEqual(['摄影笔记'])
})

it('reopens a partial checked selection without resurrecting unchecked media and accepts a new selection', async () => {
  const bridge = stubDirectory()
  const work = reviseWork(original, { ...original.revisions[0]!, media: photos })
  const stamp = saveCurrent(work)
  const mount = () => render(<Publish work={work} stamp={stamp} materials={vi.fn()} exit={vi.fn()} />)
  const first = mount()
  await screen.findByText(/本机交接上限/)
  fireEvent.click(screen.getByRole('checkbox', { name: '第 2 张配图' }))
  click('用这版安排')
  type('平台标题', '只保留两页')
  first.unmount()
  mount()
  await screen.findByText(/本机交接上限/)
  expect(screen.getByRole('checkbox', { name: '第 2 张配图', checked: false })).toBeTruthy()
  fireEvent.click(screen.getByRole('checkbox', { name: '第 1 张配图' }))
  click('用这版安排')
  expect(screen.getByDisplayValue('只保留两页')).toBeTruthy()
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.media).toEqual([photos[2]])
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('keeps a partial plan adjustment separate from a new draft until the author saves that plan', () => {
  const mount = () => render(<Agenda work={original} works={[original]} choose={vi.fn()} />)
  const first = mount()
  click('安排当前稿')
  click('存到日历')
  const prior = agendaSnapshot().state.plans[0]!
  click('查看计划 山谷')
  click('调整计划')
  type('平台正文', '未保存的调整')
  type('计划日期', '2099-01-02')
  first.unmount()
  expect(agendaSnapshot().state.plans).toEqual([prior])
  const next = mount()
  click('安排当前稿')
  expect(screen.queryByDisplayValue('未保存的调整')).toBeNull()
  type('平台标题', '新稿件')
  next.unmount()
  render(<Agenda work={original} works={[original]} choose={vi.fn()} tasks />)
  fireEvent.click(screen.getByText(/计划调整中/))
  expect(screen.getByDisplayValue('未保存的调整')).toBeTruthy()
  click('存到日历')
  const { plans, pending } = agendaSnapshot().state
  expect(plans).toHaveLength(1)
  expect(plans[0]).toMatchObject({ id: prior.id, version: prior.version, edition: { body: '未保存的调整' } })
  expect(pending?.map(p => p.edition.title)).toEqual(['新稿件'])
})

const accountWork = reviseWork(original, { ...original.revisions[0]!, media: photos.slice(0, 2) })
const mountPreparation = (stamp: string) => render(<Publish work={accountWork} stamp={stamp} materials={vi.fn()} exit={vi.fn()} />)
const togglePage = (page: number) => fireEvent.click(screen.getByRole('checkbox', { name: '第 ' + String(page) + ' 张配图' }))

it.each([
  { change: 'a new version', next: reviseWork(accountWork, { title: '新版', body: '新文案', tags: '' }) },
  { change: 'another current work', next: examples().works[1]! },
])('refuses an old preparation after $change without scheduling or contacting an account', async ({ next }) => {
  const bridge = stubDirectory()
  mountPreparation(saveCurrent(accountWork))
  await screen.findByText(/本机交接上限/)
  togglePage(2)
  const before = agendaSnapshot().state
  saveCurrent(next)
  const calls = bridge.mock.calls.length
  click('用这版安排')
  expect(bridge).toHaveBeenCalledTimes(calls)
  expect(screen.getByRole('alert').textContent).toContain('作品已更新')
  expect(screen.queryByRole('button', { name: '存到日历' })).toBeNull()
  expect(agendaSnapshot().state).toEqual(before)
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('restores both account selections without persisting navigation or replacing a saved page', async () => {
  const bridge = stubDirectory()
  const stamp = saveCurrent(accountWork)
  mountPreparation(stamp)
  await screen.findByText(/本机交接上限/)
  togglePage(2)
  click('用这版安排')
  await screen.findByRole('option', { name: '旅行' })
  type('目标账号', 'project')
  type('平台标题', '账号甲')
  type('计划备注', '第一张')
  const first = agendaSnapshot().state.pending![0]!
  expect(first.edition.media).toEqual([photos[0]])
  click('返回')
  togglePage(1)
  togglePage(2)
  click('用这版安排')
  await screen.findByRole('option', { name: '摄影' })
  type('目标账号', 'default')
  type('平台标题', '账号乙')
  type('计划备注', '第二张')
  const snapshot = agendaSnapshot().state.pending!
  expect(snapshot.find(p => p.edition.account?.id === 'default')?.edition.media).toEqual([photos[1]])
  const write = vi.spyOn(Storage.prototype, 'setItem')
  try {
    type('目标账号', 'project')
    expect(screen.getByDisplayValue('账号甲')).toBeTruthy()
    expect(screen.getByDisplayValue('第一张')).toBeTruthy()
    expect(agendaSnapshot().state.pending?.find(p => p.edition.account?.id === 'project')).toEqual(first)
    type('目标账号', 'default')
    expect(screen.getByDisplayValue('第二张')).toBeTruthy()
    type('目标账号', 'project')
    expect(write).not.toHaveBeenCalled()
  } finally { write.mockRestore() }
  click('存到日历')
  const { plans, pending } = agendaSnapshot().state
  expect(plans[0]!.edition).toEqual(first.edition)
  expect(pending?.map(p => p.edition.media)).toEqual([[photos[1]]])
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('never preselects a named account’s pending media or copy at an unassigned publish entry', async () => {
  const bridge = stubDirectory()
  const stamp = saveCurrent(accountWork)
  const first = mountPreparation(stamp)
  await screen.findByText(/本机交接上限/)
  togglePage(2)
  click('用这版安排')
  await screen.findByRole('option', { name: '摄影' })
  type('目标账号', 'default')
  type('平台标题', '仅摄影账号')
  first.unmount()
  bridge.mockClear()
  mountPreparation(stamp)
  await screen.findByText(/本机交接上限/)
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
  expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(2)
  expect(screen.queryByText(/已从本版本待安排/)).toBeNull()
  click('用这版安排')
  await screen.findByRole('option', { name: '摄影' })
  expect(screen.getByDisplayValue('暂不指定')).toBeTruthy()
  expect(screen.queryByDisplayValue('仅摄影账号')).toBeNull()
  type('目标账号', 'default')
  expect(screen.getByDisplayValue('仅摄影账号')).toBeTruthy()
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.media).toEqual([photos[0]])
})

it('keeps a different platform’s checked media on switch and sends no automatic account or website changes', async () => {
  const bridge = stubDirectory()
  const stamp = saveCurrent(accountWork)
  mountPreparation(stamp)
  await screen.findByText(/本机交接上限/)
  togglePage(2)
  click('用这版安排')
  type('发布平台', '抖音')
  type('平台标题', '另一平台')
  click('返回')
  togglePage(1)
  togglePage(2)
  click('用这版安排')
  type('平台标题', '本平台')
  const saved = agendaSnapshot().state.pending
  type('发布平台', '抖音')
  expect(screen.getByDisplayValue('另一平台')).toBeTruthy()
  expect(agendaSnapshot().state.pending).toEqual(saved)
  type('发布平台', '小红书')
  type('发布平台', '抖音')
  type('计划备注', '晚间')
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.media).toEqual([photos[0]])
  expect(agendaSnapshot().state.pending?.map(d => d.edition.media)).toEqual([[photos[1]]])
  expect(bridge.mock.calls.every(([request]) => request.op === 'accounts')).toBe(true)
})

it('starts reminders for the pinned account and never redirects to the default profile', async () => {
  const work: Work = { ...original, id: 'pinned',
    edition: { source: original.id, account: 'project', name: '工作账号', version: 2 } }
  vi.stubGlobal('mediaDeskPlatforms', async () => ({ kind:'accounts', current:'default',
    options: [{ id:'default', name:'默认账号' }, { id:'project', name:'工作账号' }] }))
  render(<Agenda work={work} works={[work]} choose={vi.fn()} />)
  click('安排当前稿')
  const picker = await screen.findByLabelText<HTMLSelectElement>('目标账号')
  expect(picker.value).toBe('project')
  expect(picker.disabled).toBe(true)
  expect(screen.getByText(/账号不一致/)).toBeTruthy()
  click('存到日历')
  expect(agendaSnapshot().state.plans[0]?.edition?.account?.id).toBe('project')
})
