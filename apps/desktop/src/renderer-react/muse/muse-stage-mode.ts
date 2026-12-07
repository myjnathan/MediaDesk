// Cross-pane staging rules for the single persistent Muse figurine. Pure and
// unit-testable: the companion stage renders the returned mode, it never remounts.

import type { TabId } from "../app-state.ts";
import type { MuseMoodState, MuseStageMode } from "../../../../../packages/core/src/muse-3d/types.ts";

export type MuseStageOverride = "hero" | "dock" | "corner" | null;

export const MUSE_PREVIEW_DURATION_MS = 4_000;

export const MUSE_PREVIEW_MOODS: readonly MuseMoodState[] = [
  "idle",
  "curious",
  "thinking",
  "celebrating",
  "alert",
];

export function stageModeForTab(tab: TabId): Exclude<MuseStageMode, "studio"> {
  if (tab === "today") return "hero";
  if (tab === "workshop") return "dock";
  return "corner";
}

export function resolveStageMode(
  tab: TabId,
  override: MuseStageOverride,
  studioOpen: boolean,
): MuseStageMode {
  if (studioOpen) return "studio";
  return override ?? stageModeForTab(tab);
}

/** hero -> dock -> corner -> automatic pane placement (Blueprint §2). */
export function cycleStageMode(mode: MuseStageMode): MuseStageOverride {
  if (mode === "hero") return "dock";
  if (mode === "dock") return "corner";
  return null;
}

export function stageModeLabel(mode: MuseStageMode): string {
  if (mode === "hero") return "停靠到侧边";
  if (mode === "dock") return "最小化到角落";
  if (mode === "corner") return "恢复自动位置";
  return "退出 Motion Studio";
}

/** Preview poses are a local overlay; the live mood is never mutated. */
export function effectiveMuseMood(live: MuseMoodState, preview: MuseMoodState | null): MuseMoodState {
  return preview ?? live;
}
