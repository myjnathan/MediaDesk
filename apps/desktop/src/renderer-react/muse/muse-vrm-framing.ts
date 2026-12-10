/**
 * Pure portrait framing and finish-tint math for the VRM companion. Kept free
 * of Three.js so the camera numbers and material tints are unit-testable in
 * plain Node. Colours always arrive as Muse palette tokens, never literals.
 */
import type { MuseMaterialFinish } from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MusePalette } from "./muse-tokens.ts";

export interface MuseVrmFraming {
  headY: number;
  lookAtY: number;
  orbitRadius: number;
  cameraHeight: number;
  fov: number;
}

export const MUSE_VRM_ORBIT_RADIUS = 1.42;
export const MUSE_VRM_FOV = 32;
const LOOK_AT_OFFSET = 0.12;
const CAMERA_RISE = 0.03;
const FALLBACK_HEAD_Y = 1.4;

/** Portrait/three-quarter crop: head and chest fill the stage, never clipped. */
export function computeMuseVrmFraming(headHeight: number): MuseVrmFraming {
  const headY =
    Number.isFinite(headHeight) && headHeight > 0.3 ? headHeight : FALLBACK_HEAD_Y;
  return {
    headY,
    lookAtY: headY - LOOK_AT_OFFSET,
    orbitRadius: MUSE_VRM_ORBIT_RADIUS,
    cameraHeight: headY + CAMERA_RISE,
    fov: MUSE_VRM_FOV,
  };
}

export interface MuseVrmTint {
  /** Palette token colour the avatar's materials lerp toward. */
  token: string;
  /** Blend amount in [0, 1]; porcelain keeps the original colours (null). */
  strength: number;
}

/** Porcelain is untouched; glass reads icy cyan; graphite reads monochrome. */
export function museVrmFinishTint(
  finish: MuseMaterialFinish,
  palette: MusePalette,
): MuseVrmTint | null {
  if (finish === "liquid-glass") return { token: palette.glassCyan, strength: 0.5 };
  if (finish === "graphite") return { token: palette.graphite, strength: 0.88 };
  return null;
}
