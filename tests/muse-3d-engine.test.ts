import assert from "node:assert/strict";
import test from "node:test";
import {
  MUSE_INACTIVITY_TIMEOUT_MS,
  MUSE_MOOD_STATES,
  MUSE_ORBIT_SPRING,
  MUSE_STATE_GRAPH,
  MUSE_STATE_MOTION,
  MUSE_STATE_PRIORITY,
  MUSE_STATE_SPRINGS,
  createInitialMuseState,
  reduceMuseState,
  solveGazeTarget,
  solveMusePose,
  stepMuseTimers,
  stepOrbitAngle,
  stepSpring,
} from "../packages/core/src/muse-3d/index.ts";
import type {
  MuseInteractionEvent,
  MuseMoodState,
  MusePoseFrame,
  MuseSpringState,
  MuseStateSnapshot,
} from "../packages/core/src/muse-3d/index.ts";

function near(actual: number, expected: number, epsilon = 1e-9): boolean {
  return Math.abs(actual - expected) <= epsilon;
}

function pose(input: Parameters<typeof solveMusePose>[0]): MusePoseFrame {
  return solveMusePose(input);
}

test("MUSE_MOOD_STATES lists all nine moods exactly once", () => {
  assert.equal(MUSE_MOOD_STATES.length, 9);
  assert.deepEqual(new Set(MUSE_MOOD_STATES).size, 9);
  for (const mood of [
    "idle", "curious", "listening", "thinking", "writing",
    "syncing", "celebrating", "alert", "sleeping",
  ] as const) {
    assert.ok(MUSE_MOOD_STATES.includes(mood));
  }
});

test("MUSE_STATE_PRIORITY enforces alert > celebrating > work > attention > rest", () => {
  assert.ok(MUSE_STATE_PRIORITY.alert > MUSE_STATE_PRIORITY.celebrating);
  assert.ok(MUSE_STATE_PRIORITY.celebrating > MUSE_STATE_PRIORITY.thinking);
  assert.equal(MUSE_STATE_PRIORITY.thinking, MUSE_STATE_PRIORITY.writing);
  assert.equal(MUSE_STATE_PRIORITY.writing, MUSE_STATE_PRIORITY.syncing);
  assert.ok(MUSE_STATE_PRIORITY.thinking > MUSE_STATE_PRIORITY.listening);
  assert.equal(MUSE_STATE_PRIORITY.listening, MUSE_STATE_PRIORITY.curious);
  assert.ok(MUSE_STATE_PRIORITY.curious > MUSE_STATE_PRIORITY.idle);
  assert.ok(MUSE_STATE_PRIORITY.idle > MUSE_STATE_PRIORITY.sleeping);
});

test("MUSE_STATE_GRAPH is a complete, self-consistent diagram source", () => {
  assert.deepEqual(MUSE_STATE_GRAPH.states, MUSE_MOOD_STATES);
  assert.equal(MUSE_STATE_GRAPH.initialState, "idle");
  assert.ok(MUSE_STATE_GRAPH.edges.length >= 30);
  for (const edge of MUSE_STATE_GRAPH.edges) {
    assert.ok(MUSE_STATE_GRAPH.states.includes(edge.from));
    assert.ok(MUSE_STATE_GRAPH.states.includes(edge.to));
    assert.equal(edge.priority, MUSE_STATE_PRIORITY[edge.to]);
    assert.ok(edge.trigger.length > 0);
  }
  const touched = new Set<string>();
  for (const edge of MUSE_STATE_GRAPH.edges) {
    touched.add(edge.from);
    touched.add(edge.to);
  }
  assert.deepEqual([...touched].sort(), [...MUSE_MOOD_STATES].sort());
});

test("createInitialMuseState starts idle with a fresh inactivity clock", () => {
  const state = createInitialMuseState(1234);
  assert.equal(state.mood, "idle");
  assert.equal(state.previousMood, "idle");
  assert.equal(state.enteredAt, 1234);
  assert.equal(state.lastEventAt, 1234);
  assert.equal(state.transientUntil, 0);
  assert.equal(state.alertReason, null);
  assert.equal(state.interactionCount, 0);
  assert.equal(createInitialMuseState().lastEventAt, 0);
});

test("poke bursts into curious then expires back to idle", () => {
  const start = createInitialMuseState(1000);
  const poked = reduceMuseState(start, { type: "poke" }, 1000);
  assert.equal(poked.mood, "curious");
  assert.equal(poked.previousMood, "idle");
  assert.equal(poked.interactionCount, 1);
  assert.equal(poked.transientUntil, 2200);
  assert.equal(stepMuseTimers(poked, 2199).mood, "curious");
  const expired = stepMuseTimers(poked, 2200);
  assert.equal(expired.mood, "idle");
  assert.equal(expired.previousMood, "curious");
  assert.equal(expired.transientUntil, 0);
});

test("inactivity timeout sleeps passive moods only", () => {
  assert.equal(MUSE_INACTIVITY_TIMEOUT_MS, 60_000);
  const start = createInitialMuseState(0);
  const asleep = stepMuseTimers(start, MUSE_INACTIVITY_TIMEOUT_MS);
  assert.equal(asleep.mood, "sleeping");
  assert.equal(asleep.previousMood, "idle");
  const working = reduceMuseState(
    reduceMuseState(start, { type: "agent-prompt" }, 0),
    { type: "tool-call", tool: "search_drafts" },
    0,
  );
  const stillWorking = stepMuseTimers(working, MUSE_INACTIVITY_TIMEOUT_MS * 5);
  assert.equal(stillWorking.mood, "thinking");
});

test("higher-priority transient states block lower-priority events", () => {
  const thinking = reduceMuseState(
    createInitialMuseState(0),
    { type: "agent-prompt" },
    0,
  );
  const alert = reduceMuseState(thinking, { type: "alert", reason: "boom" }, 10);
  assert.equal(alert.mood, "alert");
  assert.equal(alert.alertReason, "boom");
  const poked = reduceMuseState(alert, { type: "poke" }, 20);
  assert.equal(poked.mood, "alert");
  assert.equal(poked.lastEventAt, 20);
  assert.equal(poked.interactionCount, 3);
  assert.equal(poked.alertReason, "boom");

  const celebrating = reduceMuseState(thinking, { type: "agent-complete" }, 30);
  assert.equal(celebrating.mood, "celebrating");
  const typed = reduceMuseState(celebrating, { type: "editor-typing" }, 40);
  assert.equal(typed.mood, "celebrating");
});

test("explicit lifecycle events force through lower-priority moods", () => {
  const thinking = reduceMuseState(
    createInitialMuseState(0),
    { type: "agent-prompt" },
    0,
  );
  const aborted = reduceMuseState(thinking, { type: "agent-abort" }, 5);
  assert.equal(aborted.mood, "idle");
  assert.equal(aborted.previousMood, "thinking");

  const alert = reduceMuseState(
    createInitialMuseState(0),
    { type: "alert", reason: "network" },
    0,
  );
  const dismissed = reduceMuseState(alert, { type: "alert-dismiss" }, 5);
  assert.equal(dismissed.mood, "idle");
  assert.equal(dismissed.alertReason, null);

  const listening = reduceMuseState(
    createInitialMuseState(0),
    { type: "listen-start" },
    0,
  );
  assert.equal(listening.mood, "listening");
  assert.equal(
    reduceMuseState(listening, { type: "listen-end" }, 5).mood,
    "idle",
  );
});

test("same-mood events extend transients without resetting entry time", () => {
  const thinking = reduceMuseState(
    createInitialMuseState(0),
    { type: "agent-prompt" },
    0,
  );
  const celebrated = reduceMuseState(thinking, { type: "agent-complete" }, 0);
  assert.equal(celebrated.enteredAt, 0);
  const petted = reduceMuseState(celebrated, { type: "pet" }, 1000);
  assert.equal(petted.mood, "celebrating");
  assert.equal(petted.enteredAt, 0);
  assert.equal(petted.transientUntil, 2500);
});

test("celebrating and alert transients expire; alerts resume interrupted work", () => {
  const thinking = reduceMuseState(
    createInitialMuseState(0),
    { type: "agent-prompt" },
    0,
  );
  const celebration = reduceMuseState(thinking, { type: "sync-complete" }, 0);
  assert.equal(celebration.mood, "celebrating");
  assert.equal(stepMuseTimers(celebration, 2400).mood, "idle");

  const alert = reduceMuseState(thinking, { type: "alert", reason: "x" }, 0);
  const resumed = stepMuseTimers(alert, 6000);
  assert.equal(resumed.mood, "thinking");
  assert.equal(resumed.alertReason, null);
});

test("every interaction event shape reduces deterministically", () => {
  const events: MuseInteractionEvent[] = [
    { type: "agent-stream" }, { type: "tool-call", tool: "read_draft" },
    { type: "editor-typing" }, { type: "editor-export", kind: "zip" },
    { type: "diff-applied" }, { type: "sync-start" }, { type: "sync-complete" },
    { type: "pet" }, { type: "listen-start" }, { type: "poke" },
  ];
  for (const event of events) {
    const once = reduceMuseState(createInitialMuseState(0), event, 100);
    const twice = reduceMuseState(createInitialMuseState(0), event, 100);
    assert.deepEqual(once, twice);
    assert.ok(MUSE_MOOD_STATES.includes(once.mood));
    assert.ok(Number.isFinite(once.enteredAt));
  }
});

test("MUSE_STATE_SPRINGS and MUSE_ORBIT_SPRING define valid positive physics", () => {
  for (const mood of MUSE_MOOD_STATES) {
    const spring = MUSE_STATE_SPRINGS[mood];
    assert.ok(spring.stiffness > 0);
    assert.ok(spring.damping > 0);
    assert.ok(spring.mass > 0);
  }
  assert.ok(MUSE_STATE_SPRINGS.alert.stiffness > MUSE_STATE_SPRINGS.sleeping.stiffness);
  assert.ok(MUSE_ORBIT_SPRING.stiffness > 0);
  assert.ok(MUSE_ORBIT_SPRING.damping > 0);
  assert.ok(MUSE_ORBIT_SPRING.mass > 0);
});

test("MUSE_STATE_MOTION encodes distinct choreography per mood", () => {
  for (const mood of MUSE_MOOD_STATES) {
    assert.ok(MUSE_STATE_MOTION[mood].blinkIntervalMs > 0);
  }
  assert.ok(MUSE_STATE_MOTION.celebrating.armWave > MUSE_STATE_MOTION.idle.armWave);
  assert.ok(MUSE_STATE_MOTION.sleeping.eyeOpenness < MUSE_STATE_MOTION.idle.eyeOpenness);
  assert.equal(MUSE_STATE_MOTION.alert.eyeOpenness, 1);
  assert.equal(MUSE_STATE_MOTION.alert.eyeSmile, 0);
  assert.ok(MUSE_STATE_MOTION.alert.ringSpin < MUSE_STATE_MOTION.celebrating.ringSpin);
});

test("stepSpring converges to the target and ignores non-positive dt", () => {
  let state: MuseSpringState = { position: 1, velocity: 0 };
  const config = { stiffness: 120, damping: 18, mass: 1 };
  assert.deepEqual(stepSpring(state, 0, config, 0), state);
  assert.deepEqual(stepSpring(state, 0, config, -1), state);
  for (let i = 0; i < 600; i += 1) {
    state = stepSpring(state, 0, config, 1 / 60);
  }
  assert.ok(Math.abs(state.position) < 0.01, `position ${state.position}`);
  const clamped = stepSpring({ position: 0, velocity: 0 }, 1, config, 5);
  const slow = stepSpring({ position: 0, velocity: 0 }, 1, config, 0.1);
  assert.ok(near(clamped.position, slow.position) && near(clamped.velocity, slow.velocity));
});

test("solveGazeTarget clamps, rotates with the orbit, and is null-safe", () => {
  assert.deepEqual(solveGazeTarget(null), { x: 0, y: 0 });
  assert.deepEqual(solveGazeTarget(undefined, 0), { x: 0, y: 0 });
  assert.deepEqual(solveGazeTarget({ x: 5, y: -5 }), { x: 1, y: -1 });
  const rotated = solveGazeTarget({ x: 1, y: 0 }, Math.PI / 2);
  assert.ok(near(rotated.x, 0));
  assert.ok(near(rotated.y, -1));
});

test("stepOrbitAngle drags, wraps, holds when locked, and springs back", () => {
  const dragged = stepOrbitAngle(
    { position: 0.2, velocity: 0 },
    Math.PI * 2 + 0.3,
    true,
    { locked: false, reducedMotion: false, dtSeconds: 1 / 60 },
  );
  assert.ok(near(dragged.position, 0.5, 1e-9));
  assert.equal(dragged.velocity, 12);

  const locked = stepOrbitAngle(
    { position: 0.7, velocity: 2 },
    0,
    false,
    { locked: true, reducedMotion: false, dtSeconds: 1 / 60 },
  );
  assert.ok(near(locked.position, 0.7, 1e-9));
  assert.equal(locked.velocity, 0);

  const reduced = stepOrbitAngle(
    { position: 1, velocity: 0 },
    0,
    false,
    { locked: false, reducedMotion: true, dtSeconds: 1 / 30 },
  );
  assert.deepEqual(reduced, { position: 0, velocity: 0 });

  let free: MuseSpringState = { position: 1, velocity: 0 };
  for (let i = 0; i < 600; i += 1) {
    free = stepOrbitAngle(free, 0, false, {
      locked: false, reducedMotion: false, dtSeconds: 1 / 60,
    });
  }
  assert.ok(Math.abs(free.position) < 0.05, `angle ${free.position}`);
});

test("solveMusePose is deterministic and stays within sane bounds", () => {
  const inputs = [
    { state: "idle" as const, elapsedMs: 0 },
    { state: "celebrating" as const, elapsedMs: 1234, cursor: { x: 0.4, y: -0.2 } },
    { state: "alert" as const, elapsedMs: 9999, orbitAngle: 1.1 },
  ];
  for (const input of inputs) {
    const a = pose(input);
    const b = pose(input);
    assert.deepEqual(a, b);
    assert.equal(a.state, input.state);
    assert.ok(a.eyes.openness >= 0 && a.eyes.openness <= 1);
    assert.ok(a.eyes.blink >= 0 && a.eyes.blink <= 1);
    assert.ok(a.chestCore.glow >= 0 && a.chestCore.glow <= 1);
    assert.ok(a.body.breathe >= 0 && a.body.breathe <= 1);
    assert.ok(Number.isFinite(a.pedestal.spin));
    assert.ok(a.pedestal.ringScale >= 0.8 && a.pedestal.ringScale <= 1.4);
  }
});

test("pose reflects mood posture, gaze tracking, and orbit rotation", () => {
  const idle = pose({ state: "idle", elapsedMs: 500 });
  const sleeping = pose({ state: "sleeping", elapsedMs: 500 });
  assert.ok(sleeping.eyes.openness < 0.06);
  const celebrating = pose({ state: "celebrating", elapsedMs: 500 });
  assert.ok(celebrating.arms.wave > idle.arms.wave);

  const right = pose({ state: "idle", elapsedMs: 500, cursor: { x: 1, y: 0 } });
  const left = pose({ state: "idle", elapsedMs: 500, cursor: { x: -1, y: 0 } });
  assert.ok(right.head.yaw > left.head.yaw);

  const rotated = pose({
    state: "idle", elapsedMs: 500, cursor: { x: 1, y: 0 }, orbitAngle: Math.PI / 2,
  });
  assert.ok(near(rotated.gaze.x, 0));
  assert.ok(near(rotated.gaze.y, -1));
});

test("reduced motion freezes oscillation while preserving base posture", () => {
  const early = pose({ state: "idle", elapsedMs: 1000, reducedMotion: true });
  const late = pose({ state: "idle", elapsedMs: 9000, reducedMotion: true });
  assert.equal(early.reducedMotion, true);
  assert.deepEqual(early.head, late.head);
  assert.deepEqual(early.body, late.body);
  assert.deepEqual(early.eyes, late.eyes);
  assert.deepEqual(early.chestCore, late.chestCore);
  assert.deepEqual(early.arms, late.arms);
  assert.deepEqual(early.particles, late.particles);
  assert.deepEqual(early.pedestal, late.pedestal);
  assert.equal(early.body.bob, 0);
  assert.equal(early.particles.phase, 0);
});

test("drag samples tilt the head and satisfying snapshots stay immutable", () => {
  const calm = pose({ state: "idle", elapsedMs: 500 });
  const dragged = pose({
    state: "idle", elapsedMs: 500,
    drag: { active: true, deltaX: 0.4, velocity: 1 },
  });
  assert.ok(dragged.head.roll > calm.head.roll);
  const snapshot: MuseStateSnapshot = createInitialMuseState(0);
  const frozen = JSON.stringify(snapshot);
  reduceMuseState(snapshot, { type: "agent-complete" }, 10);
  assert.equal(JSON.stringify(snapshot), frozen);
  assert.ok((["idle", "curious"] as MuseMoodState[]).includes(snapshot.mood));
});
