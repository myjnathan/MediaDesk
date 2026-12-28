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

/** Render the preview's Alca mark.
 * @param props - Requested size.
 * @returns Inline brand mark.
 */
export function PreviewMark({ size }: { size: number }) {
  return <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width={size} height={size} aria-hidden="true">
    <path d="M9 79C17 68 16 57 19 40C22 21 32 10 49 10C61 10 70 17 74 26L84 29Q93 32 91 44Q89 50 79 51L65 51Q58 57 61 67L65 84Q46 92 29 83Q16 85 9 79Z" fill="white"/>
    <path d="M5 81C15 69 13 55 17 37C21 18 32 7 49 7Q68 7 76 24L85 27Q96 31 93 44Q92 53 79 53H65C54 54 45 61 40 72L34 82Q49 88 63 82Q59 74 58 66Q57 60 63 57Q61 68 69 84Q51 95 30 85Q14 87 5 81Z" fill="#0b0c0e"/>
    <path d="M23 74Q26 58 36 53Q47 48 53 51Q37 54 23 74M55 32L74 27L59 35Z" fill="white"/>
    <path d="M78 27Q83 37 78 50M76 42L91 40" fill="none" stroke="white" strokeWidth="3.3"/>
    <circle cx="55" cy="34" r="4.5" fill="white"/><circle cx="55" cy="34" r="2" fill="#0b0c0e"/>
  </svg>
}
