/** Load the PDF renderer only after a PDF body is mounted. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { lazy, Suspense, type ReactNode } from 'react'
import { LoadingIndicator } from '../LoadingIndicator.tsx'
import type { PdfBodyProps } from './pdf.tsx'

const loadPdf = () => import('./pdf.tsx')
const LoadedPdfBody = lazy(async () => ({ default: (await loadPdf()).PdfBody }))

/**
 * Suspend while the package-local PDF chunk arrives.
 * @param props - PDF body props supplied by the document slot.
 * @returns the deferred PDF renderer.
 */
export function LazyPdfBody(props: PdfBodyProps): ReactNode {
  const loading = <LoadingIndicator label={props.t('loading')} />
  return <Suspense fallback={loading}>
    <LoadedPdfBody {...props} loading={loading} />
  </Suspense>
}

const LocalPage = lazy(async () => ({ default: (await loadPdf()).StudioPage }))

/** @param props - Local input. @returns The same deferred worker and assets as the sidebar. */
export function LazyStudioPage(props: PropsRuntime<'shell.pdf'>): ReactNode {
  return <Suspense fallback={<p>正在准备阅读器…</p>}><LocalPage {...props} /></Suspense>
}
