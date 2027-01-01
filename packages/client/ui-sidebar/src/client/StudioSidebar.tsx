/** Studio history and Settings retain the standard Session and settings owners. */
import { useMemo, useState } from 'react'
import type { SidebarRootComponentProps } from './contract/slots.ts'
import { createScrollHandoff } from './scroll-handoff.ts'

/**
 * Keep the settings portal mounted independently of the history list.
 * @param props - The desktop frame selection and authorized sidebar children.
 * @returns The studio's local navigation.
 */
export function StudioSidebar({ collapsed, workId, renderSlot, recent, onDraftingChange }: SidebarRootComponentProps) {
  const [scrollHandoff] = useState(createScrollHandoff)
  const hookContext = useMemo(() => ({ useSectionScroller: scrollHandoff.useSectionScroller }), [scrollHandoff])
  return <>
    {!recent && <div hidden>{renderSlot('sidebar.settings', { wide: false })}</div>}
    {renderSlot('sidebar.workspaces', {
      wide: !collapsed, collapsed, recent, workId, onDraftingChange, expandSidebar: () => {},
    }, { hookContext })}
  </>
}
