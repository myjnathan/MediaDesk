/** A single text-free canvas for a locally opened page; no links, forms or external requests. */
import { useLayoutEffect, useEffect, useRef, useState } from 'react'
import { AnnotationMode, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { openPdf } from './runtime.ts'

/** @param props - Source and original one-based page number. @returns A bitmap and the exact frame used for export. */
export function StudioPage({ bytes, number, rotation, ready }: PropsRuntime<'shell.pdf'>) {
  const [source, set] = useState<{ bytes: Uint8Array; document: PDFDocumentProxy }>()
  const [failed, fail] = useState(false)
  const key = String(number) + '/' + String(rotation)
  const [drawn, show] = useState('')
  const loaded = drawn === key && source?.bytes === bytes
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const life = new AbortController()
    const failure = () => {
      if (!life.signal.aborted) { fail(true); ready(undefined); set(undefined) }
    }
    fail(false)
    const session = openPdf(bytes, life.signal, failure)
    void session.document.then((document) => {
      if (!life.signal.aborted) set({ bytes, document })
    }, failure)
    return () => { life.abort(); void session.dispose() }
  }, [bytes, ready])
  useLayoutEffect(() => {
    const canvas = ref.current
    show('')
    ready(undefined)
    if (!canvas || source?.bytes !== bytes) return
    let stopped = false
    const cancelled = () => stopped
    let task: RenderTask | undefined
    const paint = async () => {
      const page = await source.document.getPage(number)
      if (cancelled()) return
      const angle = (page.rotate + rotation) % 360
      const box = page.getViewport({ scale: 1, rotation: angle })
      if (![box.width, box.height].every(value => value > 0 && Number.isFinite(value))) throw Error('Invalid PDF page')
      const viewport = page.getViewport({ scale: Math.min(3, 2200 / Math.max(box.width, box.height)), rotation: angle })
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      task = page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE })
      await task.promise
      if (cancelled()) return
      show(key)
      ready(canvas)
      page.cleanup()
    }
    void paint().catch(() => { if (!stopped) { fail(true); ready(undefined) } })
    return () => { stopped = true; task?.cancel(); ready(undefined) }
  }, [bytes, source, number, rotation, ready, key])
  if (failed) return <p role="alert">无法绘制此页。请重新选择文件或换用其他 PDF。</p>
  return <>
    {!loaded && <p role="status">正在读取 PDF…</p>}
    <canvas key={key} ref={ref} hidden={!loaded} aria-label={'PDF 原第 ' + String(number) + ' 页'} />
  </>
}
