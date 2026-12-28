/** Coordinate a native website with the visible portion of the current studio only. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useLayoutEffect, useRef, useState } from 'react'

type Slot = { platform: string; id: string }
type Bounds = { id: string; x: number; y: number; width: number; height: number }
type Bridge = (payload: object) => Promise<unknown>

function visibleBounds(node: HTMLElement, id: string): Bounds | undefined {
  if (node.closest('[hidden],[inert]') || document.querySelector('dialog[open],[aria-modal="true"]')) return
  const rect = node.getBoundingClientRect()
  const x = Math.max(0, Math.round(rect.left))
  const y = Math.max(0, Math.round(rect.top))
  const width = Math.min(window.innerWidth, Math.round(rect.right)) - x
  const height = Math.min(window.innerHeight, Math.round(rect.bottom)) - y
  if (width < 240 || height < 160) return
  // Native views paint above HTML, including transient sheets and menus.
  if (document.elementFromPoint) {
    for (const dx of [1, width / 2, width - 1]) {
      for (const dy of [1, height / 2, height - 1]) {
        if (!node.contains(document.elementFromPoint(x + dx, y + dy))) return
      }
    }
  }
  return { id, x, y, width, height }
}

/** @returns A layout reservation. Only the original explicit action can start a handoff. */
export function useSiteDock() {
  const [slot, set] = useState<Slot>()
  const [small, warn] = useState(false)
  const [closing, ask] = useState(false)
  const node = useRef<HTMLDivElement>(null)
  const next = useRef<ReturnType<typeof Promise.withResolvers<Bounds | undefined>> | undefined>(undefined)
  const refresh = useRef<(() => void) | undefined>(undefined)
  const reserve = (platform: string) => {
    const pending = Promise.withResolvers<Bounds | undefined>()
    next.current?.resolve(undefined)
    next.current = pending
    const timeout = window.setTimeout(() => {
      if (next.current !== pending) return
      next.current = undefined
      pending.resolve(undefined)
    }, 10000)
    if (slot) refresh.current?.()
    else set({ platform, id: randomUUID() })
    return pending.promise.finally(() => { window.clearTimeout(timeout) })
  }
  useLayoutEffect(() => {
    const area = node.current
    if (!slot || !area) return
    const { platform, id } = slot
    const call = (window as Window & { mediaDeskPlatforms?: Bridge }).mediaDeskPlatforms
    const parent = area.closest('[data-site-area]')
    parent?.setAttribute('data-site-open', '')
    let shown = false
    let previous = ''
    const hide = () => {
      if (shown) void call?.({ op: 'dock-hide', platform, id }).catch(() => undefined)
      shown = false
    }
    const measure = () => {
      const dock = visibleBounds(area, id)
      warn(!dock)
      if (!dock) { hide(); return }
      const key = JSON.stringify(dock)
      if (next.current) {
        next.current.resolve(dock)
        next.current = undefined
      } else if (!shown || key !== previous) {
        void call?.({ op: 'dock-resize', platform, dock }).catch(() => undefined)
      }
      shown = true
      previous = key
    }
    refresh.current = measure
    // A retained renderer can be resized while another project owns the foreground.
    const resume = () => { previous = ''; measure() }
    const size = new ResizeObserver(measure)
    size.observe(area)
    const cover = new MutationObserver(measure)
    cover.observe(document.body, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['hidden','inert','open','aria-modal','data-rail','data-expanded'] })
    window.addEventListener('mediadesk:projects-changed', resume)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    measure()
    return () => {
      size.disconnect()
      cover.disconnect()
      window.removeEventListener('mediadesk:projects-changed', resume)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
      refresh.current = undefined
      next.current?.resolve(undefined)
      next.current = undefined
      hide()
      parent?.removeAttribute('data-site-open')
    }
  }, [slot])
  const leave = () => { ask(false); set(undefined) }
  return { slot, small, node, reserve, leave, closing, ask }
}
