// @vitest-environment jsdom
/** Exercise the project rail, a real Studio draft and a persistent editor in the desktop layout. */
import { allowAllAccess, bindSnapshotSelector, contextMenuHook, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AppFrame, type AppFrameProps } from '../src/client/AppFrame.tsx'
import { createLayoutStore } from '../src/client/stores.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

function desktop(width: number, retained = false) {
  const id = 'one' as SessionId
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('mediaDeskPreview', true)
  vi.stubGlobal('matchMedia', () => ({ matches: width >= 1160 }))
  const store = createLayoutStore().create()
  const useResource = (() => ({ status: 'none', value: undefined, failure: undefined })) as AppFrameProps['useResource']
  render(<AppFrame {...allowAllAccess} {...responsiveHooks()} {...themeHooks()}
    useContextMenu={contextMenuHook()} useResource={useResource} useStore={bindSnapshotSelector(store)}
    usePanelInfo={sel => sel(store.getSnapshot().panelInfo)} actions={store.actions}
    useSessions={sel => sel({ ids: retained ? [id] : [], byId: retained ? {
      [id]: { id, cwd: '/desk', displayTitle: '山野', running: false, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1 },
    } : {}, phase: 'ready', projectionsBySession: {} })}
    useWorkspaces={sel => sel({ items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null })}
    useSessionRetainInfo={() => undefined} useSessionStatus={sel => sel(new Map())}
    useFoldedLandscape={sel => sel(false)} useSidebarOccupied={sel => sel(true)}
    renderSlot={key => key === 'main' ? <textarea aria-label="正在输入" /> : null} t={key => key} />)
  return store.actions
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('M12-W returns from the index, drafts, library, calendar and tasks with both texts intact', () => {
  desktop(1440)
  const rail = within(screen.getByRole('navigation', { name: '我的项目' }))
  const routes = within(rail.getByRole('navigation', { name: '工作空间' }))
  const chat = within(screen.getByRole('region', { name: '小雀' })).getByLabelText('正在输入')
  fireEvent.change(chat, { target: { value: '保留第一段' } })
  click('新建作品')
  fireEvent.change(screen.getByLabelText('标题'), { target: { value: '短片随笔' } })
  const dismissed = vi.fn()
  window.addEventListener('mediadesk:preview-dismiss', dismissed)
  try {
    for (const name of ['资料索引', '暂存作品', '作品库', '运营日历', '任务', '创作台']) {
      fireEvent.click(routes.getByRole('button', { name }))
      expect(routes.getByRole('button', { current: 'page' }).getAttribute('aria-label')).toBe(name)
      expect(screen.getByRole('region', { name })).toBeTruthy()
      expect(screen.getByLabelText('正在输入')).toBe(chat)
      expect(screen.getByDisplayValue('保留第一段')).toBe(chat)
    }
    expect(dismissed).toHaveBeenCalledTimes(6)
    expect(screen.getByDisplayValue('短片随笔')).toBe(screen.getByLabelText('标题'))
  } finally { window.removeEventListener('mediadesk:preview-dismiss', dismissed) }
})

it('M12-W keeps the editor when opening the compact rail and routes files independently', () => {
  desktop(960)
  const input = screen.getByLabelText('正在输入')
  click('展开项目栏')
  click('暂存作品')
  expect(screen.getByRole('button', { name: '展开项目栏' }).getAttribute('aria-expanded')).toBe('false')
  const files = vi.fn()
  window.addEventListener('mediadesk:files', files)
  try {
    click('会话文件')
    expect(files).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('正在输入')).toBe(input)
  } finally { window.removeEventListener('mediadesk:files', files) }
})

it('M12-W gives the active files view ownership, then restores the same work on close or a new route', () => {
  desktop(1440)
  const routes = within(screen.getByRole('navigation', { name: '工作空间' }))
  const original = screen.getByLabelText('标题')
  click('专注编辑')
  click('引用资料')
  expect(routes.queryByRole('button', { current: 'page' })).toBeNull()
  click('返回作品')
  expect(routes.getByRole('button', { name: '创作台', current: 'page' })).toBeTruthy()
  expect(screen.getByRole('button', { name: '显示小雀' })).toBeTruthy()
  expect(screen.getByLabelText('标题')).toBe(original)
  click('引用资料')
  click('暂存作品')
  expect(screen.queryByRole('button', { name: '返回作品' })).toBeNull()
  expect(routes.getByRole('button', { name: '暂存作品', current: 'page' })).toBeTruthy()
})

it('M12-W exposes only readable project counts and returns to creation from each saved area', () => {
  localStorage.setItem('mediadesk.project-notes.v1', JSON.stringify([
    { id: '1', revision: 'a', removed: false, title: '景色', body: '保留' },
    { id: '2', revision: 'b', removed: true, title: '杂记', body: '已移除' },
  ]))
  desktop(1440)
  const routes = within(screen.getByRole('navigation', { name: '工作空间' }))
  const notes = routes.getByRole('button', { name: '资料索引' })
  expect(notes.getAttribute('aria-description')).toBe('项目笔记 1')
  localStorage.setItem('mediadesk.project-notes.v1', 'broken')
  fireEvent(window, new Event('mediadesk-notes-changed'))
  expect(notes.hasAttribute('aria-description')).toBe(false)
  for (const page of ['暂存作品', '作品库', '运营日历']) {
    click(page)
    click('返回创作')
    expect(routes.getByRole('button', { current: 'page', name: '创作台' })).toBeTruthy()
  }
})

it('keeps file chips in the desktop header through page changes without listing twice or opening a file', async () => {
  const list = vi.fn((ev: Event) => {
    ev.preventDefault()
    const event = ev as CustomEvent<{ complete: (value: unknown) => void }>
    event.detail.complete({ rows: [{ type: 'file', path: '景色.md' }], truncated: false })
  })
  const opened = vi.fn()
  window.addEventListener('mediadesk:workspace-files', list)
  window.addEventListener('mediadesk:preview-file', opened)
  try {
    const actions = desktop(1280, true)
    const chip = await screen.findByRole('button', { name: '景色.md' })
    const header = screen.getByRole('button', { name: '会话文件' }).closest('header')
    expect(header?.contains(chip)).toBe(true)
    expect(header?.contains(screen.getByRole('button', { name: '全部文件' }))).toBe(true)
    click('作品库')
    act(() => { actions.openRightbar(true, false) })
    expect(screen.queryByRole('button', { name: '景色.md' })).toBeNull()
    act(() => { actions.closeRightbar() })
    expect(screen.getByRole('button', { name: '景色.md' })).toBe(chip)
    expect(list).toHaveBeenCalledTimes(1)
    expect(opened).not.toHaveBeenCalled()
  } finally {
    window.removeEventListener('mediadesk:workspace-files', list)
    window.removeEventListener('mediadesk:preview-file', opened)
  }
})

it('puts a single native return in the header or inside the fullscreen dock', () => {
  const actions = desktop(1280)
  const header = screen.getByRole('button', { name: '会话文件' }).closest('header')
  const dismiss = vi.fn()
  window.addEventListener('mediadesk:preview-dismiss', dismiss)
  try {
    for (const full of [false, true]) {
      act(() => { actions.openRightbar(true, full) })
      expect(!!screen.queryByRole('separator', { name: '调整对话宽度' })).toBe(!full)
      const back = screen.getByRole('button', { name: '返回创作' })
      expect(header?.contains(back)).toBe(!full)
      expect(!!back.closest('[data-full]')).toBe(full)
      fireEvent.click(back)
    }
    expect(dismiss).toHaveBeenCalledTimes(2)
  } finally { window.removeEventListener('mediadesk:preview-dismiss', dismiss) }
})

it('includes pending platform drafts in the rail and hides the total if the agenda is unreadable', () => {
  desktop(1280)
  const button = screen.getByRole('button', { name: '暂存作品' })
  const before = Number(button.dataset.count)
  const edition = { channel: '小红书', title: '山野', body: '', tags: '', media: [] }
  localStorage.setItem('mediadesk.agenda.v1', JSON.stringify({
    plans: [], memory: null, pending: [{ work: 'one', version: 1, date: '', time: '', note: '', edition }],
  }))
  fireEvent(window, new Event('mediadesk-agenda-changed'))
  expect(button.dataset.count).toBe(String(before + 1))
  localStorage.setItem('mediadesk.agenda.v1', 'broken')
  fireEvent(window, new Event('mediadesk-agenda-changed'))
  expect(button.dataset.count).toBeUndefined()
})

it('reveals the second native file after expanding chat without dropping the canvas or tab state', () => {
  const actions = desktop(1320)
  const title = screen.getByLabelText('标题')
  act(() => { actions.openRightbar(true, false) })
  const collapse = vi.fn(() => { actions.closeRightbar() })
  window.addEventListener('mediadesk:preview-dismiss', collapse)
  try {
    click('展开对话')
    expect(collapse).toHaveBeenCalledOnce()
  } finally { window.removeEventListener('mediadesk:preview-dismiss', collapse) }
  expect(screen.getByRole('button', { name: '收起对话' })).toBeTruthy()
  act(() => { actions.openRightbar(true, false) })
  expect(screen.getByRole('button', { name: '返回创作' })).toBeTruthy()
  act(() => { actions.closeRightbar() })
  expect(screen.getByLabelText('标题')).toBe(title)
})

it('offers an explicit material picker alongside native tabs and names the actual return destination', () => {
  const actions = desktop(1380, true)
  click('资料索引')
  act(() => { actions.openRightbar(true, false) })
  expect(screen.getByRole('button', { name: '返回资料索引' })).toBeTruthy()
  window.addEventListener('mediadesk:preview-dismiss', () => { actions.closeRightbar() }, { once: true })
  click('从会话选素材')
  expect(screen.getByRole('button', { name: '加入当前作品' })).toBeTruthy()
})

const divider = () => screen.getByRole('separator', { name: '调整对话宽度' })
const chatWidth = () => Number(divider().getAttribute('aria-valuenow'))

it('M13-A2 returns to the same editor on Escape, deferring to open overlays and composition', () => {
  desktop(1440)
  const title = screen.getByLabelText('标题')
  const input = screen.getByLabelText('正在输入')
  click('展开对话')
  expect(screen.getByText('返回工作台')).toBeTruthy()
  expect(screen.queryByRole('separator', { name: '调整对话宽度' })).toBeNull()
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  document.body.append(menu)
  fireEvent.keyDown(window, { key: 'Escape' })
  menu.remove()
  click('历史记录')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(input.closest('[data-history]')).toBeNull()
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
  expect(screen.getByText('返回工作台')).toBeTruthy()
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(screen.getByLabelText('标题')).toBe(title)
  expect(screen.getByLabelText('正在输入')).toBe(input)
  expect(divider()).toBeTruthy()
})

it('M13-A2 drags and keys the split, restores preferences after narrowing, and hides it outside split mode', () => {
  const actions = desktop(1440)
  const input = screen.getByLabelText('正在输入')
  const start = chatWidth()
  fireEvent.keyDown(divider(), { key: 'ArrowRight' })
  expect(chatWidth()).toBeGreaterThan(start)
  fireEvent.keyDown(divider(), { key: 'ArrowLeft' })
  expect(chatWidth()).toBe(start)
  Object.assign(divider(), { setPointerCapture: vi.fn() })
  fireEvent.pointerDown(divider(), { pointerId: 7, clientX: 600, button: 0 })
  fireEvent.pointerMove(divider(), { pointerId: 7, clientX: 780 })
  expect(chatWidth()).toBe(start + 180)
  fireEvent.pointerCancel(divider(), { pointerId: 7 })
  expect(chatWidth()).toBe(start)
  fireEvent.pointerDown(divider(), { pointerId: 8, clientX: 600, button: 0 })
  fireEvent.pointerUp(divider(), { pointerId: 8, clientX: 780 })
  expect(chatWidth()).toBe(start + 180)
  act(() => { actions.setViewportWidth(880) })
  expect(chatWidth()).toBeLessThan(start + 180)
  act(() => { actions.setViewportWidth(850) })
  expect(screen.queryByRole('separator', { name: '调整对话宽度' })).toBeNull()
  act(() => { actions.setViewportWidth(1440) })
  expect(chatWidth()).toBe(start + 180)
  click('专注编辑')
  expect(screen.queryByRole('separator', { name: '调整对话宽度' })).toBeNull()
  click('显示小雀')
  expect(screen.getByLabelText('正在输入')).toBe(input)
  cleanup()
  desktop(1440)
  expect(chatWidth()).toBe(start + 180)
  fireEvent.keyDown(divider(), { key: 'End' })
  expect(chatWidth()).toBe(Number(divider().getAttribute('aria-valuemax')))
  fireEvent.keyDown(divider(), { key: 'Home' })
  expect(chatWidth()).toBe(Number(divider().getAttribute('aria-valuemin')))
  fireEvent.doubleClick(divider())
  expect(chatWidth()).toBe(start)
})

it('M13-A2 routes the expanded view back through the session on Escape or return, keeping mobile chat visible', () => {
  for (const width of [1440, 800]) {
    desktop(width)
    const input = screen.getByLabelText('正在输入')
    const back = document.createElement('button')
    back.dataset.studioReturnChat = ''
    const returned = vi.fn(() => window.dispatchEvent(new Event('mediadesk:trajectory-closed')))
    back.addEventListener('click', returned)
    input.before(back)
    click(width === 800 ? '对话' : '展开对话')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(returned).toHaveBeenCalledOnce()
    if (width === 800) expect(screen.getByRole('button', { name: '收起对话' })).toBeTruthy()
    else {
      expect(divider()).toBeTruthy()
      click('展开对话')
    }
    click('收起对话')
    expect(returned).toHaveBeenCalledTimes(2)
    expect(screen.getByLabelText('正在输入')).toBe(input)
    expect(screen.getByRole('button', { name: '展开对话' })).toBeTruthy()
    cleanup()
  }
})
