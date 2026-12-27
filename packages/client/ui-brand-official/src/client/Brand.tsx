import { BrandWordmark, FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the official mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the official whale mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <FishLogo size={size} />
}

/**
 * Render the official name artwork without its independently slotted mark.
 * @returns the official name wordmark.
 */
export function OfficialBrandName() {
  return <BrandWordmark includeMark={false} />
}

/** Render the preview's folded page symbol.
 * @param props - Requested size.
 * @returns Inline brand mark.
 */
export function PreviewMark({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 28 28" fill="currentColor" aria-hidden="true">
    <path d="M1 7 9 2v19l-8 5zm11-5 8 5v19l-8-5zm11 5 4-3v19l-4 3z" />
  </svg>
}
