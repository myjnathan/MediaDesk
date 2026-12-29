import { useLayoutEffect, useRef, useState } from 'react'
import css from './MediaDesk.module.css'

const storageKey = 'alca.chat-width.v1'
function preference() {
  try {
    const value = Number(localStorage.getItem(storageKey))
    if (Number.isFinite(value) && value > 0) return value
  } catch { /* A restricted renderer can resize for the current visit. */ }
}

/** Resize the two visible panes without re-rendering the chat or studio on each pointer move.
 * @param props - Current desktop width and visibility of the project rail.
 * @returns Keyboard and pointer control at the chat edge.
 */
export function ChatDivider({ viewport, rail }: { viewport: number; rail: boolean }) {
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; start: number } | null>(null)
  const [preferred, remember] = useState(preference)
  const [preview, resize] = useState<number>()
  // Match the docked track in MediaDesk. Below this breakpoint the rail overlays the grid.
  const docked = rail && viewport >= 1160
  const railWidth = docked ? Math.min(248, Math.max(192, viewport * 0.16)) : 0
  const min = docked ? 324 : 350
  const max = Math.max(min, Math.floor(viewport - railWidth - 424))
  const clamp = (px: number) => Math.max(min, Math.min(max, Math.round(px)))
  const initial = docked ? Math.min(465, viewport * 0.28) : Math.min(490, viewport * 0.32)
  const width = clamp(preview ?? preferred ?? initial)
  useLayoutEffect(() => {
    const grid = handle.current?.parentElement
    grid?.style.setProperty('--chat', String(width) + 'px')
    return () => { grid?.style.removeProperty('--chat') }
  }, [width])
  const save = (px?: number) => {
    const next = px === undefined ? undefined : clamp(px)
    remember(next)
    try {
      if (next === undefined) localStorage.removeItem(storageKey)
      else localStorage.setItem(storageKey, String(next))
    } catch { /* Keep the in-memory preference. */ }
  }
  const cancel = (id: number) => {
    if (drag.current?.id !== id) return
    drag.current = null
    resize(undefined)
  }
  return <div ref={handle} className={css.divider} role="separator" tabIndex={0}
    aria-label="调整对话宽度" aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max}
    aria-valuenow={width} title="左右拖动或使用方向键调整对话宽度，双击还原"
    onPointerDown={(event) => {
      if (event.button !== 0 || drag.current) return
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, x: event.clientX, start: width }
    }}
    onPointerMove={(event) => {
      const active = drag.current
      if (active?.id === event.pointerId) resize(clamp(active.start + event.clientX - active.x))
    }}
    onPointerUp={(event) => {
      const active = drag.current
      if (active?.id !== event.pointerId) return
      if (active.x !== event.clientX) save(active.start + event.clientX - active.x)
      cancel(event.pointerId)
    }}
    onPointerCancel={(event) => { cancel(event.pointerId) }}
    onLostPointerCapture={(event) => { cancel(event.pointerId) }}
    onDoubleClick={() => { save() }}
    onKeyDown={(event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || drag.current) return
      switch (event.key) {
        case 'ArrowLeft': save(width - 16); break
        case 'ArrowRight': save(width + 16); break
        case 'Home': save(min); break
        case 'End': save(max); break
        default: return
      }
      event.preventDefault()
    }}
  />
}
