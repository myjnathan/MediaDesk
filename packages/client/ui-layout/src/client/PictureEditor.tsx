/** Framing and cover design for one local source. */
import { useRef, type RefObject } from 'react'
import { frames } from './studio-cuts.ts'
import { clamp, crop, type PictureEdit, type PictureState } from './studio-picture.ts'
import css from './PictureEditor.module.css'

type Props = {
  image: HTMLImageElement
  canvas: RefObject<HTMLCanvasElement | null>
  state: PictureState
  compare: boolean
  toggle: (value: boolean) => void
  apply: (step: Partial<PictureEdit> | 'undo' | 'redo', merge?: boolean) => void
}
const positions = ['顶部', '中间', '底部'] as const

/** @param props - One picture with a shared export canvas. @returns Framing, color and type controls. */
export function PictureEditor({ image, canvas, state, apply, compare, toggle }: Props) {
  const drag = useRef<{ x: number; y: number; startX: number; startY: number; moved: boolean } | undefined>(undefined)
  const { current: edit } = state
  const { width, height, dx, dy } = crop(image, edit)
  const slider = (key: 'light' | 'contrast' | 'saturation' | 'zoom' | 'x' | 'y' | 'size',
    title: string, min: number, max: number, disabled = false) => <label>
    {title}<input type="range" min={min} max={max} step={key === 'zoom' ? .05 : 1} disabled={disabled}
      value={edit[key]} onChange={(e) => { apply({ [key]: Number(e.target.value) }) }} />
    <output>{edit[key]}{key === 'zoom' ? '×' : '%'}</output>
  </label>
  return <div className={css.editor}>
    <div className={css.left}>
      <div className={css.stage}>
        <canvas aria-label="图片预览" ref={canvas} hidden={compare} data-pan={dx + dy > 0 || undefined}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0 || !dx && !dy || e.currentTarget.closest('fieldset')?.disabled) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, startX: edit.x, startY: edit.y, moved: false }
          }}
          onPointerMove={(e) => {
            const origin = drag.current
            if (!origin || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const box = e.currentTarget.getBoundingClientRect()
            const x = dx ? clamp(origin.startX - (e.clientX - origin.x) / box.width * width / dx * 100) : 50
            const y = dy ? clamp(origin.startY - (e.clientY - origin.y) / box.height * height / dy * 100) : 50
            if (edit.x === x && edit.y === y) return
            apply({ x, y }, origin.moved)
            origin.moved = true
          }}
          onLostPointerCapture={() => { drag.current = undefined }} />
        {compare && <img alt="未修改的原图" src={image.src} />}
      </div>
      <div className={css.row}>
        <button type="button" onClick={() => { toggle(!compare) }}>{compare ? '返回编辑效果' : '对照原图'}</button>
        <button type="button" disabled={compare || !state.undo.length} onClick={() => { apply('undo') }}>撤销修图</button>
        <button type="button" disabled={compare || !state.redo.length} onClick={() => { apply('redo') }}>重做</button>
      </div>
      <small>{compare ? '正在查看原图，返回编辑效果后才能导出。'
        : dx + dy ? '拖动画面调整裁切位置。' : '切换比例或放大后可以拖动取景。'}</small>
    </div>
    <fieldset className={css.tools} disabled={compare}>
      <div className={css.row}>
        <b>构图</b>
        <button type="button" onClick={() => { apply({ turns: (edit.turns + 1) % 4, x: 100 - edit.y, y: edit.x }) }}>顺时针旋转</button>
      </div>
      <div className={css.row}>
        {frames.map(shape => <button type="button" key={shape} aria-pressed={edit.shape === shape} onClick={() => { apply({ shape }) }}>{shape}</button>)}
      </div>
      {slider('zoom', '放大', 1, 3)}
      {slider('x', '水平取景', 0, 100, !dx)}
      {slider('y', '垂直取景', 0, 100, !dy)}
      <b>调色</b>
      {slider('light', '亮度', 50, 150)}
      {slider('contrast', '对比度', 50, 150)}
      {slider('saturation', '饱和度', 0, 200)}
      <b>封面文字</b>
      <input type="text" aria-label="封面标题" maxLength={54} placeholder="写一句标题" value={edit.title} onChange={(e) => { apply({ title: e.target.value }) }} />
      <input type="text" aria-label="封面小字" maxLength={70} placeholder="补充一句说明" value={edit.subtitle} onChange={(e) => { apply({ subtitle: e.target.value }) }} />
      <div className={css.row}>
        <select aria-label="文字位置" value={edit.location} onChange={(e) => {
          const location = positions.find(pos => pos === e.target.value)
          if (location) apply({ location })
        }}>{positions.map(pos => <option key={pos}>{pos}</option>)}</select>
        {(['白字', '深色'] as const).map(style => <button type="button" key={style} aria-pressed={style === edit.style}
          onClick={() => { apply({ style }) }}>{style}</button>)}
      </div>
      {slider('size', '字号', 60, 160)}
    </fieldset>
  </div>
}
