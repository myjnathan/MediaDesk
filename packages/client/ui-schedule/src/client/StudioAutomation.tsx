/** An entry to the existing catalog, mounted only with schedule/catalog access. */
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'

/** @param props - Registered panel and shell navigation. @returns A navigation action without a scheduling side effect. */
export function StudioAutomation({ panel, label, select }: { panel: MainPanelId; label: string; select: (id: MainPanelId) => void }) {
  return <button type="button" onClick={() => { select(panel) }}>{label}</button>
}
