/**
 * Chooses the open-source three-vrm WebGL path when the GPU is available and
 * falls back to the Canvas2D illustrator otherwise. Both backends consume the
 * same deterministic MusePoseFrame and the same resolved palette.
 */
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { createCanvas2DRenderer } from "./muse-canvas-fallback.ts";
import type { MusePalette } from "./muse-tokens.ts";
import type { MuseVrmStatus } from "./muse-vrm-status.ts";
import { createMuseVrmRenderer } from "./muse-vrm.ts";

export type MuseBackend = "webgl" | "canvas2d";

export interface MuseRenderer {
  readonly backend: MuseBackend;
  readonly vrmStatus: MuseVrmStatus;
  resize(width: number, height: number, pixelRatio?: number): void;
  draw(frame: MusePoseFrame, dtSeconds: number, reducedMotion: boolean): void;
  dispose(): void;
}

export function detectWebGLSupport(doc: Document): boolean {
  try {
    const probe = doc.createElement("canvas");
    // Reject software SwiftShader (headless Linux) so it falls back to Canvas2D
    // instead of starving the CPU; real Metal/ANGLE hardware still passes.
    const opts = { failIfMajorPerformanceCaveat: true };
    return Boolean(probe.getContext("webgl2", opts) ?? probe.getContext("webgl", opts));
  } catch {
    // Disabled or blocked WebGL is an expected configuration, not a failure.
    return false;
  }
}

export function createMuseRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseRenderer {
  const doc = canvas.ownerDocument;
  if (detectWebGLSupport(doc)) {
    return createMuseVrmRenderer(canvas, palette, finish);
  }
  return createCanvas2DRenderer(canvas, palette, finish);
}
