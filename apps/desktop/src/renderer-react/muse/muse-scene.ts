/**
 * Muse scene graph: procedural softbox lighting rig, room environment and the
 * per-frame pose application that turns a pure MusePoseFrame into transforms.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type {
  MuseMaterialFinish,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { createMuseFigure, type MuseFigure } from "./muse-figure.ts";
import { moodAccentColor } from "./muse-accent.ts";
import type { MusePalette } from "./muse-tokens.ts";

const TAU = Math.PI * 2;
// A gentle scale keeps the compact figurine large enough to read while the
// camera framing still leaves generous air above the crown and below the ring.
const FIGURE_SCALE = 1.12;

export interface MuseSceneBundle {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  figure: MuseFigure;
  dispose(): void;
}

export function createMuseScene(
  palette: MusePalette,
  finish: MuseMaterialFinish,
): MuseSceneBundle {
  const scene = new THREE.Scene();
  scene.background = null;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.26, 5.45);
  camera.lookAt(0, 0.08, 0);

  const key = new THREE.DirectionalLight(new THREE.Color(palette.porcelainShade), 2.2);
  key.position.set(-3, 4, 3);
  const fill = new THREE.DirectionalLight(new THREE.Color(palette.glassCyan), 0.7);
  fill.position.set(3, 1.5, 2.2);
  const rim = new THREE.DirectionalLight(new THREE.Color(palette.glassRim), 1.4);
  rim.position.set(0.4, 3, -4);
  scene.add(key, fill, rim);

  const figure = createMuseFigure(palette, finish);
  scene.add(figure.group);

  return {
    scene,
    camera,
    figure,
    dispose() {
      scene.remove(figure.group);
      figure.dispose();
    },
  };
}

/**
 * Install RoomEnvironment through PMREM for soft reflections. Returns the
 * render target so the caller can release it with the renderer.
 */
export function installRoomEnvironment(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
): { target: THREE.WebGLRenderTarget; dispose(): void } {
  const generator = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const target = generator.fromScene(room, 0.04);
  scene.environment = target.texture;
  room.dispose();
  generator.dispose();
  return {
    target,
    dispose() {
      target.dispose();
      scene.environment = null;
    },
  };
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Apply one deterministic pose frame to the figurine transforms and materials. */
export function applyMusePose(
  figure: MuseFigure,
  frame: MusePoseFrame,
  palette: MusePalette,
): void {
  const accent = new THREE.Color(moodAccentColor(frame.state, palette));

  figure.headPivot.rotation.x = frame.head.pitch * 0.6;
  figure.headPivot.rotation.y = frame.head.yaw * 0.7;
  figure.headPivot.rotation.z = frame.head.roll * 0.5;

  const forward = frame.state === "listening" ? 0.5 : frame.state === "curious" ? 0.25 : 0;
  figure.earLeft.rotation.y = -0.35 + forward;
  figure.earRight.rotation.y = 0.35 - forward;

  const openness = clamp(frame.eyes.openness, 0.06, 1.15);
  figure.eyeLeft.scale.y = openness;
  figure.eyeRight.scale.y = openness;
  (figure.eyeLeft.material as THREE.MeshStandardMaterial).emissive.copy(accent);
  (figure.eyeRight.material as THREE.MeshStandardMaterial).emissive.copy(accent);

  figure.group.position.y = frame.body.bob * 0.35;
  figure.group.rotation.z = frame.body.tilt * 0.12;
  figure.group.scale.set(
    FIGURE_SCALE,
    FIGURE_SCALE * (1 + frame.body.breathe * 0.02),
    FIGURE_SCALE,
  );

  const glow = frame.chestCore.glow;
  const coreMat = figure.coreMesh.material;
  coreMat.emissive.copy(accent);
  coreMat.color.copy(accent);
  coreMat.emissiveIntensity = 0.4 + glow * 1.6 + frame.chestCore.pulse * 0.4;
  figure.coreLight.color.copy(accent);
  figure.coreLight.intensity = 0.4 + glow * 1.8;

  figure.armLeft.rotation.x = -frame.arms.leftPitch * 1.05;
  figure.armLeft.rotation.z = frame.arms.leftRoll;
  figure.armRight.rotation.x = -frame.arms.rightPitch * 1.05;
  figure.armRight.rotation.z = frame.arms.rightRoll;

  figure.ringPivot.scale.setScalar(frame.pedestal.ringScale);
  figure.ringPivot.rotation.y = frame.pedestal.spin;
  const ringMat = figure.ringMesh.material;
  ringMat.emissive.copy(accent);
  ringMat.color.copy(accent);
  ringMat.emissiveIntensity = 0.5 + frame.pedestal.ringGlow * 1.8;

  figure.particles.rotation.y = frame.particles.phase * TAU;
  figure.particles.material.color.copy(accent);
  figure.particles.material.opacity = clamp(frame.particles.opacity, 0, 1);

  const orbitMat = figure.orbitalHalo.material;
  orbitMat.emissive.copy(accent);
  orbitMat.color.copy(accent);
  orbitMat.emissiveIntensity = 0.5 + clamp(frame.particles.opacity, 0, 1) * 1.1;
  figure.orbitalHalo.rotation.set(1.15, frame.particles.phase * TAU * 0.5, 0.5);
}
