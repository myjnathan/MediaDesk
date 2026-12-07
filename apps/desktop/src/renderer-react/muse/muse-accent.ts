import type { MuseMoodState } from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MusePalette } from "./muse-tokens.ts";

/** Alert reads rose, celebration reads mint, everything else Apple Blue. */
export function moodAccentColor(mood: MuseMoodState, palette: MusePalette): string {
  if (mood === "alert") return palette.rose;
  if (mood === "celebrating") return palette.mint;
  return palette.core;
}
