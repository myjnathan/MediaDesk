/** The `settings.section.view` Factory: one settings page entry, wherever a surface shows it. */
import type { ReactNode } from 'react'
import type { FactoryComponentPropsOf, PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
// Type-only: the Factory and `settings.section` declarations.
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

/**
 * Render the requested entry with the caller's leave action.
 * @param props - the caller's entry id and leave action, plus the declared child render share.
 * @returns the entry, or nothing when no entry has that id.
 */
export function SettingsSectionView({ id, close, renderSlot }: FactoryComponentPropsOf<'settings.section.view'>): ReactNode {
  if (typeof window !== 'undefined' && 'mediaDeskPreview' in window && window.mediaDeskPreview === true && id !== 'general' && id !== 'models') return null
  return renderSlot('settings.section', { close }, { only: id })
}

/** @param props - Owned child slot. @returns Local creator settings in the native dialog. */
export function StudioSuites({ renderSlot, close }: { close: () => void } & PropsRenderSlots<'studio.suites'>) {
  return renderSlot('studio.suites', { close })
}

/** @param props - Owned child slot. @returns Local creator settings in the native dialog. */
export function StudioSkills({ renderSlot, close }: { close: () => void } & PropsRenderSlots<'studio.skills'>) {
  return renderSlot('studio.skills', { close })
}

/** @param props - Owned child slot. @returns Local creator settings in the native dialog. */
export function StudioConnectors({ renderSlot, close }: { close: () => void } & PropsRenderSlots<'studio.connectors'>) {
  return renderSlot('studio.connectors', { close })
}
