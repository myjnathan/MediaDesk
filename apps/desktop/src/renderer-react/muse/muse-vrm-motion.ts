/**
 * Drives the VRM: nine mood clips with 0.35s crossfades, the canonical preset
 * expressions layered on top, pointer gaze through a look-at target, and a
 * fully deterministic freeze when reduced motion is on (clip held at t=0, no
 * blink pulse, centred gaze, reset spring bones).
 */
import * as THREE from "three";
import type { VRM } from "@pixiv/three-vrm";
import { createVRMAnimationClip, type VRMAnimation } from "@pixiv/three-vrm-animation";
import type {
  MuseGazeTarget,
  MuseMoodState,
} from "../../../../../packages/core/src/muse-3d/types.ts";
import type { MuseAssetName } from "../../shared/muse-assets.ts";
import type { MuseVrmFraming } from "./muse-vrm-framing.ts";
import {
  MUSE_CROSSFADE_SECONDS,
  MUSE_MOOD_CLIPS,
  MUSE_MOOD_TIME_SCALE,
  museBlinkWeight,
  museExpressionWeights,
  type MuseExpressionPreset,
} from "./muse-vrm-map.ts";

const EXPRESSION_PRESETS: readonly MuseExpressionPreset[] = [
  "happy",
  "relaxed",
  "angry",
  "sad",
  "surprised",
  "blink",
];

const GAZE_DEPTH = 0.95;

export interface MuseVrmMotion {
  update(
    mood: MuseMoodState,
    elapsedMs: number,
    reducedMotion: boolean,
    gaze: MuseGazeTarget,
    dtSeconds: number,
  ): void;
  dispose(): void;
}

export function createMuseVrmMotion(
  vrm: VRM,
  animations: ReadonlyMap<MuseAssetName, VRMAnimation>,
  framing: MuseVrmFraming,
  parent: THREE.Object3D,
): MuseVrmMotion {
  const mixer = new THREE.AnimationMixer(vrm.scene);
  const actions = new Map<MuseAssetName, THREE.AnimationAction>();
  for (const [name, animation] of animations) {
    const action = mixer.clipAction(createVRMAnimationClip(animation, vrm));
    action.setLoop(THREE.LoopRepeat, Number.POSITIVE_INFINITY);
    actions.set(name, action);
  }

  // The target lives in world space in front of the avatar; after rotateVRM0
  // every VRM faces +Z, so the camera looks the avatar in the eyes.
  const lookTarget = new THREE.Object3D();
  lookTarget.position.set(0, framing.lookAtY + 0.1, GAZE_DEPTH);
  parent.add(lookTarget);
  if (vrm.lookAt) vrm.lookAt.target = lookTarget;

  let current: THREE.AnimationAction | null = null;
  let frozen = false;

  function applyExpressions(mood: MuseMoodState, blink: number): void {
    const manager = vrm.expressionManager;
    if (!manager) return;
    const weights = museExpressionWeights(mood, blink);
    for (const preset of EXPRESSION_PRESETS) {
      manager.setValue(preset, weights[preset] ?? 0);
    }
  }

  function aim(gaze: MuseGazeTarget, reduced: boolean): void {
    if (!vrm.lookAt) return;
    if (reduced) {
      lookTarget.position.set(0, framing.lookAtY + 0.1, GAZE_DEPTH);
      return;
    }
    lookTarget.position.set(
      gaze.x * 0.6,
      framing.lookAtY + 0.1 + gaze.y * 0.3,
      GAZE_DEPTH,
    );
  }

  function select(action: THREE.AnimationAction | null, reduced: boolean): void {
    if (!action || action === current) return;
    if (reduced) {
      for (const other of actions.values()) other.stop();
      action.reset();
      action.setEffectiveWeight(1);
      action.play();
      frozen = true;
    } else {
      action.enabled = true;
      action.setEffectiveWeight(1);
      action.reset().play();
      if (current) action.crossFadeFrom(current, MUSE_CROSSFADE_SECONDS, false);
    }
    current = action;
  }

  function update(
    mood: MuseMoodState,
    elapsedMs: number,
    reducedMotion: boolean,
    gaze: MuseGazeTarget,
    dtSeconds: number,
  ): void {
    const action = actions.get(MUSE_MOOD_CLIPS[mood]) ?? null;
    if (reducedMotion) {
      select(action, true);
      if (current) {
        current.paused = true;
        current.time = 0;
      }
      vrm.springBoneManager?.reset();
      applyExpressions(mood, 0);
      aim(gaze, true);
      mixer.update(0);
      vrm.update(0);
      return;
    }
    if (frozen && current) {
      current.paused = false;
      current.setEffectiveWeight(1);
      frozen = false;
    }
    select(action, false);
    if (current) current.setEffectiveTimeScale(MUSE_MOOD_TIME_SCALE[mood]);
    applyExpressions(mood, museBlinkWeight(elapsedMs));
    aim(gaze, false);
    mixer.update(dtSeconds);
    vrm.update(dtSeconds);
  }

  return {
    update,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(vrm.scene);
      parent.remove(lookTarget);
    },
  };
}
