/**
 * Open-source VRM stage for the Muse companion: the bundled GLB/VRMA byte
 * streams are parsed in memory (never fetched), lit by a PMREM room
 * environment, framed as a portrait, tinted per material finish and grounded
 * by a frosted mood-tinted accent ring. If parsing fails the canvas has not
 * been touched yet, so the renderer hands it to the Canvas2D illustrator.
 */
import * as THREE from "three";
import * as threeVrm from "@pixiv/three-vrm";
import type { VRM } from "@pixiv/three-vrm";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { VRMAnimation } from "@pixiv/three-vrm-animation";
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MuseAssetName } from "../../shared/muse-assets.ts";
import { moodAccentColor } from "./muse-accent.ts";
import { createCanvas2DRenderer } from "./muse-canvas-fallback.ts";
import type { MuseBackend, MuseRenderer } from "./muse-renderer.ts";
import type { MusePalette } from "./muse-tokens.ts";
import { loadMuseAsset } from "./muse-vrm-assets.ts";
import {
  computeMuseVrmFraming,
  museVrmFinishTint,
  type MuseVrmFraming,
  type MuseVrmTint,
} from "./muse-vrm-framing.ts";
import { parseVRM, parseVRMAnimations } from "./muse-vrm-load.ts";
import { MUSE_ANIMATION_ASSETS } from "./muse-vrm-map.ts";
import { createMuseVrmMotion, type MuseVrmMotion } from "./muse-vrm-motion.ts";
import type { MuseVrmStatus } from "./muse-vrm-status.ts";

const RING_TUBE = 0.006;
const FALLBACK_HEAD_Y = 1.4;

export const MAX_MUSE_PIXEL_RATIO = 2;

interface MuseVrmUtils {
  removeUnnecessaryVertices(root: THREE.Object3D): void;
  combineSkeletons(root: THREE.Object3D): void;
  combineMorphs?(root: THREE.Object3D): void;
  rotateVRM0(vrm: VRM): void;
  deepDispose(root: THREE.Object3D): void;
}

// The package re-exports VRMUtils with `export * from './VRMUtils'`, but the
// declaration is a directory index, which NodeNext's ESM resolver cannot see;
// the runtime class exists, so the four statics used here are typed locally.
const VRMUtils = (threeVrm as unknown as { VRMUtils: MuseVrmUtils }).VRMUtils;

interface MuseVrmStage {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  framing: MuseVrmFraming;
  environment: { dispose(): void };
  ring: THREE.Mesh;
  vrm: VRM;
  motion: MuseVrmMotion;
}

function createLights(palette: MusePalette): THREE.DirectionalLight[] {
  const key = new THREE.DirectionalLight(new THREE.Color(palette.fleece), 2.2);
  key.position.set(-3, 4, 3);
  const fill = new THREE.DirectionalLight(new THREE.Color(palette.glassCyan), 0.8);
  fill.position.set(3, 1.6, 2.4);
  const rim = new THREE.DirectionalLight(new THREE.Color(palette.glassRim), 2);
  rim.position.set(0.4, 3, -4.2);
  return [key, fill, rim];
}

function installEnvironment(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
): { dispose(): void } {
  const generator = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  try {
    const target = generator.fromScene(room, 0.04);
    scene.environment = target.texture;
    return {
      dispose() {
        target.dispose();
        scene.environment = null;
      },
    };
  } finally {
    room.dispose();
    generator.dispose();
  }
}

function headHeight(vrm: VRM): number {
  vrm.scene.updateMatrixWorld(true);
  const head = vrm.humanoid?.getNormalizedBoneNode("head");
  if (head) {
    const position = new THREE.Vector3();
    head.getWorldPosition(position);
    if (position.y > 0.3) return position.y;
  }
  const bounds = new THREE.Box3().setFromObject(vrm.scene);
  return bounds.max.y > 0 ? bounds.max.y * 0.9 : FALLBACK_HEAD_Y;
}

function tintMaterials(vrm: VRM, tint: MuseVrmTint): void {
  const color = new THREE.Color(tint.token);
  vrm.scene.traverse((object: THREE.Object3D) => {
    const mesh = object as THREE.Mesh & { material?: THREE.Material | THREE.Material[] };
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      const colored = material as THREE.Material & { color?: THREE.Color };
      if (colored.color && colored.color.isColor) {
        colored.color.lerp(color, tint.strength);
      }
      material.needsUpdate = true;
    }
  });
}

function createAccentRing(vrm: VRM): THREE.Mesh {
  const bounds = new THREE.Box3().setFromObject(vrm.scene);
  const radius = Math.max(
    0.22,
    Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) * 0.5,
  );
  const geometry = new THREE.TorusGeometry(radius, RING_TUBE, 8, 64);
  const material = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(geometry, material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(
    (bounds.min.x + bounds.max.x) / 2,
    bounds.min.y + 0.01,
    (bounds.min.z + bounds.max.z) / 2,
  );
  return ring;
}

export function createMuseVrmRenderer(
  canvas: HTMLCanvasElement,
  palette: MusePalette,
  finish: MuseMaterialFinish,
  options?: { preserveDrawingBuffer?: boolean },
): MuseRenderer {
  let backend: MuseBackend = "webgl";
  let status: MuseVrmStatus = "loading";
  let stage: MuseVrmStage | null = null;
  let fallback: MuseRenderer | null = null;
  let disposed = false;
  let contextLost = false;
  let width = 1;
  let height = 1;
  let pixelRatio = 1;

  function applySize(): void {
    if (!stage) return;
    stage.gl.setPixelRatio(pixelRatio);
    stage.gl.setSize(width, height, false);
    stage.camera.aspect = width / height;
    stage.camera.updateProjectionMatrix();
  }

  function onContextLost(event: Event): void {
    event.preventDefault();
    contextLost = true;
    status = "fallback";
  }

  function onContextRestored(): void {
    contextLost = false;
    if (stage) {
      applySize();
      status = "ready";
    }
  }

  async function init(): Promise<void> {
    let vrm: VRM | null = null;
    let gl: THREE.WebGLRenderer | null = null;
    let environment: { dispose(): void } | null = null;
    let ring: THREE.Mesh | null = null;
    let motion: MuseVrmMotion | null = null;
    try {
      const [vrmBuffer, ...animationBuffers] = await Promise.all([
        loadMuseAsset("companion.vrm"),
        ...MUSE_ANIMATION_ASSETS.map((name) => loadMuseAsset(name)),
      ]);
      if (disposed) return;
      const gltf = await parseVRM(vrmBuffer);
      vrm = (gltf.userData.vrm as VRM | undefined) ?? null;
      if (!vrm) throw new Error("Muse companion.vrm did not expose a VRM model");
      const parsed = await Promise.all(
        animationBuffers.map((buffer) => parseVRMAnimations(buffer)),
      );
      if (disposed) {
        VRMUtils.deepDispose(vrm.scene);
        return;
      }
      const animations = new Map<MuseAssetName, VRMAnimation>();
      MUSE_ANIMATION_ASSETS.forEach((name, index) => {
        const animation = parsed[index]?.[0];
        if (animation) animations.set(name, animation);
      });

      VRMUtils.removeUnnecessaryVertices(vrm.scene);
      VRMUtils.combineSkeletons(vrm.scene);
      VRMUtils.combineMorphs?.(vrm.scene);
      VRMUtils.rotateVRM0(vrm);

      const framing = computeMuseVrmFraming(headHeight(vrm));
      const tint = museVrmFinishTint(finish, palette);
      if (tint) tintMaterials(vrm, tint);

      const scene = new THREE.Scene();
      scene.background = null;
      const camera = new THREE.PerspectiveCamera(framing.fov, width / height, 0.05, 20);

      gl = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: Boolean(options?.preserveDrawingBuffer),
      });
      gl.toneMapping = THREE.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1;
      gl.outputColorSpace = THREE.SRGBColorSpace;
      gl.setClearAlpha(0);
      canvas.addEventListener("webglcontextlost", onContextLost);
      canvas.addEventListener("webglcontextrestored", onContextRestored);

      environment = installEnvironment(gl, scene);
      for (const light of createLights(palette)) scene.add(light);
      scene.add(vrm.scene);
      ring = createAccentRing(vrm);
      scene.add(ring);
      motion = createMuseVrmMotion(vrm, animations, framing, scene);
      if (disposed) {
        motion.dispose();
        environment.dispose();
        VRMUtils.deepDispose(vrm.scene);
        gl.dispose();
        return;
      }
      stage = { gl, scene, camera, framing, environment, ring, vrm, motion };
      applySize();
    } catch (error) {
      stage = null;
      motion?.dispose();
      if (ring) {
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
      }
      environment?.dispose();
      if (vrm) VRMUtils.deepDispose(vrm.scene);
      gl?.dispose();
      void error;
      if (disposed) return;
      backend = "canvas2d";
      status = "fallback";
      try {
        fallback = createCanvas2DRenderer(canvas, palette, finish);
        fallback.resize(width, height, pixelRatio);
      } catch (fallbackError) {
        // Both backends refused the canvas; the stage simply stays blank.
        void fallbackError;
      }
    }
  }

  void init();

  return {
    get backend() {
      return backend;
    },
    get vrmStatus() {
      return status;
    },
    resize(nextWidth, nextHeight, nextPixelRatio = 1) {
      width = Math.max(1, nextWidth);
      height = Math.max(1, nextHeight);
      pixelRatio = Math.min(MAX_MUSE_PIXEL_RATIO, Math.max(1, nextPixelRatio));
      if (fallback) fallback.resize(width, height, pixelRatio);
      else applySize();
    },
    draw(frame: MusePoseFrame, dtSeconds: number, reducedMotion: boolean) {
      if (fallback) {
        fallback.draw(frame, dtSeconds, reducedMotion);
        return;
      }
      if (contextLost) return;
      if (!stage) return;
      const { gl, scene, camera, framing, motion, ring } = stage;
      const angle = frame.orbitAngle;
      camera.position.set(
        Math.sin(angle) * framing.orbitRadius,
        framing.cameraHeight,
        Math.cos(angle) * framing.orbitRadius,
      );
      camera.lookAt(0, framing.lookAtY, 0);
      motion.update(
        frame.state,
        frame.elapsedMs,
        reducedMotion,
        frame.gaze,
        reducedMotion ? 0 : dtSeconds,
      );
      const ringMaterial = ring.material as THREE.MeshBasicMaterial;
      ringMaterial.color.set(moodAccentColor(frame.state, palette));
      ringMaterial.opacity =
        0.12 + 0.2 * Math.max(0, Math.min(1, frame.pedestal.ringGlow));
      ring.scale.setScalar(frame.pedestal.ringScale);
      gl.render(scene, camera);
      if (status !== "ready") status = "ready";
    },
    dispose() {
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      fallback?.dispose();
      fallback = null;
      if (!stage) return;
      stage.motion.dispose();
      stage.scene.remove(stage.ring);
      stage.ring.geometry.dispose();
      (stage.ring.material as THREE.Material).dispose();
      stage.environment.dispose();
      stage.scene.remove(stage.vrm.scene);
      VRMUtils.deepDispose(stage.vrm.scene);
      stage.gl.dispose();
      stage = null;
    },
  };
}
