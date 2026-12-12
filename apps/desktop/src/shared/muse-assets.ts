import type {
  MuseMoodState,
  MusePetSkin,
} from "../../../../packages/core/src/muse-3d/types.ts";

/** The three switchable fluffy companions bundled with the desktop app. */
export const MUSE_PET_SKINS = ["red-panda", "sea-otter", "ragdoll-kitten"] as const;

/** The six authored poses every skin ships with (512x512 alpha WebP). */
export const MUSE_PET_POSES = [
  "idle",
  "thinking",
  "writing",
  "celebrating",
  "sleeping",
  "alert",
] as const;

export type MusePetPose = (typeof MUSE_PET_POSES)[number];

const SKIN_ASSET_NAMES = [
  "skins/red-panda/idle.webp",
  "skins/red-panda/thinking.webp",
  "skins/red-panda/writing.webp",
  "skins/red-panda/celebrating.webp",
  "skins/red-panda/sleeping.webp",
  "skins/red-panda/alert.webp",
  "skins/sea-otter/idle.webp",
  "skins/sea-otter/thinking.webp",
  "skins/sea-otter/writing.webp",
  "skins/sea-otter/celebrating.webp",
  "skins/sea-otter/sleeping.webp",
  "skins/sea-otter/alert.webp",
  "skins/ragdoll-kitten/idle.webp",
  "skins/ragdoll-kitten/thinking.webp",
  "skins/ragdoll-kitten/writing.webp",
  "skins/ragdoll-kitten/celebrating.webp",
  "skins/ragdoll-kitten/sleeping.webp",
  "skins/ragdoll-kitten/alert.webp",
] as const;

/**
 * Exact allowlist of every bundled Muse companion asset. Both the main process
 * reader and the renderer loader share this list so a name can never escape the
 * bundled public/muse directory.
 */
export const MUSE_ASSET_NAMES = [
  "companion.vrm",
  "animations/idle.vrma",
  "animations/idle-alt.vrma",
  "animations/thinking.vrma",
  "animations/clapping.vrma",
  "animations/look-around.vrma",
  "animations/sleepy.vrma",
  "animations/relax.vrma",
  "animations/surprised.vrma",
  "animations/jump.vrma",
  ...SKIN_ASSET_NAMES,
] as const;

export type MuseAssetName = (typeof MUSE_ASSET_NAMES)[number];

const MUSE_ASSET_SET: ReadonlySet<string> = new Set(MUSE_ASSET_NAMES);
const MUSE_PET_SKIN_SET: ReadonlySet<string> = new Set(MUSE_PET_SKINS);

export function isMuseAssetName(value: unknown): value is MuseAssetName {
  return typeof value === "string" && MUSE_ASSET_SET.has(value);
}

export function isMusePetSkin(value: unknown): value is MusePetSkin {
  return typeof value === "string" && MUSE_PET_SKIN_SET.has(value);
}

/**
 * The nine live moods collapse onto the six authored poses. Listening breathes
 * like idle, curious and syncing reuse thinking/writing, and every other mood
 * is a one-to-one pose so the sprite never lags the state machine.
 */
const MOOD_POSE: Readonly<Record<MuseMoodState, MusePetPose>> = {
  idle: "idle",
  listening: "idle",
  curious: "thinking",
  thinking: "thinking",
  writing: "writing",
  syncing: "writing",
  celebrating: "celebrating",
  sleeping: "sleeping",
  alert: "alert",
};

export function museSkinAssetName(
  skin: MusePetSkin,
  mood: MuseMoodState,
): MuseAssetName {
  return `skins/${skin}/${MOOD_POSE[mood]}.webp` as MuseAssetName;
}
