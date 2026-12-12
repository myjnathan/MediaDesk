/** Pure domain types for the Muse 3D companion figurine. No DOM, no Electron. */

export type MuseMoodState =
  | "idle"
  | "curious"
  | "listening"
  | "thinking"
  | "writing"
  | "syncing"
  | "celebrating"
  | "alert"
  | "sleeping";

export type MuseMaterialFinish = "porcelain" | "liquid-glass" | "graphite";

/** Switchable fluffy animal companions rendered by the Option A sprite engine. */
export type MusePetSkin = "red-panda" | "sea-otter" | "ragdoll-kitten";

export type MuseStageMode = "hero" | "dock" | "corner" | "studio";

/** Normalised pointer position in [-1, 1] on both axes, relative to the stage. */
export interface MuseCursor {
  x: number;
  y: number;
}

/** User drag sample; `deltaX` and `velocity` are in radians / radians per second. */
export interface MuseDragState {
  active: boolean;
  deltaX: number;
  velocity: number;
}

export type MuseInteractionEvent =
  | { type: "agent-prompt" }
  | { type: "agent-stream" }
  | { type: "agent-complete" }
  | { type: "agent-abort" }
  | { type: "tool-call"; tool: string }
  | { type: "editor-typing" }
  | { type: "editor-export"; kind: "card" | "zip" }
  | { type: "diff-applied" }
  | { type: "sync-start" }
  | { type: "sync-complete" }
  | { type: "alert"; reason: string }
  | { type: "alert-dismiss" }
  | { type: "listen-start" }
  | { type: "listen-end" }
  | { type: "poke" }
  | { type: "pet" }
  | { type: "sleep" };

export interface MuseStateSnapshot {
  mood: MuseMoodState;
  previousMood: MuseMoodState;
  enteredAt: number;
  lastEventAt: number;
  transientUntil: number;
  alertReason: string | null;
  interactionCount: number;
}

export interface MuseSpringState {
  position: number;
  velocity: number;
}

export interface MuseSpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

export interface MuseTransitionEdge {
  from: MuseMoodState;
  to: MuseMoodState;
  trigger: string;
  priority: number;
}

export interface MuseStateGraph {
  states: readonly MuseMoodState[];
  edges: readonly MuseTransitionEdge[];
  initialState: MuseMoodState;
}

export interface MuseGazeTarget {
  x: number;
  y: number;
}

export interface MusePoseHead {
  pitch: number;
  yaw: number;
  roll: number;
}

export interface MusePoseBody {
  bob: number;
  tilt: number;
  breathe: number;
}

export interface MusePoseEyes {
  openness: number;
  blink: number;
  smile: number;
  focus: number;
}

export interface MusePoseChestCore {
  glow: number;
  pulse: number;
}

export interface MusePoseArms {
  leftPitch: number;
  leftRoll: number;
  rightPitch: number;
  rightRoll: number;
  wave: number;
}

export interface MusePoseParticles {
  phase: number;
  opacity: number;
  drift: number;
}

export interface MusePosePedestal {
  ringScale: number;
  ringGlow: number;
  spin: number;
}

export interface MusePoseFrame {
  state: MuseMoodState;
  elapsedMs: number;
  head: MusePoseHead;
  body: MusePoseBody;
  eyes: MusePoseEyes;
  chestCore: MusePoseChestCore;
  arms: MusePoseArms;
  particles: MusePoseParticles;
  pedestal: MusePosePedestal;
  gaze: MuseGazeTarget;
  orbitAngle: number;
  reducedMotion: boolean;
}

export interface MusePoseInput {
  state: MuseMoodState;
  elapsedMs: number;
  cursor?: MuseCursor | null;
  drag?: MuseDragState | null;
  reducedMotion?: boolean;
  orbitAngle?: number;
}

/** Per-mood choreography amplitudes consumed by the deterministic pose solver. */
export interface MuseStateMotion {
  headPitch: number;
  headYaw: number;
  headRoll: number;
  headOscillation: number;
  bodyBob: number;
  bodyTilt: number;
  breathe: number;
  eyeOpenness: number;
  eyeSmile: number;
  eyeFocus: number;
  coreGlow: number;
  corePulse: number;
  armLift: number;
  armWave: number;
  particleOpacity: number;
  particleDrift: number;
  ringScale: number;
  ringGlow: number;
  ringSpin: number;
  blinkIntervalMs: number;
}
