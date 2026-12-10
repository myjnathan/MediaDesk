/**
 * Muse scene graph: warm creamy key light, cool ice-blue fill and a strong
 * backlit hair-rim that makes the fur shells glow, plus deterministic pose
 * choreography. applyMusePose reads only the pure MusePoseFrame, so a frozen
 * reduced-motion frame paints pixel-identically forever.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type {
  MuseMaterialFinish,
  MuseMoodState,
  MusePoseFrame,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import { createMuseFigure, type MuseFigure } from "./muse-figure.ts";
import { moodAccentColor } from "./muse-accent.ts";
import { MUSE_STAR_Y } from "./muse-props.ts";
import type { MusePalette } from "./muse-tokens.ts";

const TAU = Math.PI * 2;
// Slightly larger than 1 so the whole fluffy lamb reads with generous studio
// padding while the hero canvas still clears its non-blank coverage floor.
const FIGURE_SCALE = 1.07;
const ORBIT_RADIUS = 5.15;
const CAMERA_HEIGHT = 0.18;
const LOOK_AT_Y = 0.08;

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
  camera.position.set(0, CAMERA_HEIGHT, ORBIT_RADIUS);
  camera.lookAt(0, LOOK_AT_Y, 0);

  const key = new THREE.DirectionalLight(new THREE.Color(palette.fleece), 2.4);
  key.position.set(-3, 4, 3);
  const fill = new THREE.DirectionalLight(new THREE.Color(palette.glassCyan), 0.9);
  fill.position.set(3, 1.6, 2.4);
  const rim = new THREE.DirectionalLight(new THREE.Color(palette.glassRim), 2.1);
  rim.position.set(0.4, 3, -4.2);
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

interface EarPose {
  leftX: number;
  leftZ: number;
  rightX: number;
  rightZ: number;
}

// Positive Z swings the left ear outward, negative the right. The idle rest
// droops both lop ears ~54 degrees below horizontal so the full fluffy ears
// stay inside the Motion Studio center panel.
const EAR_REST = 2.51;

function earPoseFor(state: MuseMoodState): EarPose {
  switch (state) {
    // Right ear perks up (~1.8 rad from the flopped rest) for the F2 silhouette.
    case "thinking":
      return { leftX: 0.04, leftZ: EAR_REST, rightX: 0.04, rightZ: -0.8 };
    case "listening":
      return { leftX: 0.02, leftZ: EAR_REST - 0.03, rightX: 0.02, rightZ: -(EAR_REST - 0.03) };
    case "curious":
      return { leftX: 0.04, leftZ: EAR_REST - 0.06, rightX: 0.04, rightZ: -(EAR_REST - 0.06) };
    case "writing":
      return { leftX: 0.1, leftZ: EAR_REST + 0.04, rightX: 0.1, rightZ: -(EAR_REST + 0.04) };
    // Both floppy ears lift cheerfully upward.
    case "celebrating":
      return { leftX: 0.12, leftZ: 0.55, rightX: 0.12, rightZ: -0.55 };
    case "alert":
      return { leftX: 0.05, leftZ: 0.8, rightX: 0.05, rightZ: -0.8 };
    case "sleeping":
      return { leftX: 0, leftZ: EAR_REST + 0.17, rightX: 0, rightZ: -(EAR_REST + 0.17) };
    case "syncing":
      return { leftX: 0.03, leftZ: EAR_REST - 0.02, rightX: 0.03, rightZ: -(EAR_REST - 0.02) };
    case "idle":
    default:
      return { leftX: 0, leftZ: EAR_REST, rightX: 0, rightZ: -EAR_REST };
  }
}

/** Apply one deterministic pose frame to the fluffy lamb and its accessories. */
export function applyMusePose(
  figure: MuseFigure,
  frame: MusePoseFrame,
  palette: MusePalette,
): void {
  const state = frame.state;
  const accent = new THREE.Color(moodAccentColor(state, palette));
  const phase = frame.particles.phase * TAU;

  figure.headPivot.rotation.set(
    frame.head.pitch * 0.55,
    frame.head.yaw * 0.7,
    frame.head.roll * 0.5,
  );

  const ears = earPoseFor(state);
  const sway = frame.head.roll * 0.25 + frame.body.tilt * 0.12;
  figure.earLeft.rotation.set(ears.leftX, sway * 0.6, ears.leftZ + sway * 0.3);
  figure.earRight.rotation.set(ears.rightX, sway * 0.6, ears.rightZ + sway * 0.3);

  const happy = state === "celebrating" || state === "sleeping";
  const openness = clamp(frame.eyes.openness, 0.02, 1.15);
  const eyeWidth = state === "alert" ? 1.12 : 1;
  figure.eyeLeft.visible = !happy;
  figure.eyeRight.visible = !happy;
  figure.eyeLeft.scale.set(eyeWidth, openness, 1);
  figure.eyeRight.scale.set(eyeWidth, openness, 1);
  figure.happyEyeLeft.visible = happy;
  figure.happyEyeRight.visible = happy;

  figure.group.position.y = frame.body.bob * 0.32 + (state === "syncing" ? 0.05 : 0);
  figure.group.rotation.z = frame.body.tilt * 0.1;
  figure.group.scale.set(
    FIGURE_SCALE,
    FIGURE_SCALE * (1 + frame.body.breathe * 0.018),
    FIGURE_SCALE,
  );

  const tap = state === "writing" ? Math.sin(phase * 2) : 0;
  figure.armLeft.rotation.set(-frame.arms.leftPitch * 0.9 + tap * 0.2, 0, frame.arms.leftRoll * 0.6 - 0.08);
  figure.armRight.rotation.set(-frame.arms.rightPitch * 0.9 - tap * 0.2, 0, frame.arms.rightRoll * 0.6 + 0.08);

  const dangle = Math.sin(phase) * 0.08;
  figure.footLeft.rotation.set(dangle + frame.body.tilt * 0.2, 0, 0.05);
  figure.footRight.rotation.set(-dangle + frame.body.tilt * 0.2, 0, -0.05);

  figure.tailPivot.rotation.y = Math.sin(phase) * 0.4 + frame.body.tilt * 0.3;
  figure.tailPivot.rotation.x = frame.head.pitch * 0.12;

  figure.starPivot.position.y = MUSE_STAR_Y + frame.body.bob * 0.14;
  figure.starPivot.rotation.set(
    state === "curious" ? 0.16 : 0,
    frame.pedestal.spin * 0.9,
    state === "thinking" ? 0.12 : 0,
  );
  const coreMat = figure.coreMesh.material;
  coreMat.color.copy(accent);
  coreMat.emissive.copy(accent);
  coreMat.emissiveIntensity = 0.35 + frame.chestCore.glow * 1.4 + frame.chestCore.pulse * 0.3;
  figure.coreLight.color.copy(accent);
  figure.coreLight.intensity = 0.35 + frame.chestCore.glow * 1.5;

  figure.ringPivot.scale.setScalar(frame.pedestal.ringScale);
  figure.ringPivot.rotation.set(
    state === "thinking" ? 0.18 : 0,
    frame.pedestal.spin * 0.6,
    0,
  );
  const ringMat = figure.ringMesh.material;
  ringMat.emissive.copy(accent);
  ringMat.emissiveIntensity = 0.25 + frame.pedestal.ringGlow * 1.5;

  figure.particles.rotation.y = phase;
  figure.particles.material.color.copy(accent);
  figure.particles.material.opacity = clamp(frame.particles.opacity, 0, 1);
  // Horizontal shimmer that hugs the floating collar ring; it only glows during
  // syncing/celebrating so it never slices diagonally across the face.
  figure.orbitalHalo.rotation.set(Math.PI / 2, phase * 0.5, 0);
  const haloMat = figure.orbitalHalo.material;
  const haloActive = state === "syncing" || state === "celebrating";
  const haloPower = haloActive ? 0.4 + clamp(frame.particles.opacity, 0, 1) * 1.2 : 0;
  haloMat.emissive.copy(accent);
  haloMat.color.copy(accent);
  haloMat.opacity = haloActive ? 0.18 + clamp(frame.particles.opacity, 0, 1) * 0.22 : 0;
  haloMat.emissiveIntensity = haloPower;

  const writing = state === "writing";
  figure.writingKeys.visible = writing;
  if (writing) {
    figure.writingKeys.children.forEach((child, index) => {
      const press = 0.5 + 0.5 * Math.sin(phase * 2 - index * 0.7);
      child.position.y = -press * 0.02;
      child.scale.y = 1 - press * 0.28;
    });
  }

  const thinking = state === "thinking";
  figure.thoughtBubbles.visible = thinking;
  if (thinking) {
    figure.thoughtBubbles.children.forEach((child, index) => {
      const baseY = typeof child.userData.baseY === "number" ? child.userData.baseY : 0;
      child.position.set(
        0.01 + Math.cos(phase * 0.8 + index) * 0.012 + index * 0.006,
        baseY + Math.sin(phase + index * 1.2) * 0.018,
        child.position.z,
      );
      child.scale.setScalar(0.9 + 0.1 * Math.sin(phase + index));
    });
  }
}
