// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { collectStyle, readStyles, saveStyles } from '../src/client/style-notebook.ts'
import { Identity } from '../src/client/CreatorAgenda.tsx'
import { Studio } from '../src/client/Studio.tsx'
import { persist, readShelf } from '../src/client/studio-store.ts'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })
const a = { account: 'default', channel: '小红书' } as const
const b = { ...a, account: 'project' }
const change = (id: string, account: string) => { collectStyle(id, '小红书', '大家好，清晨的湖水', '清晨的湖水', account) }

it('counts distinct opted-in sources only within one account and respects a local pause', () => {
  change('one', a.account)
  change('two', b.account)
  change('one', a.account)
  expect(readStyles(a).rules[0]?.sources).toEqual(['one'])
  expect(readStyles(b).rules[0]?.sources).toEqual(['two'])
  expect(readStyles({ ...a, channel:'抖音' }).rules).toEqual([])
  expect(readStyles().rules).toEqual([])
  change('three', a.account)
  const before = readStyles(a)
  expect(before.rules[0]?.sources).toEqual(['one','three'])
  saveStyles(before, { ...before, paused: true }, a)
  change('four', a.account)
  change('five', b.account)
  expect(readStyles(a).rules).toEqual(before.rules)
  expect(readStyles(b).rules[0]?.sources).toEqual(['two','five'])
  expect(JSON.stringify(localStorage)).not.toContain('清晨的湖水')
  expect(() => { saveStyles(before, before, a) }).toThrow()
})

function setup() {
  const id = 'photo' as SessionId
  const useSessions: AppFrameProps['useSessions'] = select => select({
    ids:[id],phase:'ready',projectionsBySession:{},
    byId:{ [id]: { id,displayTitle:'摄影', running:false,retainedBy:{ mainView:1 }, blank:false,updatedAt:1 } },
  })
  const layout = { useSessions, renderSlot: (slot: string, props: { prompt?: string }) =>
    slot === 'shell.prompt' && props.prompt ? <output>{props.prompt}</output> : null } as AppFrameProps
  vi.stubGlobal('mediaDeskPlatforms',async () => ({ kind:'accounts',current:'default',
    options:[{ id:'default',name:'山野摄影' },{ id:'project',name:'山野摄影' }] }))
  const shelf = readShelf()
  const work = { id:'lake', channel:'小红书' as const, revisions:[{ version:1, title:'湖上',body:'大家好，清晨的湖水', tags:'#摄影',reviewed:false }] }
  persist(shelf, { ...shelf, current:work.id, works:[work] })
  const mount = () => render(<Studio page="创作" layout={layout} running={0} agenda={()=>{}} materials={()=>{}} back={()=>{}}>
    {pane => <>{pane}<Identity layout={layout} close={()=>{}}/></>}
  </Studio>)
  mount()
  return mount
}

async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }))
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label),{ target:{ value } })
}

it('keeps corrections and drafts local to a profile, including after restart and remote deletion', async () => {
  const mount = setup()
  fill('本平台写作偏好', '保留问候')
  await click('记住这条偏好')
  await click('分账号交付')
  await click('山野摄影 · 默认账号')
  expect(screen.queryByText('保留问候')).toBeNull()
  fill('本账号写作偏好', '保留水面')
  await click('记住这条偏好')
  await click('纠正')
  fill('修改这条偏好','给船头留白')
  await click('保存纠正')
  expect(screen.getByText(/稿件参考以下风格要求.*给船头留白/)).toBeTruthy()
  await click('停止使用')
  expect(screen.queryByText(/稿件参考以下风格要求/)).toBeNull()
  fill('本账号写作偏好', '不能串给另一个账号')
  await click('分账号交付')
  await click('山野摄影 · 项目专用')
  expect(screen.getByLabelText('本账号写作偏好')).toHaveProperty('value','')
  expect(screen.queryByText('给船头留白')).toBeNull()
  await click('分账号交付')
  await click('山野摄影 · 默认账号')
  cleanup()
  mount()
  await click('恢复使用')
  expect(screen.getByText(/稿件参考以下风格要求.*给船头留白/)).toBeTruthy()
  const old = readStyles(a)
  saveStyles(old,{ ...old,rules:[] },a)
  act(() => { window.dispatchEvent(new StorageEvent('storage')) })
  expect(screen.queryByText(/给船头留白/)).toBeNull()
  expect(readStyles().rules[0]?.text).toBe('保留问候')
})

it('learns only on an opted-in studio save and lets authors manage a different account without switching drafts', async () => {
  setup()
  await click('分账号交付')
  await click('山野摄影 · 默认账号')
  fill('正文', '清晨的湖水')
  fireEvent.click(screen.getByLabelText('允许分身从这次改稿学习'))
  await click('保存版本')
  const first = readShelf().current
  expect(readStyles(a).rules[0]?.sources).toEqual([first])
  expect(screen.queryByText('省去开头的问候，直接进入场景。')).toBeNull()
  act(() => { change('second',a.account) })
  await click('采纳')
  await click('分账号交付')
  await click('山野摄影 · 项目专用')
  fill('正文', '清晨的湖水')
  await click('保存版本')
  expect(readStyles(b).rules).toEqual([])
  const current = readShelf().current
  const picker = screen.getByLabelText<HTMLSelectElement>('管理写作偏好的账号')
  const other = Array.from(picker.options).find(row => row.text.includes('默认账号'))!
  fireEvent.change(picker, { target:{ value:other.value } })
  expect(screen.getByText('省去开头的问候，直接进入场景。')).toBeTruthy()
  expect(screen.queryByText(/稿件参考以下风格要求/)).toBeNull()
  await click('暂停学习')
  expect(readStyles(a).paused).toBe(true)
  expect(readStyles(b).paused).toBe(false)
  await click('忘记')
  expect(readStyles(a).rules).toEqual([])
  expect(readShelf().current).toBe(current)
})

it('never loads malformed or cross-channel data as valid memory or overwrites it', () => {
  change('first',a.account)
  const key = localStorage.key(0)!
  for (const invalid of ['{','',JSON.stringify({ paused:false,rules:[{ channel:'抖音', kind:'tone',text:'bad',sources:[],accepted:true }] })]) {
    localStorage.setItem(key,invalid)
    expect(()=> { change('more',a.account) }).toThrow()
    expect(localStorage.getItem(key)).toBe(invalid)
  }
})

it('lets an author remove the last trace even after deleting the only source work', async () => {
  change('removed', 'orphan')
  setup()
  fireEvent.change(screen.getByLabelText('管理写作偏好的账号'), { target: { value:'orphan' } })
  expect(screen.getByText(/还有 1 条学习线索/)).toBeTruthy()
  await click('清除未形成建议的线索')
  expect(readStyles({ ...a, account:'orphan' }).rules).toEqual([])
  expect(readShelf().current).toBe('lake')
})

it('blocks accidental secret entry during correction and preserves the previous rule', async () => {
  setup()
  fill('本平台写作偏好', '保留问候')
  await click('记住这条偏好')
  await click('纠正')
  fill('修改这条偏好','密码：演示禁止保存')
  await click('保存纠正')
  expect(screen.getByText('请勿在偏好中填写密码或密钥。')).toBeTruthy()
  expect(readStyles().rules[0]?.text).toBe('保留问候')
  expect(JSON.stringify(localStorage)).not.toContain('演示禁止保存')
})

it('does not duplicate the brief or carry a quote, an exception or an opt-in across same-name profiles', async () => {
  setup()
  await click('分账号交付')
  await click('山野摄影 · 默认账号')
  fill('本账号写作偏好', '先讲天气')
  await click('记住这条偏好')
  fireEvent.click(screen.getByText('本次委托'))
  fill('作者原话', '给新手讲湖面摄影，现场能查')
  fireEvent.click(screen.getByText('补充依据或不同意见'))
  fill('材料（待核实）', '清晨的湖水')
  const composed = () => screen.getByText(/小红书 · 作者原话/).textContent
  expect(composed()).not.toContain('先讲天气')
  fireEvent.click(await screen.findByLabelText('沿用已采纳的写作偏好'))
  expect(composed()).toContain('先讲天气')
  expect(composed()).toContain('清晨的湖水')
  await click('撤回材料')
  expect(composed()).not.toContain('清晨的湖水')
  expect(await screen.findByText(/当前文案含原句/)).toBeTruthy()
  fill('作者原话', '这次只演示构图过程')
  expect(composed()).not.toContain('先讲天气')
  expect(readStyles(a).rules[0]?.accepted).toBe(true)
  await click('分账号交付')
  await click('山野摄影 · 项目专用')
  fireEvent.click(screen.getByText('本次委托'))
  expect(screen.getByLabelText('作者原话')).toHaveProperty('value', '')
  expect(screen.queryByLabelText('沿用已采纳的写作偏好')).toBeNull()
  expect(screen.queryByText(/当前文案含原句/)).toBeNull()
})
