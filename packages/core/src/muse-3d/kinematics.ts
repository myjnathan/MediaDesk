import type {
  MuseCursor,
  MuseDragState,
  MuseGazeTarget,
  MuseMoodState,
  MusePoseFrame,
  MusePoseInput,
  MuseSpringConfig,
  MuseSpringState,
  MuseStateMotion,
} from "./types.ts";

const TAU = Math.PI * 2;

export const MUSE_STATE_SPRINGS: Record<MuseMoodState, MuseSpringConfig> = {
  idle: { stiffness: 120, damping: 18, mass: 1 },
  curious: { stiffness: 160, damping: 16, mass: 1 },
  listening: { stiffness: 140, damping: 20, mass: 1 },
  thinking: { stiffness: 90, damping: 14, mass: 1 },
  writing: { stiffness: 110, damping: 16, mass: 1 },
  syncing: { stiffness: 100, damping: 15, mass: 1 },
  celebrating: { stiffness: 220, damping: 12, mass: 0.9 },
  alert: { stiffness: 320, damping: 10, mass: 0.8 },
  sleeping: { stiffness: 60, damping: 22, mass: 1.2 },
};

export const MUSE_ORBIT_SPRING: MuseSpringConfig = {
  stiffness: 90,
  damping: 14,
  mass: 1,
};

export const MUSE_STATE_MOTION: Record<MuseMoodState, MuseStateMotion> = {
  idle: {
    headPitch: 0.02, headYaw: 0, headRoll: 0, headOscillation: 0.04,
    bodyBob: 0.02, bodyTilt: 0, breathe: 0.5,
    eyeOpenness: 0.82, eyeSmile: 0.25, eyeFocus: 0.35,
    coreGlow: 0.35, corePulse: 0.18,
    armLift: 0.1, armWave: 0.05,
    particleOpacity: 0.18, particleDrift: 0.15,
    ringScale: 1, ringGlow: 0.3, ringSpin: 0.25,
    blinkIntervalMs: 4200,
  },
  curious: {
    headPitch: 0.06, headYaw: 0.12, headRoll: 0.06, headOscillation: 0.08,
    bodyBob: 0.03, bodyTilt: 0.05, breathe: 0.6,
    eyeOpenness: 0.95, eyeSmile: 0.5, eyeFocus: 0.6,
    coreGlow: 0.45, corePulse: 0.3,
    armLift: 0.2, armWave: 0.15,
    particleOpacity: 0.35, particleDrift: 0.35,
    ringScale: 1.04, ringGlow: 0.45, ringSpin: 0.5,
    blinkIntervalMs: 3200,
  },
  listening: {
    headPitch: 0.02, headYaw: 0.06, headRoll: -0.04, headOscillation: 0.03,
    bodyBob: 0.015, bodyTilt: -0.04, breathe: 0.5,
    eyeOpenness: 0.75, eyeSmile: 0.4, eyeFocus: 0.8,
    coreGlow: 0.5, corePulse: 0.25,
    armLift: 0.15, armWave: 0.1,
    particleOpacity: 0.25, particleDrift: 0.2,
    ringScale: 1.02, ringGlow: 0.5, ringSpin: 0.35,
    blinkIntervalMs: 5000,
  },
  thinking: {
    headPitch: -0.12, headYaw: 0.18, headRoll: 0.1, headOscillation: 0.05,
    bodyBob: 0.03, bodyTilt: 0.06, breathe: 0.55,
    eyeOpenness: 0.55, eyeSmile: 0.15, eyeFocus: 0.9,
    coreGlow: 0.6, corePulse: 0.45,
    armLift: 0.55, armWave: 0.05,
    particleOpacity: 0.3, particleDrift: 0.4,
    ringScale: 1, ringGlow: 0.55, ringSpin: 0.7,
    blinkIntervalMs: 6000,
  },
  writing: {
    headPitch: 0.14, headYaw: -0.16, headRoll: -0.08, headOscillation: 0.07,
    bodyBob: 0.02, bodyTilt: -0.03, breathe: 0.6,
    eyeOpenness: 0.6, eyeSmile: 0.3, eyeFocus: 0.95,
    coreGlow: 0.55, corePulse: 0.5,
    armLift: 0.5, armWave: 0.12,
    particleOpacity: 0.32, particleDrift: 0.5,
    ringScale: 1, ringGlow: 0.5, ringSpin: 0.85,
    blinkIntervalMs: 5200,
  },
  syncing: {
    headPitch: 0, headYaw: 0, headRoll: 0, headOscillation: 0.035,
    bodyBob: 0.025, bodyTilt: 0, breathe: 0.5,
    eyeOpenness: 0.7, eyeSmile: 0.35, eyeFocus: 0.7,
    coreGlow: 0.7, corePulse: 0.6,
    armLift: 0.35, armWave: 0.2,
    particleOpacity: 0.45, particleDrift: 0.6,
    ringScale: 1.06, ringGlow: 0.7, ringSpin: 1.2,
    blinkIntervalMs: 4600,
  },
  celebrating: {
    headPitch: -0.08, headYaw: 0, headRoll: 0, headOscillation: 0.12,
    bodyBob: 0.07, bodyTilt: 0, breathe: 0.8,
    eyeOpenness: 1, eyeSmile: 1, eyeFocus: 0.5,
    coreGlow: 0.95, corePulse: 0.85,
    armLift: 0.9, armWave: 0.9,
    particleOpacity: 0.85, particleDrift: 0.9,
    ringScale: 1.12, ringGlow: 0.95, ringSpin: 1.6,
    blinkIntervalMs: 2400,
  },
  alert: {
    headPitch: -0.18, headYaw: 0, headRoll: 0, headOscillation: 0.16,
    bodyBob: 0.04, bodyTilt: 0, breathe: 0.4,
    eyeOpenness: 1, eyeSmile: 0, eyeFocus: 0.95,
    coreGlow: 0.8, corePulse: 0.9,
    armLift: 1, armWave: 0.4,
    particleOpacity: 0.7, particleDrift: 1,
    ringScale: 1.08, ringGlow: 0.85, ringSpin: 0.2,
    blinkIntervalMs: 2000,
  },
  sleeping: {
    headPitch: 0.2, headYaw: 0, headRoll: 0.12, headOscillation: 0.02,
    bodyBob: 0.006, bodyTilt: 0.1, breathe: 0.25,
    eyeOpenness: 0.05, eyeSmile: 0, eyeFocus: 0,
    coreGlow: 0.15, corePulse: 0.08,
    armLift: 0, armWave: 0,
    particleOpacity: 0.08, particleDrift: 0.05,
    ringScale: 0.96, ringGlow: 0.15, ringSpin: 0.08,
    blinkIntervalMs: 8000,
  },
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function finite(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Wrap radians into (-PI, PI]. */
function normalizeAngle(angle: number): number {
  const wrapped = (((angle + Math.PI) % TAU) + TAU) % TAU - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

function wave(elapsedMs: number, hz: number, phase: number): number {
  return Math.sin((elapsedMs / 1000) * TAU * hz + phase);
}

function blinkFactor(elapsedMs: number, intervalMs: number): number {
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return 0;
  const cycle = ((elapsedMs % intervalMs) + intervalMs) % intervalMs;
  const windowMs = Math.min(180, intervalMs * 0.08);
  if (cycle < intervalMs - windowMs) return 0;
  const progress = (cycle - (intervalMs - windowMs)) / windowMs;
  return Math.sin(progress * Math.PI);
}

/** Semi-implicit Euler damped harmonic spring. dt is clamped for stability. */
export function stepSpring(
  state: MuseSpringState,
  target: number,
  config: MuseSpringConfig,
  dtSeconds: number,
): MuseSpringState {
  const dt = clamp(finite(dtSeconds, 0), 0, 0.1);
  if (dt === 0) return { position: state.position, velocity: state.velocity };
  const stiffness = Math.max(0, finite(config.stiffness, 0));
  const damping = Math.max(0, finite(config.damping, 0));
  const mass = Math.max(0.000001, finite(config.mass, 1));
  const acceleration =
    (-stiffness * (state.position - target) - damping * state.velocity) / mass;
  const velocity = state.velocity + acceleration * dt;
  return { position: state.position + velocity * dt, velocity };
}

/** Rotate the cursor target opposite the orbit so gaze follows the world. */
export function solveGazeTarget(
  cursor: MuseCursor | null | undefined,
  orbitAngle = 0,
): MuseGazeTarget {
  if (!cursor || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) {
    return { x: 0, y: 0 };
  }
  const orbit = normalizeAngle(finite(orbitAngle, 0));
  const cos = Math.cos(-orbit);
  const sin = Math.sin(-orbit);
  const x = clamp(cursor.x, -1, 1);
  const y = clamp(cursor.y, -1, 1);
  return {
    x: clamp(x * cos - y * sin, -1, 1),
    y: clamp(x * sin + y * cos, -1, 1),
  };
}

export interface MuseOrbitOptions {
  locked: boolean;
  reducedMotion: boolean;
  dtSeconds: number;
}

/** Apply a drag frame, then spring back to the front unless orbit-locked. */
export function stepOrbitAngle(
  state: MuseSpringState,
  dragDelta: number,
  dragActive: boolean,
  options: MuseOrbitOptions,
): MuseSpringState {
  const dt = Math.max(0, finite(options.dtSeconds, 0));
  if (dragActive) {
    const delta = finite(dragDelta, 0);
    return {
      position: normalizeAngle(state.position + delta),
      velocity: clamp(dt > 0 ? delta / dt : 0, -12, 12),
    };
  }
  if (options.locked) {
    return { position: normalizeAngle(state.position), velocity: 0 };
  }
  if (options.reducedMotion) return { position: 0, velocity: 0 };
  const next = stepSpring(state, 0, MUSE_ORBIT_SPRING, dt);
  return { position: normalizeAngle(next.position), velocity: next.velocity };
}

/**
 * Deterministically solve one animation frame for any mood/elapsed/cursor/drag.
 * Pure: identical inputs always produce identical output.
 */
export function solveMusePose(input: MusePoseInput): MusePoseFrame {
  const motion = MUSE_STATE_MOTION[input.state];
  const spring = MUSE_STATE_SPRINGS[input.state];
  const elapsedMs = Math.max(0, finite(input.elapsedMs, 0));
  const reducedMotion = input.reducedMotion === true;
  const orbitAngle = normalizeAngle(finite(input.orbitAngle, 0));
  const cursor: MuseCursor | null = input.cursor ?? null;
  const drag: MuseDragState | null = input.drag ?? null;
  const gaze = solveGazeTarget(cursor, orbitAngle);
  const motionScale = reducedMotion ? 0 : 1;
  const swayHz = 0.55 + spring.stiffness / 520;
  const osc = wave(elapsedMs, swayHz, 0.4) * motion.headOscillation * motionScale;
  const dragTilt =
    drag && drag.active ? clamp(finite(drag.velocity, 0), -1, 1) * 0.22 : 0;
  const blink = reducedMotion ? 0 : blinkFactor(elapsedMs, motion.blinkIntervalMs);
  const gazeWeight = reducedMotion ? 0.12 : 0.38;
  const breathe =
    motion.breathe * (0.5 + 0.5 * wave(elapsedMs, 0.26, 1.1)) * motionScale;
  const bob =
    motion.bodyBob *
    (0.5 + 0.5 * wave(elapsedMs, 0.7 + swayHz * 0.2, 0)) *
    motionScale;
  const corePulse = clamp01(
    motion.corePulse * (reducedMotion ? 0.6 : 0.55 + 0.45 * wave(elapsedMs, 1.1, 0.8)),
  );
  const leftWave = wave(elapsedMs, 2.1, 0.2) * motion.armWave * motionScale;
  const rightWave = wave(elapsedMs, 2.1, Math.PI + 0.2) * motion.armWave * motionScale;
  const armWave = clamp01(
    motion.armWave * (0.55 + 0.45 * Math.abs(wave(elapsedMs, 1.6, 0.9))) * motionScale,
  );
  const particlePhase = reducedMotion
    ? 0
    : ((elapsedMs / 1000) * motion.particleDrift) % 1;
  const particleOpacity = clamp01(
    motion.particleOpacity *
      (reducedMotion ? 0.7 : 0.7 + 0.3 * wave(elapsedMs, 0.7, 0.2)),
  );
  const ringScale = motion.ringScale + (reducedMotion ? 0 : 0.02 * wave(elapsedMs, 0.8, 0.5));
  const ringGlow = clamp01(
    motion.ringGlow + (reducedMotion ? 0 : 0.1 * wave(elapsedMs, 0.6, 1.1)),
  );
  return {
    state: input.state,
    elapsedMs,
    head: {
      pitch: clamp(motion.headPitch + gaze.y * gazeWeight + osc * 0.6, -1, 1),
      yaw: clamp(motion.headYaw + gaze.x * (gazeWeight + 0.1) + osc, -1.2, 1.2),
      roll: clamp(motion.headRoll + dragTilt + osc * 0.4, -1, 1),
    },
    body: {
      bob: clamp(bob, 0, 0.25),
      tilt: clamp(motion.bodyTilt + dragTilt * 0.5 + gaze.x * 0.04, -1, 1),
      breathe: clamp01(breathe),
    },
    eyes: {
      openness: clamp01(motion.eyeOpenness * (1 - 0.92 * blink)),
      blink: clamp01(blink),
      smile: clamp01(motion.eyeSmile),
      focus: clamp01(motion.eyeFocus),
    },
    chestCore: {
      glow: clamp01(
        motion.coreGlow + (reducedMotion ? 0 : 0.12 * wave(elapsedMs, 0.5, 0.4)),
      ),
      pulse: corePulse,
    },
    arms: {
      leftPitch: clamp(motion.armLift * 0.6 + leftWave * 0.15, -1, 1.5),
      leftRoll: clamp(-0.18 - leftWave * 0.45, -1.5, 1.5),
      rightPitch: clamp(motion.armLift * 0.6 - rightWave * 0.15, -1, 1.5),
      rightRoll: clamp(0.18 + rightWave * 0.45, -1.5, 1.5),
      wave: armWave,
    },
    particles: {
      phase: clamp01(particlePhase),
      opacity: particleOpacity,
      drift: clamp01(motion.particleDrift),
    },
    pedestal: {
      ringScale: clamp(ringScale, 0.8, 1.4),
      ringGlow,
      spin: normalizeAngle(
        reducedMotion ? orbitAngle : (elapsedMs / 1000) * motion.ringSpin + orbitAngle,
      ),
    },
    gaze,
    orbitAngle,
    reducedMotion,
  };
}
