import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import css from './AlcaRightPane.module.css'

/** One session dock. Hiding the canvas never discards either the draft or native tabs. */
export function AlcaRightPane({ layout, onReveal, returnLabel, pick, children }: {
  layout: AppFrameProps
  onReveal: () => void
  returnLabel: string
  pick: (() => void) | undefined
  children: ReactNode
}) {
  const shown = layout.useStore(state => state.layoutInfo.rightbarShown)
  const fullscreen = layout.useStore(state => state.layoutInfo.rightbarFullscreen)
  const surface = useRef<HTMLDivElement>(null)
  const [width, measure] = useState(1)
  const viewportWidth = layout.useStore(state => state.layoutInfo.viewportWidth)
  const { actions } = layout
  useLayoutEffect(() => {
    const el = surface.current
    if (!el) return
    const resize = () => {
      const next = Math.round(el.getBoundingClientRect().width)
      if (next > 0) measure(next)
      if (window.innerWidth > 0) actions.setViewportWidth(window.innerWidth)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [actions])
  useLayoutEffect(() => {
    if (shown) onReveal()
  }, [shown, onReveal])
  const back = () => window.dispatchEvent(new Event('mediadesk:preview-dismiss'))
  return <>
    <div className={css.canvas} hidden={shown}>{children}</div>
    <div className={css.dock} data-full={shown && fullscreen || undefined} data-rightbar-col>
      {shown && fullscreen && <div className={css.toolbar} data-window-drag>
        <button type="button" onClick={back}><span aria-hidden>‹</span> {returnLabel}</button>
        {pick && <button type="button" onClick={pick}>从会话选素材</button>}
      </div>}
      <div ref={surface} className={css.surface}>
        {layout.renderSlot('rightbar', { width, viewportWidth, canShow: true })}
      </div>
    </div>
  </>
}
