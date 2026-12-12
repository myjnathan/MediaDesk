import test from "node:test";
import assert from "node:assert/strict";
import {
  MUSE_STATE_GRAPH,
  createInitialMuseState,
  reduceMuseState,
  type MuseInteractionEvent,
} from "../packages/core/src/muse-3d/index.ts";
import { MUSE_MOOD_STATES } from "../packages/core/src/muse-3d/state-machine.ts";
import { createMuseStore } from "../apps/desktop/src/renderer-react/stores/muse-store.ts";
import {
  MUSE_FINISH_OPTIONS,
  MUSE_GRAPH_NODE_RADIUS,
  MUSE_SKIN_OPTIONS,
  MUSE_TRIGGER_DECK,
  activeMuseTransitionKey,
  buildMuseGraphGeometry,
  museEdgeKey,
  musePetStatusLabel,
} from "../apps/desktop/src/renderer-react/muse/muse-studio-model.ts";
import { museVrmFinishTint } from "../apps/desktop/src/renderer-react/muse/muse-vrm-framing.ts";
import type { MusePalette } from "../apps/desktop/src/renderer-react/muse/muse-tokens.ts";
import type { MuseMaterialFinish } from "../packages/core/src/muse-3d/types.ts";

const PALETTE: MusePalette = {
  porcelain: "#f4f1ea",
  porcelainShade: "#e9e4d8",
  blush: "#f3a6ba",
  visor: "#232838",
  glassCyan: "#0095ff",
  glassRim: "#007aff",
  graphite: "#1d1d1f",
  graphiteEdge: "#3a3a3c",
  graphiteHighlight: "#aeaeb2",
  mint: "#30d158",
  rose: "#ff453a",
  pedestal: "#f2f2f7",
  core: "#007aff",
  coreStrong: "#0095ff",
  text: "#1d1d1f",
  fleece: "#fcfaf5",
  fleeceShade: "#efe7da",
  earInner: "#f6d4dd",
  nose: "#6b5850",
  eyeIris: "#154d7a",
};

test("the explicit sleep trigger enters sleeping and records the transition", () => {
  const asleep = reduceMuseState(createInitialMuseState(0), { type: "sleep" }, 50);
  assert.equal(asleep.mood, "sleeping");
  assert.equal(asleep.previousMood, "idle");
  assert.equal(asleep.transientUntil, 0);
});

test("the trigger deck covers every mood exactly once in priority order", () => {
  const moods = MUSE_TRIGGER_DECK.map((trigger) => trigger.mood);
  assert.equal(moods.length, MUSE_MOOD_STATES.length);
  assert.deepEqual(new Set(moods).size, MUSE_MOOD_STATES.length);
  for (const mood of MUSE_MOOD_STATES) {
    assert.ok(moods.includes(mood), `the deck is missing ${mood}`);
  }
  assert.deepEqual(moods, [
    "sleeping",
    "idle",
    "curious",
    "listening",
    "thinking",
    "writing",
    "syncing",
    "celebrating",
    "alert",
  ]);
});

test("every deck button drives its own mood from the previous trigger", () => {
  let snapshot = createInitialMuseState(0);
  let now = 0;
  for (const trigger of MUSE_TRIGGER_DECK) {
    now += 100;
    snapshot = reduceMuseState(snapshot, trigger.event, now);
    assert.equal(snapshot.mood, trigger.mood, `${trigger.label} should drive ${trigger.mood}`);
  }
});

test("the finish switcher offers porcelain, liquid-glass and graphite", () => {
  const finishes = MUSE_FINISH_OPTIONS.map((option) => option.finish);
  assert.deepEqual(finishes, ["porcelain", "liquid-glass", "graphite"]);
});

test("the studio pet-skin group lists three labelled companions and the mood captions", () => {
  assert.deepEqual(
    MUSE_SKIN_OPTIONS.map((option) => [option.skin, option.label]),
    [
      ["red-panda", "小熊猫"],
      ["sea-otter", "小海獭"],
      ["ragdoll-kitten", "布偶猫"],
    ],
  );
  const captions = Object.fromEntries(
    MUSE_MOOD_STATES.map((mood) => [mood, musePetStatusLabel(mood)]),
  );
  assert.deepEqual(captions, {
    idle: "陪伴中",
    curious: "好奇中",
    listening: "聆听中",
    thinking: "思考中",
    writing: "写作中",
    syncing: "同步中",
    celebrating: "开心庆祝",
    sleeping: "休息中",
    alert: "需关注",
  });
});

test("each finish selects a distinct VRM tint while porcelain keeps the authored colours", () => {
  const porcelain = museVrmFinishTint("porcelain", PALETTE);
  const glass = museVrmFinishTint("liquid-glass", PALETTE);
  const graphite = museVrmFinishTint("graphite", PALETTE);

  assert.equal(porcelain, null, "porcelain must preserve the avatar's original textures");
  assert.ok(glass && graphite, "glass and graphite must tint the avatar");
  assert.equal(glass.token, PALETTE.glassCyan);
  assert.equal(graphite.token, PALETTE.graphite);
  assert.notEqual(glass.token, graphite.token, "the two tints must not share one colour");
  assert.ok(
    glass.strength > 0 && glass.strength < graphite.strength,
    "graphite must read more monochrome than the icy glass tint",
  );
});

test("the graph geometry lays out every state and edge deterministically", () => {
  const geometry = buildMuseGraphGeometry();
  assert.equal(geometry.nodes.length, MUSE_STATE_GRAPH.states.length);
  assert.equal(geometry.edges.length, MUSE_STATE_GRAPH.edges.length);
  assert.deepEqual(buildMuseGraphGeometry(), geometry);

  const positions = new Set(geometry.nodes.map((node) => `${node.x},${node.y}`));
  assert.equal(positions.size, geometry.nodes.length, "every mood needs its own node");

  for (const edge of geometry.edges) {
    assert.ok(MUSE_STATE_GRAPH.states.includes(edge.from), `${edge.from} is not a mood`);
    assert.ok(MUSE_STATE_GRAPH.states.includes(edge.to), `${edge.to} is not a mood`);
    assert.match(edge.path, /^M[\d.]+,[\d.]+ Q[\d.]+,[\d.]+ [\d.]+,[\d.]+$/);
    const source = MUSE_STATE_GRAPH.edges.find(
      (candidate) => candidate.from === edge.from && candidate.to === edge.to,
    );
    assert.equal(source?.trigger, edge.trigger);
  }

  assert.equal(MUSE_GRAPH_NODE_RADIUS > 0, true);
});

test("transition keys match the rendered edge identifiers", () => {
  assert.equal(museEdgeKey("idle", "curious"), "idle->curious");
  assert.equal(activeMuseTransitionKey({ from: "idle", to: "curious" }), "idle->curious");
  assert.equal(activeMuseTransitionKey(null), null);
  assert.equal(activeMuseTransitionKey(undefined), null);
});

test("the store projects lastTransition, finish and the persisted toggles", () => {
  let now = 0;
  const store = createMuseStore({ now: () => now });
  assert.equal(store.getState().lastTransition, null);
  assert.equal(store.getState().finish, "porcelain");

  store.getState().dispatch({ type: "poke" });
  assert.deepEqual(store.getState().lastTransition, { from: "idle", to: "curious" });

  now = 100;
  store.getState().dispatch({ type: "agent-abort" });
  assert.deepEqual(store.getState().lastTransition, { from: "curious", to: "idle" });

  store.getState().setFinish("graphite");
  store.getState().setReducedMotion(true);
  store.getState().setOrbitLocked(true);
  now = 200;
  store.getState().dispatch({ type: "editor-typing" });

  const state = store.getState();
  assert.equal(state.finish, "graphite");
  assert.equal(state.reducedMotion, true);
  assert.equal(state.orbitLocked, true);
  assert.equal(state.mood, "writing");
  assert.deepEqual(state.lastTransition, { from: "idle", to: "writing" });
});

test("a store can start with the operating-system reduced-motion preference", () => {
  const reduced = createMuseStore({ initialReducedMotion: true });
  assert.equal(reduced.getState().reducedMotion, true);
  const animated = createMuseStore();
  assert.equal(animated.getState().reducedMotion, false);
});

test("the deck events are valid reduced events for every shape", () => {
  for (const trigger of MUSE_TRIGGER_DECK) {
    const event: MuseInteractionEvent = trigger.event;
    const once = reduceMuseState(createInitialMuseState(0), event, 10);
    const twice = reduceMuseState(createInitialMuseState(0), event, 10);
    assert.deepEqual(once, twice);
  }
});
