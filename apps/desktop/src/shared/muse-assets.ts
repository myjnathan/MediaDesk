/**
 * Exact allowlist of the ten bundled Muse companion assets. Both the main
 * process reader and the renderer loader share this list so a name can never
 * escape the bundled public/muse directory.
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
] as const;

export type MuseAssetName = (typeof MUSE_ASSET_NAMES)[number];

const MUSE_ASSET_SET: ReadonlySet<string> = new Set(MUSE_ASSET_NAMES);

export function isMuseAssetName(value: unknown): value is MuseAssetName {
  return typeof value === "string" && MUSE_ASSET_SET.has(value);
}
