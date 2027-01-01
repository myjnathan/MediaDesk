// @vitest-environment jsdom
import { contextMenuHook, responsiveHooks, themeHooks } from '@deepseek-ai/dsh-client-test-runtime'
/** Frame interactions with a real store and explicitly driven browser measurements. */
import type { GlobalStandardProps, RenderOpts } from '@deepseek-ai/dsh-client-ui-slots/client'
import { allowAllAccess, bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { useContext } from 'react'
import { CreatorContext, StudioWelcome } from '../src/client/StudioCompanion.tsx'
import { readShelf, selectWork, persist, latest } from '../src/client/studio-store.ts'
import { readJournal } from '../src/client/draft-journal.ts'
import { AppFrame } from '../src/client/AppFrame.tsx'
import type { AppFrameProps } from '../src/client/AppFrame.tsx'
import type { MainPanelId, RightbarOwnerProps, SidebarOwnerProps } from '../src/client/index.ts'
import { createLayoutStore } from '../src/client/stores.ts'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined })) as GlobalStandardProps['useResource']
let selectedSession: SessionId | undefined
let selectedSessionTitle: string | undefined
let workspacesReady = true
type AttentionSnapshot = Parameters<Parameters<AppFrameProps['useSessionStatus']>[0]>[0]
const noAttention: AttentionSnapshot = new Map()
const useSessionStatus: AppFrameProps['useSessionStatus'] = selector => selector(noAttention)

let observers: ResizeObserverStub[]
class ResizeObserverStub {
  disconnected = false
  constructor(private callback: ResizeObserverCallback) { observers.push(this) }
  observe(): void {}
  unobserve(): void {}
  disconnect(): void { this.disconnected = true }
  fire(): void { this.callback([], this) }
}

let frameWidth: number
let animationFrames: Map<number, FrameRequestCallback>
let nextFrame: number
let originalTitle: string
let foldedLandscape: SnapshotStore<boolean>
let sidebarOccupied: SnapshotStore<boolean>
const restoreProperties: (() => void)[] = []

function replaceProperty<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  restoreProperties.push(() => {
    if (descriptor === undefined) Reflect.deleteProperty(target, key)
    else Object.defineProperty(target, key, descriptor)
  })
  Object.defineProperty(target, key, { configurable: true, writable: true, value })
}

/** Flush one browser frame without depending on the worker's timer cadence. */
function flushFrames(): void {
  for (const [id, callback] of [...animationFrames]) {
    if (!animationFrames.delete(id)) continue
    callback(0)
  }
}

function resize(width: number): void {
  frameWidth = width
  act(() => {
    for (const observer of observers) if (!observer.disconnected) observer.fire()
    flushFrames()
  })
}

function FrameWithWelcome(props: AppFrameProps) {
  return <AppFrame {...props} renderSlot={(key, owner, options) => key === 'main'
    ? <StudioWelcome {...props} blank />
    : props.renderSlot(key, owner, options)} />
}

function mountFrame(windowWidth = frameWidth, content?: AppFrameProps['renderSlot'], running = false, Frame = AppFrame) {
  vi.stubGlobal('innerWidth', windowWidth)
  const instance = createLayoutStore().create()
  const slotCalls: { key: string; props: object; options: RenderOpts | undefined }[] = []
  const renderSlot: AppFrameProps['renderSlot'] = (key, owner, options) => {
    slotCalls.push({ key, props: owner, options })
    return content?.(key, owner, options) ?? <div data-testid={`${key}-content`} data-entry-key={options?.entryKey} />
  }
  const useSessions: AppFrameProps['useSessions'] = sel => sel({
    ids: selectedSession === undefined ? [] : [selectedSession],
    byId: selectedSession === undefined ? {} : {
      [selectedSession]: {
        id: selectedSession, displayTitle: 'Test', running, retainedBy: { mainView: 1 }, blank: false, updatedAt: 1,
        ...(selectedSessionTitle === undefined ? {} : { title: selectedSessionTitle }),
      },
    },
    phase: 'ready',
    projectionsBySession: {},
  })
  const workspaceState: WorkspaceSnapshot = {
    items: [], archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase: 'ready', error: null,
    ...(workspacesReady ? {} : { state: 'loading' as const, phase: 'pending' as const }),
  }
  const useStore = bindSnapshotSelector(instance)
  const usePanelInfo = bindSnapshotSelector({
    getSnapshot: () => instance.getSnapshot().panelInfo,
    subscribe: listener => instance.subscribe(listener),
  })
  const element = () => (
    <Frame
      useStore={useStore}
      actions={instance.actions}
      renderSlot={renderSlot}
      useSessions={useSessions}
      usePanelInfo={usePanelInfo}
      useFoldedLandscape={bindSnapshotSelector(foldedLandscape)}
      useSidebarOccupied={bindSnapshotSelector(sidebarOccupied)}
      useSessionStatus={useSessionStatus}
      useSessionRetainInfo={() => undefined}
      useContextMenu={contextMenuHook()} useResource={useResource}
      useWorkspaces={sel => sel(workspaceState)}
      {...allowAllAccess}
      {...responsiveHooks()} {...themeHooks()}
      t={key => key === 'brand.localBuild' ? 'DSH Local Build' : key}
    />
  )
  const utils = render(element())
  const frame = utils.container.firstElementChild as HTMLElement
  return {
    ...utils, instance, frame, slotCalls,
    rerenderFrame: () => { utils.rerender(element()) },
    rightOwner: () => slotCalls.findLast(c => c.key === 'rightbar')!.props as RightbarOwnerProps,
    sidebarOwner: () => slotCalls.findLast(c => c.key === 'sidebar')!.props as SidebarOwnerProps,
  }
}

/* The template delegates the squeeze to the grid (jsdom does no layout, so
   specs read the specified tracks): [sidebar px, rightbar growth limit].
   The centre's protected minimum must accompany an open right track. */
function tracks(frame: HTMLElement): number[] {
  const match = /^([\d.]+)px minmax\((0|400)px, 1fr\) minmax\(0px, ([\d.]+)px\)$/.exec(frame.style.gridTemplateColumns)
  if (match === null) throw new Error(`unexpected template: ${frame.style.gridTemplateColumns}`)
  const rightbar = Number(match[3])
  if ((match[2] === '400') !== (rightbar > 0)) throw new Error(`centre minimum out of step: ${frame.style.gridTemplateColumns}`)
  return [Number(match[1]), rightbar]
}

function handleFor(frame: HTMLElement, side: 'sidebar' | 'rightbar'): HTMLElement {
  const handle = frame.querySelector<HTMLElement>(`[data-side="${side}"]`)
  if (handle === null) throw new Error(`missing ${side} resize handle`)
  return handle
}

function pointer(handle: Element, type: string, clientX: number, pointerId = 1, button = 0): void {
  act(() => { handle.dispatchEvent(new PointerEvent(type, { pointerId, clientX, button, bubbles: true })) })
}

function drag(handle: Element, fromX: number, toX: number): void {
  pointer(handle, 'pointerdown', fromX)
  pointer(handle, 'pointermove', toX)
  act(flushFrames)
  pointer(handle, 'pointerup', toX)
}

beforeEach(() => {
  originalTitle = document.title
  frameWidth = 1920
  selectedSession = 's-test' as SessionId
  selectedSessionTitle = undefined
  workspacesReady = true
  observers = []
  animationFrames = new Map()
  nextFrame = 1
  vi.stubEnv('DSH_CLIENT_TITLE', undefined)
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  foldedLandscape = createSnapshotStore(false)
  sidebarOccupied = createSnapshotStore(true)
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++
    animationFrames.set(id, callback)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { animationFrames.delete(id) })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => ({
    width: frameWidth, height: 1080, top: 0, left: 0, right: frameWidth, bottom: 1080,
    x: 0, y: 0, toJSON: () => ({}),
  }))
  // jsdom has no pointer capture. Each element retains the actual pointer id,
  // and teardown restores absent methods as well as existing descriptors.
  const captured = new WeakMap<Element, number>()
  replaceProperty(Element.prototype, 'setPointerCapture', function (this: Element, id: number) { captured.set(this, id) })
  replaceProperty(Element.prototype, 'releasePointerCapture', function (this: Element) { captured.delete(this) })
  replaceProperty(Element.prototype, 'hasPointerCapture', function (this: Element, id: number) { return captured.get(this) === id })
})

afterEach(() => {
  try {
    cleanup()
  } finally {
    delete document.documentElement.dataset.platform
    for (const restore of restoreProperties.splice(0).reverse()) restore()
    document.title = originalTitle
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
})

describe('AppFrame', () => {
  it('gives the centre the full width while no plugin occupies the sidebar', () => {
    sidebarOccupied.set(false)
    const { frame, sidebarOwner } = mountFrame()
    expect(tracks(frame)).toEqual([0, 0])
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    expect(sidebarOwner()).toMatchObject({ collapsed: true, drawer: false })
    resize(600)
    expect(tracks(frame)).toEqual([0, 0])
    expect(frame.hasAttribute('data-sidebar-drawer')).toBe(false)
    expect(frame.querySelector('[data-shell-leading]')).toBeNull()
    act(() => { sidebarOccupied.set(true) })
    resize(1920)
    expect(tracks(frame)[0]).toBeGreaterThan(0)
  })

  it('localizes the product title without a configured build title', () => {
    mountFrame()
    expect(document.title).toBe('DSH Local Build')
  })

  it('follows the selected durable Session title', () => {
    vi.stubEnv('DSH_CLIENT_TITLE', 'Product')
    selectedSessionTitle = 'First'
    const { rerenderFrame } = mountFrame()
    expect(document.title).toBe('First — Product')
    selectedSessionTitle = 'Revised'
    rerenderFrame()
    expect(document.title).toBe('Revised — Product')
    selectedSession = undefined
    rerenderFrame()
    expect(document.title).toBe('Product')
  })

  it('renders owner props for the default sidebar and prospective right panel', () => {
    const { frame, rightOwner, sidebarOwner, slotCalls } = mountFrame()
    expect(tracks(frame)).toEqual([280, 0])
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 280, drawer: false, animating: false })
    expect(rightOwner()).toEqual({ width: 864, viewportWidth: 1920, canShow: true })
    expect(slotCalls.find(c => c.key === 'main')).toEqual({ key: 'main', props: {}, options: { entryKey: 'conversation' } })
  })

  it('renders the column and bottom outlets without a current Session', () => {
    selectedSession = undefined
    const { frame, getByTestId } = mountFrame()
    expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe('conversation')
    expect(getByTestId('sidebar-content')).toBeTruthy()
    expect(getByTestId('rightbar-content')).toBeTruthy()
    expect(getByTestId('shell.bottom-content').parentElement?.hasAttribute('data-shell-bottom')).toBe(true)
    expect(tracks(frame)).toEqual([280, 0])
  })

  it('renders both occupants before workspace baselines settle', () => {
    workspacesReady = false
    const { getByTestId } = mountFrame()
    expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe('conversation')
    expect(getByTestId('rightbar-content')).toBeTruthy()
  })

  it('publishes Windows menu clearance only during collapse and sidebar width only to the right column', () => {
    const root = document.documentElement
    root.setAttribute('data-windows-titlebar', '')
    try {
      const { frame, instance, unmount } = mountFrame()
      const right = frame.querySelector<HTMLElement>('[data-rightbar-col]')!
      const width = '--dsh-windows-sidebar-width'
      const collapsed = () => root.hasAttribute('data-windows-sidebar-collapsed')
      expect(frame.style.getPropertyValue(width)).toBe('')
      expect(right.style.getPropertyValue(width)).toBe('280px')
      expect(collapsed()).toBe(false)
      act(() => { instance.actions.toggleSidebar() })
      expect(right.style.getPropertyValue(width)).toBe('0px')
      expect(collapsed()).toBe(true)
      act(() => { instance.actions.toggleSidebar() })
      expect(collapsed()).toBe(false)
      act(() => { instance.actions.toggleSidebar() })
      unmount()
      expect(collapsed()).toBe(false)
    } finally {
      root.removeAttribute('data-windows-titlebar')
    }
  })

  it.each([1920, 390])('keeps Windows caption controls mounted at %ipx with a zero-width collapsed column', (width) => {
    document.documentElement.setAttribute('data-windows-titlebar', '')
    try {
      const { frame, instance, sidebarOwner, getByTestId, queryByTestId } = mountFrame()
      if (width < 1024) resize(width)
      else act(() => { instance.actions.toggleSidebar() })
      expect(tracks(frame)[0]).toBe(0)
      expect(sidebarOwner()).toMatchObject({ collapsed: true, width: 0, drawer: false })
      expect(getByTestId('sidebar-content')).toBeTruthy()
      expect(getByTestId('sidebar-content').closest('[inert]')).toBeNull()
      // The caption row keeps the reopen controls; the darwin-only
      // shell.leading seat must not mount a duplicate set.
      expect(queryByTestId('shell.leading-content')).toBeNull()
    } finally {
      document.documentElement.removeAttribute('data-windows-titlebar')
    }
  })

  it('keeps the closed sidebar mounted at its 56px rail without a handle', () => {
    const { frame, instance, sidebarOwner, getByTestId, queryByTestId } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([56, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 56, drawer: false, animating: true })
    expect(getByTestId('sidebar-content')).toBeTruthy()
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    // The rail keeps the window chrome housed: no shell.leading seat.
    expect(queryByTestId('shell.leading-content')).toBeNull()
    expect(frame.querySelector('[data-shell-leading-band]')).toBeNull()
  })

  it('mounts the shell.leading seat only while the darwin collapse hides the column', () => {
    document.documentElement.dataset.platform = 'darwin'
    const { frame, instance, sidebarOwner, queryByTestId } = mountFrame()
    // The frame declares no window drag of its own: every chrome row owns its
    // run (ui-sidebar, ui-dockkit, ui-conversation, ui-plugin-manager).
    expect(frame.querySelector('[data-shell-leading-band]')).toBeNull()
    expect(queryByTestId('shell.leading-content')).toBeNull()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 0, drawer: false, animating: true })
    expect(frame.querySelector('[data-shell-leading]')).not.toBeNull()
    expect(queryByTestId('shell.leading-content')).toBeTruthy()
    act(() => { instance.actions.toggleSidebar() })
    expect(queryByTestId('shell.leading-content')).toBeNull()
  })

  it('switches only the keyed main outlet when the active panel changes', () => {
    selectedSessionTitle = 'Session title'
    const { instance, frame, slotCalls, getByTestId } = mountFrame()
    const sessionId = selectedSession
    const layoutInfo = instance.getSnapshot().layoutInfo
    for (const panelId of ['panel-a' as MainPanelId, 'panel-b' as MainPanelId, null]) {
      slotCalls.length = 0
      act(() => { instance.actions.selectPanel(panelId) })
      expect(slotCalls).toEqual([{ key: 'main', props: {}, options: { entryKey: panelId ?? 'conversation' } }])
      expect(getByTestId('main-content').getAttribute('data-entry-key')).toBe(panelId ?? 'conversation')
      expect(instance.getSnapshot().panelInfo).toEqual({ activePanelId: panelId })
      expect(instance.getSnapshot().layoutInfo).toBe(layoutInfo)
      expect(tracks(frame)).toEqual([280, 0])
      expect(selectedSession).toBe(sessionId)
      expect(document.title).toBe(panelId === null ? 'Session title — DSH Local Build' : 'DSH Local Build')
    }
  })
})

describe('AppFrame normal width concessions', () => {
  it('centers the sidebar while folded in landscape and restores its width without remounting', () => {
    frameWidth = 951
    const { frame, instance, sidebarOwner, getByTestId, unmount } = mountFrame()
    act(() => { instance.actions.setSidebar(360); instance.actions.toggleSidebar() })
    const sidebar = getByTestId('sidebar-content')
    expect(tracks(frame)[0]).toBe(360)
    fireEvent.transitionEnd(frame, { propertyName: 'grid-template-columns' })
    act(() => { foldedLandscape.set(true) })
    expect(tracks(frame)).toEqual([475.5, 0])
    expect(frame.dataset.animating).toBe('true')
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 475.5, drawer: false, animating: true })
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    expect(getByTestId('sidebar-content')).toBe(sidebar)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(56)
    resize(767)
    expect(frame.dataset.animating).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(sidebarOwner()).toEqual({ collapsed: false, width: 360, drawer: true, animating: true })
    resize(951)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(475.5)
    fireEvent.transitionEnd(frame, { propertyName: 'grid-template-columns' })
    act(() => { foldedLandscape.set(false) })
    expect(tracks(frame)[0]).toBe(360)
    expect(frame.dataset.animating).toBe('true')
    expect(frame.querySelector('[data-side="sidebar"]')).not.toBeNull()
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    unmount()
  })

  it('measures the frame, not the window, before choosing the first-open preference', () => {
    frameWidth = 1000
    const { instance, rightOwner } = mountFrame(1920)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1000)
    expect(rightOwner()).toEqual({ width: 450, viewportWidth: 1000, canShow: true })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(450)
    resize(1920)
    expect(rightOwner().width).toBe(450)
  })

  it('shrinks the right panel to 300px, drops its track, and only then squeezes center', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.setSidebar(420); instance.actions.openRightbar(true, false) })
    resize(1200)
    // The template carries the ratio-clamped preference; the panel (rightOwner
    // width) reports the resolved squeeze.
    expect(tracks(frame)).toEqual([420, 840])
    expect(rightOwner()).toEqual({ width: 380, viewportWidth: 1200, canShow: true })
    resize(1120)
    expect(tracks(frame)).toEqual([420, 784])
    resize(1119)
    expect(tracks(frame)).toEqual([420, 0])
    expect(rightOwner()).toEqual({ width: 0, viewportWidth: 1119, canShow: false })
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    expect(instance.getSnapshot().layoutInfo).toMatchObject({ rightbarShown: true, rightbar: 864 })
    act(() => { instance.actions.closeRightbar() })
    resize(455)
    expect(tracks(frame)).toEqual([0, 0])
    resize(1920)
    expect(tracks(frame)).toEqual([420, 0])
  })

  it('uses the post-collapse left rail to permit a narrow first opening', () => {
    frameWidth = 800
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(rightOwner()).toEqual({ width: 344, viewportWidth: 800, canShow: true })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([56, 360])
    expect(instance.getSnapshot().layoutInfo).toMatchObject({ narrowExpanded: false, rightbar: 360 })
    expect(rightOwner().canShow).toBe(true)
  })

  it.each([[768, 312, true], [767, 345, true], [700, 300, true], [699, 0, false]] as const)('reports eligibility at %ipx', (width, rightbar, canShow) => {
    frameWidth = width
    const { instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(rightOwner()).toEqual({ width: rightbar, viewportWidth: width, canShow })
  })

  it('does not anticipate another left collapse after the right panel is already shown', () => {
    frameWidth = 800
    const { instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false); instance.actions.toggleSidebar() })
    expect(rightOwner().canShow).toBe(false)
  })

  it('auto-collapses only below 1024px and preserves the wide sidebar preference', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.setSidebar(400) })
    resize(1024)
    expect(tracks(frame)[0]).toBe(400)
    resize(1023)
    expect(tracks(frame)[0]).toBe(56)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(400)
    resize(980)
    expect(tracks(frame)[0]).toBe(400)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(56)
    resize(1920)
    expect(tracks(frame)[0]).toBe(400)
  })

  it('re-expands a wide-closed sidebar at the default width while narrow', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    resize(980)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)[0]).toBe(280)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(0)
  })
})

describe('AppFrame right panel presentation', () => {
  it('releases the fullscreen track with the instant marker while clearing fullscreen', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.closeRightbar() })
    expect(frame.dataset.rightbarInstant).toBe('true')
  })

  it('marks restoration instant without suppressing the following normal close', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    expect(frame.dataset.rightbarInstant).toBeUndefined()
  })

  it('marks an instant report, including the narrow sidebar collapse it causes, and unmarks the next ordinary report', () => {
    const { frame, instance } = mountFrame()
    resize(1000)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([280, 0])
    act(() => { instance.actions.openRightbar(true, false, true) })
    expect(tracks(frame)).toEqual([56, 450])
    expect(frame.dataset.sidebarCollapsed).toBe('true')
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => { instance.actions.closeRightbar(true) })
    expect(tracks(frame)).toEqual([56, 0])
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => { instance.actions.openRightbar(true, false) })
    expect(frame.dataset.rightbarInstant).toBeUndefined()
  })

  it('grants no track to an instant report whose panel does not fit, through the occupant\'s close that follows', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.setSidebar(420) })
    // 1100 - 420 leaves 280px beside the centre's protected 400px: less than the panel's 300px floor.
    resize(1100)
    expect(rightOwner()).toMatchObject({ width: 0, canShow: false })
    act(() => { instance.actions.openRightbar(true, false, true) })
    expect(tracks(frame)).toEqual([420, 0])
    expect(rightOwner()).toMatchObject({ width: 0, canShow: false })
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    // The occupant closes a panel that cannot show; no column moved, so nothing eases.
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([420, 0])
  })

  it.each(['setSidebar', 'toggleSidebar', 'setRightbar', 'viewport', 'open'] as const)('reenables normal transitions after %s', (action) => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true); instance.actions.closeRightbar() })
    expect(frame.dataset.rightbarInstant).toBe('true')
    act(() => {
      if (action === 'viewport') resize(1800)
      else if (action === 'open') instance.actions.openRightbar(true, false)
      else if (action === 'toggleSidebar') instance.actions.toggleSidebar()
      else instance.actions[action](350)
    })
    expect(frame.dataset.rightbarInstant).toBeUndefined()
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('eases tracks only across a discrete toggle, never for viewport updates', () => {
    const { frame, instance } = mountFrame()
    expect(frame.dataset.animating).toBeUndefined()
    // Window-driven track updates follow the frame edge instantly.
    resize(1600)
    expect(frame.dataset.animating).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.animating).toBe('true')
    // Foreign transition ends (e.g. the handle's left) do not settle it...
    act(() => {
      frame.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'left' }))
    })
    expect(frame.dataset.animating).toBe('true')
    // ...the track transition's own end does.
    act(() => {
      frame.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName: 'grid-template-columns' }))
    })
    expect(frame.dataset.animating).toBeUndefined()
  })

  it('lands the responsive auto-collapse instantly, keeping user toggles eased', () => {
    const { frame, instance } = mountFrame()
    // Shrinking across the breakpoint flips the collapse in the same update as
    // the viewport change: no easing, the tracks land with the window edge.
    resize(900)
    expect(frame.dataset.sidebarCollapsed).toBe('true')
    expect(frame.dataset.animating).toBeUndefined()
    // A user toggle at the now-stable viewport still eases.
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.animating).toBe('true')
  })

  it('skips drawer entry motion from a collapsed rail while retaining explicit toggle motion', () => {
    const { frame, instance } = mountFrame()
    resize(768)
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    resize(767)
    expect(frame.dataset.sidebarInstant).toBe('true')
    resize(766)
    expect(frame.dataset.sidebarInstant).toBe('true')
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.dataset.sidebarInstant).toBeUndefined()
    resize(768)
    resize(767)
    expect(frame.dataset.sidebarInstant).toBe('true')
  })

  it('retains drawer entry motion when resizing an expanded sidebar', () => {
    const { frame } = mountFrame()
    resize(767)
    expect(frame.dataset.sidebarCollapsed).toBe('true')
    expect(frame.dataset.sidebarInstant).toBeUndefined()
  })

  it('animates the rightbar track flip and settles by timeout without a transition end', () => {
    vi.useFakeTimers()
    try {
      const { frame, instance } = mountFrame()
      act(() => { instance.actions.openRightbar(true, false) })
      expect(frame.dataset.animating).toBe('true')
      // Covered or reduced-motion frames fire no transitionend; the timeout settles.
      act(() => { vi.advanceTimersByTime(600) })
      expect(frame.dataset.animating).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps fullscreen suppression independent from resetting the instant marker', () => {
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.openRightbar(true, true) })
    act(() => { instance.actions.setSidebar(350) })
    expect(frame.dataset.rightbarInstant).toBeUndefined()
    expect(frame.dataset.rightbarFullscreen).toBe('true')
  })

  it('preserves normal tracks through fullscreen and hides the outer resize handle', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(handleFor(frame, 'rightbar').style.left).toBe('1056px')
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(rightOwner().width).toBe(864)
    expect(frame.dataset.rightbarFullscreen).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(handleFor(frame, 'rightbar').style.left).toBe('1056px')
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    act(() => { instance.actions.closeRightbar() })
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('inserts a fullscreen track and its transition-suppression marker in the same render', () => {
    const { frame, instance } = mountFrame()
    expect(tracks(frame)).toEqual([280, 0])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
    act(() => { instance.actions.openRightbar(true, true) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBe('true')
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
    act(() => { instance.actions.openRightbar(true, false) })
    expect(tracks(frame)).toEqual([280, 864])
    expect(frame.dataset.rightbarFullscreen).toBeUndefined()
  })

  it('retains fullscreen without a track when normal columns cannot fit', () => {
    frameWidth = 699
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(false, true) })
    expect(tracks(frame)).toEqual([0, 0])
    expect(rightOwner()).toEqual({ width: 0, viewportWidth: 699, canShow: false })
    expect(instance.getSnapshot().layoutInfo.rightbarShown).toBe(true)
    expect(frame.querySelector('[data-side="rightbar"]')).toBeNull()
  })

  it('keeps resolved panel width independent of the requested track', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(false, false) })
    resize(1100)
    expect(tracks(frame)).toEqual([280, 0])
    expect(rightOwner().width).toBe(420)
    drag(handleFor(frame, 'rightbar'), 680, 690)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(410)
    expect(rightOwner().width).toBe(410)
    expect(tracks(frame)[1]).toBe(0)
  })
})

describe('AppFrame pointer resizing', () => {
  it('updates columns during the gesture and freezes the drag-start width', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    expect(frame.dataset.dragging).toBe('true')
    pointer(handle, 'pointermove', 320)
    pointer(handle, 'pointermove', 340)
    expect(animationFrames.size).toBe(1)
    act(flushFrames)
    expect(tracks(frame)[0]).toBe(340)
    pointer(handle, 'pointermove', 360)
    act(flushFrames)
    expect(tracks(frame)[0]).toBe(360)
    pointer(handle, 'pointerup', 360)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    expect(frame.dataset.dragging).toBeUndefined()
    expect(handle.hasPointerCapture(1)).toBe(false)
  })

  it('tells the sidebar its width eases with the tracks only outside a drag', () => {
    const { frame, instance, sidebarOwner } = mountFrame()
    expect(sidebarOwner().animating).toBe(false)
    act(() => { instance.actions.toggleSidebar() })
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.hasAttribute('data-animating')).toBe(true)
    expect(sidebarOwner().animating).toBe(true)
    pointer(handleFor(frame, 'sidebar'), 'pointerdown', 280)
    expect(frame.hasAttribute('data-animating')).toBe(true)
    expect(sidebarOwner().animating).toBe(false)
  })

  it('starts a conceded right drag at its actual width, shared by panel and track', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    resize(1100)
    const handle = handleFor(frame, 'rightbar')
    expect(rightOwner().width).toBe(420)
    expect(tracks(frame)[1]).toBe(770)
    expect(handle.style.left).toBe('680px')
    drag(handle, 680, 690)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(410)
    expect(rightOwner().width).toBe(410)
    expect(tracks(frame)[1]).toBe(410)
    expect(handle.style.left).toBe('690px')
  })

  it('keeps a conceded right preference on a press without travel', () => {
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    resize(1100)
    const handle = handleFor(frame, 'rightbar')
    pointer(handle, 'pointerdown', 680)
    pointer(handle, 'pointermove', 680)
    act(flushFrames)
    pointer(handle, 'pointerup', 680)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(864)
    expect(rightOwner().width).toBe(420)
    pointer(handle, 'pointerdown', 680)
    pointer(handle, 'pointermove', 700)
    pointer(handle, 'pointerup', 680)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(420)
  })

  it('widens to the 70% limit and shrinks to 300px through pointer input', () => {
    frameWidth = 3000
    const { frame, instance, rightOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar(); instance.actions.openRightbar(true, false) })
    drag(handleFor(frame, 'rightbar'), 1650, 0)
    expect(rightOwner().width).toBe(2100)
    expect(tracks(frame)[1]).toBe(2100)
    drag(handleFor(frame, 'rightbar'), 900, 3000)
    expect(rightOwner().width).toBe(300)
    expect(tracks(frame)[1]).toBe(300)
  })

  it('commits the pointerup coordinate and cancels its pending animation frame', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointermove', 320)
    pointer(handle, 'pointerup', 360)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
    expect(animationFrames.size).toBe(0)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(360)
  })

  it('ignores uncaptured motion, secondary buttons, and a second pointer', () => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointermove', 500, 9)
    pointer(handle, 'pointerup', 500, 9)
    pointer(handle, 'pointercancel', 500, 9)
    pointer(handle, 'pointerdown', 500, 9, 2)
    expect(frame.dataset.dragging).toBeUndefined()
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointerdown', 500, 9)
    pointer(handle, 'pointermove', 500, 9)
    pointer(handle, 'pointerup', 500, 9)
    expect(animationFrames.size).toBe(0)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(280)
    pointer(handle, 'pointerup', 300)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(300)
  })

  it.each(['pointercancel', 'lostpointercapture'])('ends %s without committing queued motion', (event) => {
    const { frame, instance } = mountFrame()
    const handle = handleFor(frame, 'sidebar')
    pointer(handle, 'pointerdown', 280)
    pointer(handle, 'pointermove', 340)
    if (event === 'lostpointercapture') handle.releasePointerCapture(1)
    pointer(handle, event, 340)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.sidebar).toBe(280)
    expect(animationFrames.size).toBe(0)
    expect(frame.dataset.dragging).toBeUndefined()
    expect(handle.hasPointerCapture(1)).toBe(false)
  })

  it.each(['fullscreen', 'close', 'unmount'])('cancels a pending drag on %s', (change) => {
    const { frame, instance, unmount } = mountFrame()
    act(() => { instance.actions.openRightbar(true, false) })
    const handle = handleFor(frame, 'rightbar')
    pointer(handle, 'pointerdown', 1056)
    pointer(handle, 'pointermove', 1000)
    act(() => {
      if (change === 'fullscreen') instance.actions.openRightbar(true, true)
      else if (change === 'close') instance.actions.closeRightbar()
      else unmount()
    })
    const settled = instance.getSnapshot()
    act(flushFrames)
    expect(instance.getSnapshot()).toBe(settled)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBe(864)
    expect(animationFrames.size).toBe(0)
    expect(handle.hasPointerCapture(1)).toBe(false)
    if (change !== 'unmount') expect(frame.dataset.dragging).toBeUndefined()
  })
})

describe('AppFrame frame measurement lifecycle', () => {
  it('coalesces observer reports and publishes the latest frame measurement', () => {
    const { instance, rightOwner } = mountFrame()
    const observer = observers.at(-1)!
    act(() => {
      frameWidth = 900
      observer.fire()
      frameWidth = 1200
      observer.fire()
    })
    expect(animationFrames.size).toBe(1)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    act(flushFrames)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1200)
    expect(rightOwner().viewportWidth).toBe(1200)
    expect(instance.getSnapshot().layoutInfo.rightbar).toBeNull()
  })

  it('retains the last positive measurement while the frame is hidden', () => {
    const { instance, rightOwner } = mountFrame()
    resize(0)
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    expect(rightOwner().viewportWidth).toBe(1920)
  })

  it('disconnects the observer and prevents queued or late reports after unmount', () => {
    const { instance, unmount } = mountFrame()
    const observer = observers.at(-1)!
    frameWidth = 800
    act(() => { observer.fire() })
    expect(animationFrames.size).toBe(1)
    unmount()
    expect(observer.disconnected).toBe(true)
    expect(animationFrames.size).toBe(0)
    act(() => { observer.fire(); flushFrames() })
    expect(instance.getSnapshot().layoutInfo.viewportWidth).toBe(1920)
    expect(animationFrames.size).toBe(0)
  })
})

describe('sidebar drawer', () => {
  it('cancels an unfinished drawer toggle animation at the rail breakpoint', () => {
    frameWidth = 390
    const { frame, instance } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    expect(frame.hasAttribute('data-animating')).toBe(true)
    resize(768)
    expect(frame.hasAttribute('data-animating')).toBe(false)
  })

  it('keeps the main content at full width while opening and closing the retained drawer', () => {
    frameWidth = 390
    const { frame, instance, sidebarOwner, getByTestId } = mountFrame()
    const sidebar = getByTestId('sidebar-content')
    const main = getByTestId('main-content')
    const leading = getByTestId('shell.leading-content')
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 280, drawer: true, animating: false })
    expect(sidebar.parentElement?.hasAttribute('inert')).toBe(true)
    const mask = frame.querySelector('[data-sidebar-mask]')
    expect(mask).not.toBeNull()
    fireEvent.click(mask!)
    expect(sidebarOwner().collapsed).toBe(true)
    act(() => { instance.actions.toggleSidebar() })
    expect(tracks(frame)).toEqual([0, 0])
    expect(sidebarOwner().collapsed).toBe(false)
    expect(sidebar.parentElement?.hasAttribute('inert')).toBe(false)
    expect(main.closest('[inert]')).not.toBeNull()
    expect(leading.closest('[inert]')).not.toBeNull()
    expect(frame.querySelector('[data-side="sidebar"]')).toBeNull()
    fireEvent.click(frame.querySelector('[aria-hidden="true"]')!)
    expect(sidebarOwner().collapsed).toBe(true)
    expect(main.closest('[inert]')).toBeNull()
    expect(getByTestId('sidebar-content')).toBe(sidebar)
    expect(getByTestId('main-content')).toBe(main)
    expect(getByTestId('shell.leading-content')).toBe(leading)
    expect(frame.querySelector('[data-sidebar-mask]')).toBe(mask)
  })

  it('closes the drawer on navigation and restores the rail at 768px', () => {
    frameWidth = 767
    const { frame, instance, sidebarOwner } = mountFrame()
    act(() => { instance.actions.toggleSidebar() })
    act(() => { instance.actions.selectPanel('plugins' as MainPanelId) })
    expect(sidebarOwner().collapsed).toBe(true)
    act(() => { instance.actions.toggleSidebar() })
    resize(768)
    expect(sidebarOwner()).toEqual({ collapsed: true, width: 56, drawer: false, animating: false })
    expect(tracks(frame)).toEqual([56, 0])
    resize(767)
    expect(sidebarOwner().collapsed).toBe(true)
    expect(tracks(frame)).toEqual([0, 0])
  })
})

it('M2-02 keeps a single draft across all six Alca destinations and back', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  mountFrame(1280, key => key === 'main' ? <textarea aria-label="Muse draft" /> : null)
  const draft = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Muse draft"]')!
  fireEvent.change(draft, { target: { value: '只改第二页，保留标题' } })
  for (const name of ['资料索引', '暂存作品', '作品库', '运营日历', '任务', '创作台']) {
    const destination = Array.from(document.querySelectorAll('nav button')).find(b => b.textContent === name)
    expect(destination, name).toBeDefined()
    fireEvent.click(destination!)
    expect(document.querySelectorAll('nav [aria-current="page"]')).toHaveLength(1)
    expect(destination!.getAttribute('aria-current')).toBe('page')
    expect(document.querySelectorAll('textarea[aria-label="Muse draft"]')).toHaveLength(1)
    expect(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Muse draft"]')).toBe(draft)
    expect(draft.value).toBe('只改第二页，保留标题')
    expect(document.body.textContent).not.toContain('已发布')
  }
})

it('M5.2 shows history while keeping the draft and selected page, even after stale native panel requests', () => {
  vi.stubGlobal('mediaDeskPreview', true)

  // jsdom has no native dialog top layer. Only patch the two DOM methods,
  // restoring their original descriptors after the real extension UI unmounts.
  replaceProperty(HTMLDialogElement.prototype, 'showModal', function (this: HTMLDialogElement) { this.open = true })
  replaceProperty(HTMLDialogElement.prototype, 'close', function (this: HTMLDialogElement) { this.open = false })
  const { instance, getByRole, getByLabelText, slotCalls, sidebarOwner } = mountFrame(1280,
    (key, _owner, options) => key === 'main' && options?.entryKey === 'conversation' ? <textarea aria-label="Muse input" /> : null)
  const input = getByLabelText('Muse input')
  fireEvent.change(input, { target: { value: '保留我的题目' } })
  fireEvent.click(getByRole('button', { name: '第 2 页' }))
  act(() => { window.dispatchEvent(new CustomEvent('mediadesk:history')) })
  expect(sidebarOwner()).toMatchObject({ collapsed: false, workId: 'sample-0' })
  expect(getByRole('region', { name: '创作台' })).toBeDefined()
  expect(getByLabelText('Muse input')).toBe(input)
  act(() => { window.dispatchEvent(new CustomEvent('mediadesk:conversation')) })
  expect(sidebarOwner().collapsed).toBe(true)
  act(() => { instance.actions.selectPanel('plugins' as MainPanelId) })
  expect(instance.getSnapshot().panelInfo.activePanelId).toBeNull()
  expect(slotCalls.some(call => call.key === 'rightbar')).toBe(true)
  expect(slotCalls.some(call => call.key === 'shell.leading')).toBe(false)
  expect(getByRole('dialog', { name: '扩展中心' }).hasAttribute('open')).toBe(true)
  fireEvent.click(getByRole('button', { name: '关闭扩展中心' }))
  fireEvent.click(getByRole('button', { name: '作品库' }))
  fireEvent.click(getByRole('button', { name: '创作台' }))
  expect(getByRole('button', { name: '第 2 页' }).getAttribute('aria-pressed')).toBe('true')
  expect((getByLabelText('Muse input') as HTMLTextAreaElement).value).toBe('保留我的题目')
})

it('S2 refuses an empty caption and retains the local edit while navigating before save', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const { getByRole, getByLabelText, getByText } = mountFrame(1280,
    key => key === 'main' ? <textarea aria-label="Muse input" /> : null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  const original = getByLabelText('正文')
  expect(getByLabelText('标题')).toBeDefined()
  expect(getByLabelText('话题')).toBeDefined()
  expect(document.body.textContent).not.toContain('编辑文案')
  expect(localStorage.getItem('mediadesk.local-drafts.v1')).toBeNull()
  original.focus()
  fireEvent.change(getByLabelText('正文'), { target: { value: '   ' } })
  expect(document.activeElement).toBe(original)
  expect(getByLabelText('正文')).toBe(original)
  click('保存版本')
  expect(getByRole('alert').textContent).toContain('正文')
  fireEvent.change(getByLabelText('正文'), { target: { value: '手写配文甲' } })
  click('资料索引')
  click('创作台')
  expect((getByLabelText('正文') as HTMLTextAreaElement).value).toBe('手写配文甲')
  click('保存版本')
  expect(getByText('手写配文甲')).toBeDefined()
  click('X 英文')
  expect(document.body.textContent).not.toContain('手写配文甲')
  click('小红书')
  expect(getByText('手写配文甲')).toBeDefined()
  click('版本 2')
  click('恢复版本 1')
  expect(document.body.textContent).not.toContain('手写配文甲')
  expect(getByRole('button', { name: '版本 3' })).toBeDefined()
  localStorage.clear()
})

it('S4 keeps the original document in the editor across navigation and a failed export', async () => {
  vi.stubGlobal('mediaDeskPreview', true)
  vi.stubGlobal('mediaDeskMedia', async () => ({ ok: false, error: '空间不足' }))
  const { getByRole, getByLabelText, findByRole, findByText } = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  click('资料索引')
  const sample = new File(['文字'], '笔记.md', { type: 'text/markdown' })
  Object.defineProperty(sample, 'arrayBuffer', { value: async () => new TextEncoder().encode('文字').buffer })
  fireEvent.change(getByLabelText('选择本地素材'), { target: { files: [sample] } })
  const text = await findByRole('textbox', { name: '文档内容' })
  fireEvent.change(text, { target: { value: '留住草稿' } })
  click('作品库')
  click('资料索引')
  expect((getByLabelText('文档内容') as HTMLTextAreaElement).value).toBe('留住草稿')
  click('导出副本')
  expect(await findByText('空间不足')).toBeDefined()
  expect((getByLabelText('文档内容') as HTMLTextAreaElement).value).toBe('留住草稿')
})

it('S5 freezes a saved platform revision, excludes sample media, and rejects stale edits', async () => {
  vi.stubGlobal('mediaDeskPreview', true)
  const invoke = vi.fn(async () => ({ kind: 'handover', message: '请在官网确认' }))
  vi.stubGlobal('mediaDeskPlatforms', invoke)
  localStorage.clear()
  const { getByRole, getByText, findByText } = mountFrame(1280, () => null)
  const action = (name: string) => getByRole('button', { name }) as HTMLButtonElement
  const click = (name: string) => fireEvent.click(action(name))
  click('X 英文')
  click('发布准备')
  expect(action('打开并填稿').disabled).toBe(false)
  expect(invoke).not.toHaveBeenCalled()
  click('返回文案')
  expect(document.body.textContent).not.toContain('审阅')
  click('发布准备')
  click('打开并填稿')
  expect(await findByText('请在官网确认')).toBeDefined()
  expect(invoke).toHaveBeenCalledWith(expect.objectContaining({
    op: 'compose', platform: 'x', version: 1, files: [], body: expect.stringContaining('zoom') as unknown,
  }))
  expect(document.body.textContent).not.toContain('已发布')
  const key = 'mediadesk.shelf.v1'
  localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), stamp: 'newer' }))
  click('打开并填稿')
  expect(getByText(/作品已更新/)).toBeDefined()
  expect(invoke).toHaveBeenCalledTimes(1)
  localStorage.clear()
})

it('M11 keeps old saved versions usable without a review queue, extra revision or implicit handoff', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  const bridge = vi.fn()
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  localStorage.clear()
  const shelf = readShelf()
  latest(shelf.works[0]!).reviewed = true
  const saved = persist(shelf, shelf)
  const { getByRole, queryByRole } = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  click('发布准备')
  expect(document.body.textContent).not.toContain('审阅')
  expect((getByRole('button', { name: '打开并填稿' }) as HTMLButtonElement).disabled).toBe(true)
  click('返回文案')
  expect(readShelf()).toEqual(saved)
  click('作品库')
  expect(queryByRole('combobox', { name: '按审阅状态筛选' })).toBeNull()
  expect(document.body.textContent).not.toContain('审阅')
  click('任务')
  expect(document.body.textContent).not.toContain('审阅')
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'compose' }))
  localStorage.clear()
})

it('M11 saves and prepares a single local revision, preserving an incomplete or conflicting edit', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  const bridge = vi.fn()
  vi.stubGlobal('mediaDeskPlatforms', bridge)
  localStorage.clear()
  const { getByRole, getByLabelText, queryByRole, getByText } = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  const fill = (name: string, value: string) => fireEvent.change(getByLabelText(name), { target: { value } })
  click('＋ 新建')
  fill('标题', '拍一朵花')
  click('保存并准备')
  expect(getByText('请填写标题和正文')).toBeDefined()
  expect((getByLabelText('标题') as HTMLTextAreaElement).value).toBe('拍一朵花')
  fill('正文', '等风停下来。')
  click('保存并准备')
  expect(getByRole('region', { name: '发布准备' })).toBeDefined()
  const saved = readShelf()
  expect(saved.works[0]?.revisions).toMatchObject([{ version: 1, body: '等风停下来。' }])
  click('返回文案')
  fill('正文', '先找逆光。')
  const newer = persist(saved, saved)
  click('保存并准备')
  expect(queryByRole('region', { name: '发布准备' })).toBeNull()
  expect((getByLabelText('正文') as HTMLTextAreaElement).value).toBe('先找逆光。')
  expect(readJournal(localStorage).entries.some(item => item.body === '先找逆光。')).toBe(true)
  expect(readShelf()).toEqual(newer)
  expect(bridge).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'compose' }))
  localStorage.clear()
})

it('S9 scopes variants to one work and keeps a cancelled derivative out of the shelf', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const { getByRole, getByLabelText, getByText } = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  const fill = (name: string, value: string) => fireEvent.change(getByLabelText(name), { target: { value } })
  click('＋ 新建')
  fill('标题', '清晨的街道')
  fill('正文', '七点的光')
  click('保存版本')
  expect(document.body.textContent).not.toContain('审阅')
  click('X 英文')
  expect((getByLabelText('正文') as HTMLTextAreaElement).value).toBe('七点的光')
  click('取消')
  expect(getByText('七点的光')).toBeDefined()
  expect((JSON.parse(localStorage.getItem('mediadesk.shelf.v1') ?? '{}') as { works: unknown[] }).works).toHaveLength(4)
  click('X 英文')
  fill('正文', 'The light at seven')
  click('保存版本')
  expect(getByRole('button', { name: '发布准备' })).toBeDefined()
  click('小红书')
  expect(getByText('七点的光')).toBeDefined()
  expect(getByRole('button', { name: '发布准备' })).toBeDefined()
  click('X 英文')
  expect((getByLabelText('正文') as HTMLTextAreaElement).value).toBe('The light at seven')
  expect(document.body.textContent).not.toContain('读者预览')
  expect((JSON.parse(localStorage.getItem('mediadesk.shelf.v1') ?? '{}') as { works: unknown[] }).works).toHaveLength(5)
  localStorage.clear()
})

it('S9 reflects English sample length and keeps the source page when returning', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const { getByRole, queryByRole } = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(getByRole('button', { name }))
  click('第 5 页')
  click('X 英文')
  expect(queryByRole('button', { name: '第 5 页' })).toBeNull()
  click('第 4 页')
  click('小红书')
  expect(getByRole('button', { name: '第 5 页' }).getAttribute('aria-pressed')).toBe('true')
  localStorage.clear()
})

it('keeps the three editable fields, draft image order and selected page across a restart and saves one version', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  vi.stubGlobal('mediaDeskMedia', () => new Promise(() => {}))
  localStorage.clear()
  const start = readShelf()
  const media = Array.from({ length: 8 }, (_, index) => 'MediaDesk-01234567-1234-1234-1234-01234567890' + String(index) + '.png')
  const before = { title: '江畔', body: '清晨', tags: '#散步', media, version: 1, reviewed: true }
  persist(start, selectWork(start, { id: 'test-post', channel: '小红书', revisions: [before] }))
  const first = mountFrame(1280)
  const input = (label: string, value: string) => {
    const field = first.getByRole('textbox', { name: label })
    field.focus()
    fireEvent.change(field, { target: { value } })
    expect(document.activeElement).toBe(field)
  }
  expect(readJournal(localStorage).entries).toHaveLength(0)
  input('标题', '江畔漫步')
  input('正文', '清晨有雾。')
  input('话题', '#散步 #晨雾')
  fireEvent.click(first.getByRole('button', { name: '第 8 张配图' }))
  fireEvent.click(first.getByRole('button', { name: '前移' }))
  expect(latest(readShelf().works[0]!)).toEqual(before)
  first.unmount()
  const next = mountFrame(850)
  const reordered = [...media.slice(0, 6), media[7], media[6]]
  expect(next.getByDisplayValue('江畔漫步')).toBeTruthy()
  expect(next.getByDisplayValue('清晨有雾。')).toBeTruthy()
  expect(next.getByDisplayValue('#散步 #晨雾')).toBeTruthy()
  expect(next.getByRole('button', { name: '第 7 张配图' }).getAttribute('aria-pressed')).toBe('true')
  expect(readJournal(localStorage).entries[0]!.media).toEqual(reordered)
  fireEvent.keyDown(next.getByLabelText('正文'), { key: 's', metaKey: true })
  expect(readJournal(localStorage).active).toBeNull()
  expect(readShelf().works[0]!.revisions).toEqual([
    { title: '江畔漫步', body: '清晨有雾。', tags: '#散步 #晨雾', media: reordered, version: 2, reviewed: false }, before,
  ])
  next.unmount()
  const reopened = mountFrame(1280)
  expect(reopened.getByDisplayValue('江畔漫步')).toBeTruthy()
  fireEvent.change(reopened.getByLabelText('正文'), { target: { value: '未保存' } })
  fireEvent.click(reopened.getByRole('button', { name: '取消' }))
  expect(reopened.getByDisplayValue('清晨有雾。')).toBeTruthy()
  expect(readShelf().works[0]!.revisions).toHaveLength(2)
  localStorage.clear()
})

it('reviews manual images beside the chat, keeps the manuscript on cancel and drops a pending import on session change', async () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  replaceProperty(URL, 'createObjectURL', () => 'blob:test')
  replaceProperty(URL, 'revokeObjectURL', () => {})
  const write = vi.fn(async () => ({ ok: true, files: [] }))
  vi.stubGlobal('mediaDeskMedia', write)
  const app = mountFrame(1280, key => key === 'main' ? <textarea aria-label="Muse draft" /> : null)
  const draft = app.getByLabelText('正文')
  fireEvent.change(draft, { target: { value: '准备配图' } })
  const original = readJournal(localStorage)
  const addImage = () => fireEvent.change(app.getByLabelText('选择配图或图文包'), { target: { files: [new File(['a'], 'a.png')] } })
  addImage()
  const region = app.getByRole('region', { name: '核对配图' })
  expect(document.activeElement).toBe(region)
  expect(app.getByRole('region', { name: '创作台' }).contains(region)).toBe(true)
  expect(app.getByRole('textbox', { name: 'Muse draft' })).toBeTruthy()
  expect(app.queryByRole('dialog')).toBeNull()
  await app.findByRole('button', { name: /确认加入.*1 张/ })
  fireEvent.click(app.getByRole('button', { name: '取消' }))
  expect(app.getByDisplayValue('准备配图')).toBe(draft)
  addImage()
  await app.findByRole('button', { name: /确认加入.*1 张/ })
  selectedSession = 'another' as SessionId
  app.rerenderFrame()
  expect(app.queryByRole('region', { name: '核对配图' })).toBeNull()
  expect(readJournal(localStorage)).toEqual(original)
  expect(write.mock.calls).not.toContainEqual([expect.objectContaining({ op:'image' })])
  localStorage.clear()
})

it('resumes the author’s temporary copy after cancelling an imported draft without overwriting either post', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  function Import() {
    const studio = useContext(CreatorContext)
    return <button type="button" onClick={() => {
      studio?.fromDocument?.({ title: '随笔', body: '导入稿', tags: '#晨雾' })
    }}>导入文稿</button>
  }
  const view = mountFrame(1280, key => key === 'main' ? <Import /> : null)
  const original = readShelf()
  fireEvent.change(view.getByLabelText('正文'), { target: { value: '手动改稿' } })
  const before = readJournal(localStorage)
  fireEvent.click(view.getByRole('button', { name: '导入文稿' }))
  expect(view.getByDisplayValue('导入稿')).toBeTruthy()
  expect(readJournal(localStorage).entries).toHaveLength(2)
  expect(readJournal(localStorage).entries[0]).toEqual(before.entries[0])
  fireEvent.click(view.getByRole('button', { name: '取消' }))
  expect(view.getByDisplayValue('手动改稿')).toBeTruthy()
  expect(readJournal(localStorage).active).toEqual(before.active)
  expect(readShelf()).toEqual(original)
  localStorage.clear()
})

it('retries the unsaved text when selecting another page after a storage failure', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const view = mountFrame(1280)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw Error('full') })
  fireEvent.change(view.getByLabelText('正文'), { target: { value: '留住未写入的正文' } })
  expect(view.getByRole('alert').textContent).toContain('暂存失败')
  fireEvent.click(view.getByRole('button', { name: '第 2 页' }))
  expect(readJournal(localStorage).entries[0]?.body).toBe('留住未写入的正文')
  expect(view.queryByRole('alert')).toBeNull()
  localStorage.clear()
})

describe('new project first draft', () => {
  const copy = { channel: '小红书', title: '谁在操作？', body: '给读者的导语', tags: '#科普' }
  const cards = ['封面\n第一页', '分工\n第二页', '提问\n第三页']
  const media = cards.map((_, i) => 'MediaDesk-01234567-1234-1234-1234-01234567890' + i + '.png')
  beforeEach(async () => {
    localStorage.clear()
    vi.stubGlobal('mediaDeskPreview', true)
    vi.stubGlobal('mediaDeskMedia', () => new Promise(() => {}))
    const { File } = await import('node:buffer')
    vi.stubGlobal('File', File)
    vi.spyOn(await import('../src/client/render-card.ts'), 'renderCard').mockImplementation(async (_, index) =>
      new globalThis.File([Uint8Array.of(index + 1)], 'card.png'))
  })
  afterEach(() => { localStorage.clear() })

  function open(seed: object | undefined, save = async (index: number) => ({ ok: true, file: media[index] })) {
    const project = vi.fn(async (request: { op: string; index: number }) => {
      if (request.op === 'initialDraft') return seed
      if (request.op === 'seedImage') return save(request.index)
      return { ok: false }
    })
    vi.stubGlobal('mediaDeskProjects', project)
    const view = mountFrame(1280)
    const done = () => waitFor(() => { expect(project).toHaveBeenCalledWith(expect.objectContaining({ op: 'mounted' })) })
    return { view, project, done }
  }

  it('acknowledges an empty project without waiting for a conversation or a timer', async () => {
    selectedSession = undefined
    const { view, project } = open(undefined)
    await act(async () => { await Promise.resolve() })
    expect(project).toHaveBeenCalledWith({ op: 'mounted', imported: false, media: [] })
    selectedSession = 'arrived' as SessionId
    view.rerenderFrame()
    expect(project.mock.calls.filter(([r]) => r.op === 'mounted')).toHaveLength(1)
  })

  it('imports the first draft only once when the first conversation arrives mid-render', async () => {
    selectedSession = undefined
    const first = Promise.withResolvers<boolean>()
    const { view, project, done } = open({ ...copy, cards }, async (index) => {
      if (!index) await first.promise
      return { ok: true, file: media[index] }
    })
    await act(async () => { await Promise.resolve() })
    expect(project).toHaveBeenCalledWith(expect.objectContaining({ op: 'seedImage', index: 0 }))
    selectedSession = 'arrived' as SessionId
    view.rerenderFrame()
    await act(async () => { first.resolve(true); await first.promise })
    await done()
    expect(readJournal(localStorage).entries).toEqual([expect.objectContaining({ ...copy, media })])
    expect(project.mock.calls.filter(([r]) => r.op === 'initialDraft')).toHaveLength(1)
  })

  it('attaches only ordered destination copies, then acknowledges the persisted draft', async () => {
    const { view, project, done } = open({ ...copy, cards })
    await done()
    expect(readJournal(localStorage).entries).toEqual([expect.objectContaining({ ...copy, media })])
    expect(project.mock.calls.filter(([r]) => r.op === 'seedImage')).toEqual(cards.map((_, index) =>
      [{ op: 'seedImage', index, bytes: Uint8Array.of(index + 1) }]))
    expect(project).toHaveBeenCalledWith({ op: 'mounted', imported: true, media })
    expect(view.getByDisplayValue(copy.body)).toBeTruthy()
    expect(view.getByRole('button', { name: '第 3 张配图' })).toBeTruthy()
  })

  it('does not claim a partial or text-only draft on failure', async () => {
    const { project, done } = open({ ...copy, cards }, async index => ({ ok: index !== 1, file: media[index] }))
    await done()
    expect(readJournal(localStorage).entries).toEqual([])
    expect(project.mock.calls.filter(([r]) => r.op === 'seedImage')).toHaveLength(2)
    expect(project).toHaveBeenCalledWith(expect.objectContaining({ op: 'mounted', imported: false }))
  })

  it.each(['switch', 'edit', 'unmount'])('stops the in-flight batch after %s', async (event) => {
    const pending = Promise.withResolvers<{ ok: boolean; file: string | undefined }>()
    const { view, project, done } = open({ ...copy, cards }, () => pending.promise)
    await waitFor(() => { expect(project).toHaveBeenCalledWith(expect.objectContaining({ op: 'seedImage' })) })
    if (event === 'switch') {
      selectedSession = 'second' as SessionId
      view.rerenderFrame()
    } else if (event === 'edit') {
      fireEvent.change(view.getByLabelText('正文'), { target: { value: '刚刚补充的正文' } })
    } else view.unmount()
    const before = readJournal(localStorage)
    await act(async () => { pending.resolve({ ok: true, file: media[0] }); await pending.promise })
    if (event !== 'unmount') {
      await done()
      expect(project).toHaveBeenCalledWith({ op: 'mounted', imported: false, media: [] })
    } else expect(project).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'mounted' }))
    expect(project.mock.calls.filter(([r]) => r.op === 'seedImage')).toHaveLength(1)
    expect(project.mock.calls.filter(([r]) => r.op === 'initialDraft')).toHaveLength(1)
    expect(readJournal(localStorage)).toEqual(before)
  })

  it('refuses duplicate destination receipts even when each write reports success', async () => {
    const { project, done } = open({ ...copy, cards }, async () => ({ ok: true, file: media[0] }))
    await done()
    expect(readJournal(localStorage).entries).toEqual([])
    expect(project).toHaveBeenCalledWith({ op: 'mounted', imported: false, media: [] })
  })

  it('keeps text-only drafts compatible', async () => {
    const { project, done } = open(copy)
    await done()
    expect(readJournal(localStorage).entries).toEqual([expect.objectContaining(copy)])
    expect(project).toHaveBeenCalledWith(expect.objectContaining({ op: 'mounted', imported: true }))
    expect(project).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'seedImage' }))
  })
})


it('M10-S keeps focus editing available while Muse is working and restores chat on selection', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  selectedSession = 'busy' as SessionId
  const { getByRole, slotCalls } = mountFrame(1280, undefined, true)
  fireEvent.click(getByRole('button', { name: '专注编辑' }))
  expect(getByRole('button', { name: '显示小雀' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent(window, new Event('mediadesk:conversation'))
  expect(getByRole('button', { name: '专注编辑' }).getAttribute('aria-pressed')).toBe('false')
  expect(slotCalls.some(slot => slot.key === 'sidebar' && 'recent' in slot.props && slot.props.recent)).toBe(true)
})

it('M10-S keeps the old editor inert through a new draft and history, then restores focus to the conversation', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  const { getByLabelText, sidebarOwner } = mountFrame(1280,
    key => key === 'main' ? <div contentEditable="true" aria-label="local conversation" /> : null)
  const editor = getByLabelText('local conversation')
  act(() => { sidebarOwner().onDraftingChange?.(true) })
  expect(editor.closest('[inert]')).not.toBeNull()
  act(() => { sidebarOwner().onDraftingChange?.(false) })
  expect(editor.closest('[inert]')).toBeNull()
  expect(document.activeElement).toBe(editor)
  act(() => {
    sidebarOwner().onDraftingChange?.(true)
    window.dispatchEvent(new Event('mediadesk:history'))
    sidebarOwner().onDraftingChange?.(false)
  })
  expect(editor.closest('[inert]')).not.toBeNull()
})

it('M12-F keeps a native rightbar mounted while returning from a file to the same composer', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  const { instance, getByLabelText, getByText } = mountFrame(1280, (key) => {
    if (key === 'rightbar') return <div>原生文件标签</div>
    return key === 'main' ? <textarea aria-label="连续创作输入" /> : null
  })
  const input = getByLabelText('连续创作输入')
  fireEvent.change(input, { target: { value: '未发' } })
  const native = getByText('原生文件标签')
  act(() => { instance.actions.openRightbar(true, false) })
  expect(getByText('返回创作')).toBeDefined()
  expect(getByText('原生文件标签')).toBe(native)
  act(() => { instance.actions.closeRightbar() })
  expect(getByLabelText('连续创作输入')).toBe(input)
  expect((input as HTMLTextAreaElement).value).toBe('未发')
})

it.each(['before','after','exit'])('M14 stops stale publication when a draft changes or the author leaves (%s)',async (phase) => {
  vi.stubGlobal('mediaDeskPreview',true)
  localStorage.clear()
  const result = Promise.withResolvers<{ kind:string; message:string }>()
  const invoke = vi.fn(() => result.promise)
  vi.stubGlobal('mediaDeskPlatforms',invoke)
  const { getByRole,queryByText } = mountFrame(1280, () => null)
  const click = (name:string) => fireEvent.click(getByRole('button',{ name }))
  click('X 英文')
  click('发布准备')
  if (phase !== 'before') click('打开并填稿')
  if (phase === 'exit') click('返回文案')
  else {
    const journal = readJournal(localStorage)
    localStorage.setItem('mediadesk.local-drafts.v1',JSON.stringify({ ...journal, revision:'external' }))
  }
  if (phase === 'before') click('打开并填稿')
  await act(async () => { result.resolve({ kind:'handover', message:'旧稿成功' }) })
  expect(invoke).toHaveBeenCalledTimes(phase === 'before' ? 0 : 1)
  expect(queryByText('旧稿成功')).toBeNull()
  expect(localStorage.getItem('mediadesk.handoffs.v1')).toBeNull()
  localStorage.clear()
})

it.each(['keep','discard draft'])('blocks preparation during unresolved text comparison but keeps editing and exit available (%s)', (mode) => {
  localStorage.clear()
  vi.stubGlobal('mediaDeskPreview',true)
  const reply = vi.fn()
  let receive!: (request:object) => void
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(callback:typeof receive) => { receive=callback; return () => {} },
    onCancel:() => () => {},reply,
  })
  const { getByRole,getByLabelText,queryByRole } = mountFrame(1280,() => null)
  const action = (name:string) => getByRole('button',{ name }) as HTMLButtonElement
  const send = (args:object) => {
    act(() => { receive({ args,sessionId:selectedSession,turn:4,requestId:'text',expiresAt:Date.now()+30000 }) })
    return reply.mock.calls.at(-1)?.[1]
  }
  const shelf = readShelf()
  const id = shelf.current
  const first = send({ area:'works',action:'get',id })
  expect(first.ok).toBe(true)
  const title = getByLabelText('标题')
  fireEvent.change(title,{ target:{ value:'作者标题' } })
  expect(send({ area:'works',action:'update',id,revision:first.data.revision,title:'小雀标题' }).code).toBe('conflict')
  expect(action('保存并准备').disabled).toBe(true)
  expect(action('保存版本').disabled).toBe(true)
  fireEvent.click(action('保存并准备'))
  fireEvent.change(title,{ target:{ value:'继续输入的标题' } })
  fireEvent.keyDown(title,{ key:'s',metaKey:true })
  expect(readShelf()).toEqual(shelf)
  expect(getByRole('region',{ name:'文字修改对比' }).textContent).toContain('继续输入的标题')
  if (mode==='discard draft') {
    fireEvent.click(action('取消'))
    expect(action('发布准备').disabled).toBe(true)
    fireEvent.click(action('发布准备'))
  }
  expect(queryByRole('region',{ name:'发布准备' })).toBeNull()
  fireEvent.click(action('保留我的修改'))
  const prepare = action(mode==='keep'?'保存并准备':'发布准备')
  expect(prepare.disabled).toBe(false)
  fireEvent.click(prepare)
  expect(getByRole('region',{ name:'发布准备' })).toBeDefined()
  if (mode==='keep') expect(readShelf().works[0]?.revisions[0]?.title).toBe('继续输入的标题')
  localStorage.clear()
})

it('flushes the latest journal after text and media changes, coalesces typing and drains on exit', async () => {
  localStorage.clear()
  vi.stubGlobal('mediaDeskPreview',true)
  vi.stubGlobal('fetch',async () => new Response('sample'))
  vi.stubGlobal('Image',class { naturalWidth=300; naturalHeight=400; async decode() {} })
  vi.stubGlobal('URL',class extends URL {
    static override createObjectURL() { return 'blob:preview' }
    static override revokeObjectURL() {}
  })
  vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockReturnValue(null)
  const reply = vi.fn()
  let receive!: (request:object) => void
  vi.stubGlobal('mediaDeskStudio',{
    subscribe:(callback:typeof receive) => { receive=callback; return () => {} },
    onCancel:() => () => {},reply,
  })
  const { getByLabelText,findByText } = mountFrame(1280,() => null)
  await findByText('1 / 5')
  const flushed = vi.fn(() => readJournal(localStorage).entries[0])
  vi.stubGlobal('mediaDeskProjects',async ({ op }:{ op:string }) => {
    if (op==='flush') {
      flushed()
      if (flushed.mock.calls.length===1) throw Error('bridge interrupted')
    }
    return op==='initialDraft' ? undefined : { ok:true }
  })
  const send = (args:object) => {
    act(() => { receive({ args,sessionId:selectedSession,turn:5,requestId:'flush',expiresAt:Date.now()+30000 }) })
    return reply.mock.calls.at(-1)?.[1]
  }
  const type = (value:string) => fireEvent.change(getByLabelText('正文'),{ target:{ value } })
  vi.useFakeTimers()
  try {
    type('连')
    type('连续')
    type('连续输入')
    expect(flushed).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(500) })
    expect(flushed).toHaveBeenCalledOnce()
    expect(flushed).toHaveReturnedWith(expect.objectContaining({ body:'连续输入' }))
    const id = readShelf().current
    const { revision } = send({ area:'creation',action:'get',id }).data
    type('我在输入')
    expect(send({ area:'creation',action:'update',id,revision,title:'冲印照片' }).ok).toBe(true)
    expect(flushed).toHaveBeenCalledTimes(2)
    expect(flushed).toHaveLastReturnedWith(expect.objectContaining({ title:'冲印照片',body:'我在输入' }))
    const media = send({ area:'media',action:'get' }).data
    expect(send({ area:'media',action:'update',id,revision:media.revision,mediaId:media.media[0],instruction:'删除第一张' }).ok).toBe(true)
    await act(async () => { await Promise.resolve() })
    expect(flushed).toHaveBeenCalledTimes(3)
    expect(flushed).toHaveLastReturnedWith(expect.objectContaining({ media:media.media.slice(1),body:'我在输入' }))
    type('离开前最后一句')
    fireEvent(window,new Event('pagehide'))
    act(() => { vi.advanceTimersByTime(500) })
    expect(flushed).toHaveBeenCalledTimes(4)
    expect(flushed).toHaveLastReturnedWith(expect.objectContaining({ body:'离开前最后一句' }))
  } finally {
    vi.useRealTimers()
    localStorage.clear()
  }
})

it('M19 returns from plus to this conversation and keeps both the saved post and a second unsaved post', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const view = mountFrame(1280, () => null)
  const click = (name: string) => fireEvent.click(view.getByRole('button', { name }))
  const fill = (name: string, value: string) => fireEvent.change(view.getByLabelText(name), { target: { value } })
  click('＋ 新建')
  fill('标题', '湖面构图')
  fill('正文', '给船头留白')
  click('保存版本')
  const first = readShelf().current
  click('＋ 新建')
  click('返回上篇')
  expect(readShelf().current).toBe(first)
  expect(view.getByText('给船头留白')).toBeDefined()
  expect(readJournal(localStorage).entries).toHaveLength(0)
  click('＋ 新建')
  fill('标题', '水面倒影')
  const second = readJournal(localStorage).active
  click('返回上篇')
  expect(readShelf().current).toBe(first)
  fireEvent.change(view.getByLabelText('本次对话的稿件'), { target: { value: second } })
  expect((view.getByLabelText('标题') as HTMLTextAreaElement).value).toBe('水面倒影')
  click('＋ 新建')
  click('返回上篇')
  expect((view.getByLabelText('标题') as HTMLTextAreaElement).value).toBe('水面倒影')
  localStorage.clear()
})

it('M19 restores the edited four-photo post and selected image after plus, isolating a second session', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  vi.stubGlobal('mediaDeskMedia', () => new Promise(() => {}))
  localStorage.clear()
  const start = readShelf()
  const media = Array.from({ length: 4 }, (_, i) => 'MediaDesk-01234567-1234-1234-1234-01234567890' + String(i) + '.png')
  const original = { title: '湖面', body: '天光', tags: '#摄影', media, version: 1, reviewed: false }
  persist(start, selectWork(start, { id: 'photo-post', channel:'小红书', revisions:[original] }))
  const app = mountFrame(1280)
  const click = (name: string) => fireEvent.click(app.getByRole('button', { name }))
  fireEvent.change(app.getByRole('textbox', { name:'正文' }), { target:{ value:'水面上的光' } })
  click('第 3 张配图')
  click('＋ 新建')
  expect(app.queryByDisplayValue('水面上的光')).toBeNull()
  click('返回上篇')
  expect(app.getByDisplayValue('水面上的光')).toBeTruthy()
  expect(readJournal(localStorage).entries.find(d => d.id === 'photo-post')?.media).toEqual(media)
  expect(readJournal(localStorage).positions['photo-post']).toBe(2)
  expect(app.getByRole('button', { name:'第 3 张配图', pressed:true })).toBeTruthy()
  expect(latest(readShelf().works[0]!)).toEqual(original)
  click('＋ 新建')
  fireEvent.change(app.getByLabelText('标题'), { target:{ value:'仅对话甲可见' } })
  click('返回上篇')
  selectedSession = 'other' as SessionId
  app.rerenderFrame()
  expect(app.queryByText(/仅对话甲可见/)).toBeNull()
  selectedSession = 's-test' as SessionId
  app.rerenderFrame()
  expect(app.getByRole('option', { name:/仅对话甲可见/ })).toBeTruthy()
  localStorage.clear()
})

it('M19 keeps the return action when the first session arrives after pressing plus', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  selectedSession = undefined
  localStorage.clear()
  const app = mountFrame(1280)
  const click = (name: string) => fireEvent.click(app.getByRole('button', { name }))
  click('＋ 新建')
  fireEvent.change(app.getByLabelText('标题'), { target:{ value:'雾里的船' } })
  click('＋ 新建')
  expect(app.getByRole('button', { name:'返回上篇' })).toBeTruthy()
  selectedSession = 'just-ready' as SessionId
  app.rerenderFrame()
  click('返回上篇')
  expect(app.getByDisplayValue('雾里的船')).toBeTruthy()
  localStorage.clear()
})

it.each(['新建作品', '新写一篇', '作品库'])('M19 %s keeps the earlier post accessible from the studio', (source) => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const app = mountFrame(1280, undefined, false, source === '新写一篇' ? FrameWithWelcome : AppFrame)
  const click = (name:string) => fireEvent.click(app.getByRole('button', { name }))
  click('＋ 新建')
  fireEvent.change(app.getByLabelText('标题'),{ target:{ value:'静水' } })
  fireEvent.change(app.getByLabelText('正文'),{ target:{ value:'船过水面' } })
  click('保存版本')
  if (source === '作品库') {
    fireEvent.click(app.getByRole('button',{ name:/^作品库/ }))
    fireEvent.click(app.getAllByRole('button',{ name:'新建作品' }).at(-1)!)
  } else click(source)
  click('返回上篇')
  expect(app.getByText('船过水面')).toBeTruthy()
  localStorage.clear()
})

it('M19 preserves the author’s edits to a sample after plus and across a restart without listing untouched samples', () => {
  vi.stubGlobal('mediaDeskPreview', true)
  localStorage.clear()
  const app = mountFrame(1280)
  const button = (name:string) => app.getByRole('button', { name })
  fireEvent.change(app.getByLabelText('标题'), { target:{ value:'我的山湖笔记' } })
  fireEvent.click(button('保存版本'))
  fireEvent.click(button('＋ 新建'))
  fireEvent.change(app.getByLabelText('标题'), { target:{ value:'下一篇' } })
  app.unmount()
  const next = mountFrame(1280)
  expect(next.getByDisplayValue('下一篇')).toBeTruthy()
  expect(next.getByRole('option',{ name:/我的山湖笔记/ })).toBeTruthy()
  fireEvent.click(next.getByRole('button',{ name:'返回上篇' }))
  expect((next.getByLabelText('标题') as HTMLTextAreaElement).value).toBe('我的山湖笔记')
  expect(next.queryByRole('option',{ name:/X 英文/ })).toBeNull()
  localStorage.clear()
})
