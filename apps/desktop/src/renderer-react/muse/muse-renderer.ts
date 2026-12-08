/**
 * Chooses the real Three.js WebGL path when the GPU is available and falls
 * back to the Canvas2D illustrator otherwise. Both backends consume the same
 * deterministic MusePoseFrame and the same resolved palette.
 */
import * as THREE from "three";
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { drawMuseFallback } from "./muse-canvas-fallback.ts";
import {
  applyMusePose,
  createMuseScene,
  installRoomEnvironment,
  type MuseSceneBundle,
} from "./muse-scene.ts";
import type { MusePalette } from "./muse-tokens.ts";

export type MuseBackend = "webgl" | "canvas2d";

export interface MuseRenderer {
  readonly backend: MuseBackend;
  resize(width: number, height: number, pixelRatio?: number): void;
  draw(frame: MusePoseFrame): void;
  dispose(): void;
}

const ORBIT_RADIUS = 5.45;
const CAMERA_HEIGHT = 0.26;
const LOOK_AT_Y = 0.08;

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

function createWebGLRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseRenderer {
  const gl = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  gl.toneMappingExposure = 1;
  gl.outputColorSpace = THREE.SRGBColorSpace;
  gl.setClearAlpha(0);

  const bundle: MuseSceneBundle = createMuseScene(palette, finish);
  const environment = installRoomEnvironment(gl, bundle.scene);
  let width = 1;
  let height = 1;

  return {
    backend: "webgl",
    resize(nextWidth, nextHeight, pixelRatio = 1) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      gl.setPixelRatio(pixelRatio);
      gl.setSize(width, height, false);
      bundle.camera.aspect = width / height;
      bundle.camera.updateProjectionMatrix();
    },
    draw(frame) {
      const angle = frame.orbitAngle;
      bundle.camera.position.set(
        Math.sin(angle) * ORBIT_RADIUS,
        CAMERA_HEIGHT,
        Math.cos(angle) * ORBIT_RADIUS,
      );
      bundle.camera.lookAt(0, LOOK_AT_Y, 0);
      applyMusePose(bundle.figure, frame, palette);
      gl.render(bundle.scene, bundle.camera);
    },
    dispose() {
      environment.dispose();
      bundle.dispose();
      gl.dispose();
    },
  };
}

function createCanvas2DRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseRenderer {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Muse Canvas2D fallback could not acquire a 2d context");
  return {
    backend: "canvas2d",
    resize(width, height, pixelRatio = 1) {
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
    },
    draw(frame) {
      drawMuseFallback(ctx, palette, frame, finish);
    },
    dispose() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    },
  };
}

export function createMuseRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseRenderer {
  const doc = canvas.ownerDocument;
  if (detectWebGLSupport(doc)) {
    return createWebGLRenderer(canvas, palette, finish);
  }
  return createCanvas2DRenderer(canvas, palette, finish);
}
