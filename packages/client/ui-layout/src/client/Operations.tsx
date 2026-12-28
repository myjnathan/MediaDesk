/** One project, renderer and React instance. Load the operations UI only on explicit navigation. */
import * as React from 'react'

export interface OperationsCopy {
  title: string
  body: string
  tags: string
  channel: string
}

interface OperationsProps {
  source?: OperationsCopy | undefined
  onDraft?: ((copy: OperationsCopy) => void) | undefined
}

type Desk = React.ComponentType<OperationsProps>

export function Operations(props: OperationsProps) {
  const [Desk, setDesk] = React.useState<Desk>()
  const [failed, setFailed] = React.useState(false)
  const [attempt, setAttempt] = React.useState(0)
  React.useEffect(() => {
    let active = true
    const url = new URL('/media-desk/workbench.mjs', window.location.href)
    if (attempt) url.searchParams.set('retry', String(attempt))
    void import(/* @vite-ignore */ url.href).then((module) => {
      if (!active) return
      const component: Desk = module.createWorkbench(React)
      setDesk(() => component)
    }).catch(() => {
      if (active) setFailed(true)
    })
    return () => { active = false }
  }, [attempt])

  return (
    <div data-mediadesk-operations="" style={{ width: '100%', height: '100%', flex: 1, minWidth: 0, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
      {Desk ? <Desk {...props} /> : (
        <div role="status" style={{ padding: 24 }}>
          {failed
            ? <>未能打开当前项目的运营区。<button type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1) }}>重试</button></>
            : '正在打开运营区…'}
        </div>
      )}
    </div>
  )
}
