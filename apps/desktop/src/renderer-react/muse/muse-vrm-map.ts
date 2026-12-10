/**
 * Pure nine-mood choreography table for the open-source VRM companion: which
 * motion-captured clip drives each mood and which preset expressions layer on
 * top. No Three.js imports, so the mapping is unit-testable in plain Node.
 */
import type { MuseAssetName } from "../../shared/muse-assets.ts";
import type { MuseMoodState } from "../../../../../packages/core/src/muse-3d/types.ts";

export const MUSE_CROSSFADE_SECONDS = 0.35;
export const MUSE_BLINK_INTERVAL_MS = 4200;
const MUSE_BLINK_DURATION_MS = 140;

export const MUSE_ANIMATION_ASSETS = [
  "animations/idle.vrma",
  "animations/idle-alt.vrma",
  "animations/thinking.vrma",
  "animations/clapping.vrma",
  "animations/look-around.vrma",
  "animations/sleepy.vrma",
  "animations/relax.vrma",
  "animations/surprised.vrma",
  "animations/jump.vrma",
] as const satisfies readonly MuseAssetName[];

export const MUSE_MOOD_CLIPS: Readonly<Record<MuseMoodState, MuseAssetName>> = {
  idle: "animations/idle.vrma",
  curious: "animations/look-around.vrma",
  listening: "animations/idle-alt.vrma",
  thinking: "animations/thinking.vrma",
  writing: "animations/relax.vrma",
  syncing: "animations/idle-alt.vrma",
  celebrating: "animations/jump.vrma",
  alert: "animations/look-around.vrma",
  sleeping: "animations/relax.vrma",
};

/** Clip playback rate per mood; sleep breathes at roughly one-third speed. */
export const MUSE_MOOD_TIME_SCALE: Readonly<Record<MuseMoodState, number>> = {
  idle: 1,
  curious: 1,
  listening: 1,
  thinking: 1,
  writing: 1,
  syncing: 1,
  celebrating: 1,
  alert: 1,
  sleeping: 0.35,
};

export type MuseExpressionPreset =
  | "happy"
  | "relaxed"
  | "angry"
  | "sad"
  | "surprised"
  | "blink";

export type MuseExpressionWeights = Partial<Record<MuseExpressionPreset, number>>;

/** Natural blink pulse in [0, 1]; zero for most of every interval. */
export function museBlinkWeight(
  elapsedMs: number,
  intervalMs = MUSE_BLINK_INTERVAL_MS,
): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0 || intervalMs <= MUSE_BLINK_DURATION_MS) {
    return 0;
  }
  const cycle = elapsedMs % intervalMs;
  const start = intervalMs - MUSE_BLINK_DURATION_MS;
  if (cycle < start) return 0;
  return Math.sin(((cycle - start) / MUSE_BLINK_DURATION_MS) * Math.PI);
}

/** Layer the mood's canonical expressions over the blink pulse. */
export function museExpressionWeights(
  mood: MuseMoodState,
  blink = 0,
): MuseExpressionWeights {
  switch (mood) {
    case "idle":
      return { relaxed: 0.18, blink };
    case "curious":
      return { happy: 0.35, blink };
    case "listening":
      return { relaxed: 0.35, blink };
    case "thinking":
      return { relaxed: 0.12 };
    case "writing":
      return { happy: 0.18, blink };
    case "syncing":
      return { happy: 0.35, blink };
    case "celebrating":
      return { happy: 0.95 };
    case "alert":
      return { surprised: 0.75, angry: 0.25 };
    case "sleeping":
      return { blink: 1, relaxed: 0.55 };
    default:
      return { relaxed: 0.18, blink };
  }
}
