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
  MUSE_TRIGGER_DECK,
  activeMuseTransitionKey,
  buildMuseGraphGeometry,
  museEdgeKey,
} from "../apps/desktop/src/renderer-react/muse/muse-studio-model.ts";
import { createMuseFigure } from "../apps/desktop/src/renderer-react/muse/muse-figure.ts";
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

test("each finish builds a distinct material from the token palette", () => {
  const shell = (finish: MuseMaterialFinish) => {
    const figure = createMuseFigure(PALETTE, finish);
    const material = figure.shellMaterial;
    figure.dispose();
    return material;
  };

  const porcelain = shell("porcelain");
  const glass = shell("liquid-glass");
  const graphite = shell("graphite");

  assert.equal(porcelain.type, "MeshPhysicalMaterial");
  assert.equal(porcelain.roughness, 0.92);
  assert.equal(porcelain.color.getHexString(), "fcfaf5");
  assert.equal((porcelain as unknown as { sheen: number }).sheen, 1);

  assert.equal(glass.type, "MeshPhysicalMaterial");
  assert.equal((glass as unknown as { transmission: number }).transmission, 0.72);
  assert.equal((glass as unknown as { iridescence: number }).iridescence, 1);

  assert.equal(graphite.type, "MeshPhysicalMaterial");
  assert.equal((graphite as unknown as { metalness: number }).metalness, 0.2);
  assert.equal(graphite.roughness, 0.8);

  const colors = new Set(
    [porcelain, glass, graphite].map((material) => material.color.getHexString()),
  );
  assert.equal(colors.size, 3, "the three finishes must not share one palette colour");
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
