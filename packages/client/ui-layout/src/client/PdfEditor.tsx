/** A PDF page is an editable source for new documents and still images. */
import { useState } from 'react'
import type { AppFrameProps } from './AppFrame.tsx'
import type { Book, Operation } from './studio-pages.ts'
import css from './PdfEditor.module.css'

type Props = {
  layout: AppFrameProps
  bytes: Uint8Array<ArrayBuffer>
  book: Book
  change: (step: Operation) => void
  frame: HTMLCanvasElement | undefined
  ready: (canvas: HTMLCanvasElement | undefined) => void
  capture: (canvas: HTMLCanvasElement) => void
}

/** @param props - Selected original PDF page. @returns Preview rendered by the existing document plugin. */
export function PdfEditor({ layout, bytes, book, change, ready, frame, capture }: Props) {
  const { index, pages } = book.current
  const page = pages[index]
  const [large, zoom] = useState(false)
  if (!page) return <p role="alert">所选页面不存在，请重新打开 PDF。</p>
  return <div className={css.editor}>
    <div className={css.row}>
      <button type="button" disabled={index <= 0} onClick={() => { change(index - 1) }}>上一页</button>
      <select aria-label="选择 PDF 页面" value={index} onChange={(e) => { change(Number(e.target.value)) }}>
        {pages.map((part, i) => <option key={part.number} value={i}>第 {i + 1} 页 · 原 {part.number} {part.rotation ? '↻ ' + String(part.rotation) + '°' : ''}</option>)}
      </select>
      <button type="button" disabled={index + 1 === pages.length} onClick={() => { change(index + 1) }}>下一页</button>
      <button type="button" aria-pressed={large} onClick={() => { zoom(!large) }}>{large ? '整页' : '适应宽度'}</button>
      <button type="button" disabled={!frame} onClick={() => { if (frame) capture(frame) }}>当前页存为 PNG</button>
    </div>
    <div className={css.paper} data-wide={large || undefined}>
      {layout.renderSlot('shell.pdf', { bytes, ...page, ready }) ?? <p role="alert">PDF 阅读器未加载，请检查文档预览插件。</p>}
    </div>
    <div className={css.row}>
      <button type="button" disabled={!frame} onClick={() => { change('rotate') }}>旋转此页</button>
      <button type="button" disabled={index === 0} onClick={() => { change('up') }}>向前移</button>
      <button type="button" disabled={index === pages.length - 1} onClick={() => { change('down') }}>向后移</button>
      <button type="button" disabled={pages.length < 2} onClick={() => { change('remove') }}>移除此页</button>
      <button type="button" disabled={pages.length < 2} onClick={() => { change('extract') }}>只留此页</button>
      <button type="button" disabled={!book.previous.length} onClick={() => { change('undo') }}>撤销</button>
      <button type="button" disabled={!book.next.length} onClick={() => { change('redo') }}>重做</button>
    </div>
    <small>将按当前顺序保存 {pages.length} 页。副本不含原批注、书签和签名，请勿用于敏感信息脱敏。</small>
  </div>
}
