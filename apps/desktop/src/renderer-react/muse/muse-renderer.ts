/**
 * Option A is the default Muse backend: the fluffy animal sprite engine on
 * Canvas2D, which is fast, deterministic and free of WebGL/SwiftShader issues
 * on macOS and Linux. The open-source three-vrm path stays available as an
 * explicit opt-in backend for hardware that wants the 3D companion.
 */
import type {
  MuseMaterialFinish,
  MusePetSkin,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { createCanvas2DRenderer } from "./muse-canvas-fallback.ts";
import { createFluffySpriteRenderer } from "./muse-fluffy-sprite.ts";
import type { MusePalette } from "./muse-tokens.ts";
import type { MuseVrmStatus } from "./muse-vrm-status.ts";
import { createMuseVrmRenderer } from "./muse-vrm.ts";

export type MuseBackend = "webgl" | "canvas2d";

export interface MuseRenderer {
  readonly backend: MuseBackend;
  readonly vrmStatus: MuseVrmStatus;
  resize(width: number, height: number, pixelRatio?: number): void;
  draw(frame: MusePoseFrame, dtSeconds: number, reducedMotion: boolean): void;
  /** Swap fluffy companion skins without rebuilding the whole stage. */
  setSkin?(skin: MusePetSkin): void;
  /** Play the playful jelly-squish + particle burst on poke/pet. */
  triggerPulse?(): void;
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
  skin: MusePetSkin = "red-panda",
  backend: MuseBackend = "canvas2d",
): MuseRenderer {
  if (backend === "webgl") {
    const doc = canvas.ownerDocument;
    try {
      if (detectWebGLSupport(doc)) return createMuseVrmRenderer(canvas, palette, finish);
    } catch (error) {
      // A broken canvas/context must fall through to the resilient sprite path.
      void error;
    }
  }
  try {
    return createFluffySpriteRenderer(canvas, palette, finish, skin);
  } catch (error) {
    void error;
    return createCanvas2DRenderer(canvas, palette, finish);
  }
}
