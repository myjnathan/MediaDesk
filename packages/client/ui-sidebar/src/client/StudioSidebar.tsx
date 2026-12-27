/** Studio history and Settings retain the standard Session and settings owners. */
import { useEffect, useMemo, useState } from 'react'
import type { SidebarRootComponentProps } from './contract/slots.ts'
import { createScrollHandoff } from './scroll-handoff.ts'

/**
 * Keep the settings portal mounted independently of the history list.
 * @param props - The desktop frame selection and authorized sidebar children.
 * @returns The studio's local navigation.
 */
export function StudioSidebar({ collapsed, workId, renderSlot, startSession, useRemoteAccess }: SidebarRootComponentProps) {
  const [scrollHandoff] = useState(createScrollHandoff)
  const hookContext = useMemo(() => ({ useSectionScroller: scrollHandoff.useSectionScroller }), [scrollHandoff])
  const allowed = useRemoteAccess('session/create')
  useEffect(() => {
    const create = () => {
      if (!allowed) return
      startSession()
      window.dispatchEvent(new CustomEvent('mediadesk:conversation'))
    }
    window.addEventListener('mediadesk:new-chat', create)
    return () => { window.removeEventListener('mediadesk:new-chat', create) }
  }, [allowed, startSession])
  return <>
    <div hidden>{renderSlot('sidebar.settings', { wide: false })}</div>
    {!collapsed && renderSlot('sidebar.workspaces', { wide: true, workId, expandSidebar: () => {} }, { hookContext })}
  </>
}
