import assert from "node:assert/strict";
import test from "node:test";
import {
  MUSE_INACTIVITY_TIMEOUT_MS,
  createInitialMuseState,
  reduceMuseState,
  stepMuseTimers,
} from "../packages/core/src/muse-3d/index.ts";
import type { MuseInteractionEvent } from "../packages/core/src/muse-3d/index.ts";
import {
  DEFAULT_MUSE_SKIN,
  MUSE_SKIN_STORAGE_KEY,
  createMuseStore,
  persistMuseSkin,
  readPersistedMuseSkin,
  useMuseStore,
  type MuseSkinStorage,
} from "../apps/desktop/src/renderer-react/stores/muse-store.ts";
import { museEventForAgentProgress } from "../apps/desktop/src/renderer-react/stores/muse-bridge.ts";

function clocked(inactivityMs?: number) {
  let now = 0;
  const options = inactivityMs === undefined
    ? { now: () => now }
    : { now: () => now, inactivityMs };
  const store = createMuseStore(options);
  return {
    store,
    set(ms: number) { now = ms; },
    advance(ms: number) { now += ms; },
  };
}

test("muse store projects the reduced snapshot, never a hardcoded mood", () => {
  const { store, set } = clocked();
  const events: MuseInteractionEvent[] = [
    { type: "agent-prompt" },
    { type: "agent-stream" },
    { type: "tool-call", tool: "search_drafts" },
    { type: "agent-complete" },
    { type: "editor-typing" },
    { type: "diff-applied" },
  ];
  let expected = createInitialMuseState(0);
  let now = 0;
  for (const event of events) {
    now += 250;
    set(now);
    store.getState().dispatch(event);
    expected = reduceMuseState(expected, event, now);
    const state = store.getState();
    assert.equal(state.mood, expected.mood, `mood for ${event.type}`);
    assert.equal(state.mood, state.snapshot.mood, "mood is a projection of snapshot");
    assert.deepEqual(state.snapshot, expected, `snapshot for ${event.type}`);
  }
  assert.equal(store.getState().mood, "celebrating");
});

test("agent events drive thinking, writing, thinking and celebrating through the reducer", () => {
  const { store } = clocked();
  store.getState().dispatch({ type: "agent-prompt" });
  assert.equal(store.getState().snapshot.mood, "thinking");
  store.getState().dispatch({ type: "agent-stream" });
  assert.equal(store.getState().snapshot.mood, "writing");
  store.getState().dispatch({ type: "tool-call", tool: "search_drafts" });
  assert.equal(store.getState().snapshot.mood, "thinking");
  store.getState().dispatch({ type: "agent-complete" });
  assert.equal(store.getState().snapshot.mood, "celebrating");
  assert.equal(store.getState().snapshot.previousMood, "thinking");
  store.getState().dispatch({ type: "agent-abort" });
  assert.equal(store.getState().snapshot.mood, "idle");
});

test("poke and pet produce curious and celebrating with reducer transients", () => {
  const { store, set } = clocked();
  store.getState().poke();
  assert.equal(store.getState().mood, "curious");
  set(1_199);
  store.getState().tick();
  assert.equal(store.getState().mood, "curious");
  set(1_200);
  store.getState().tick();
  assert.equal(store.getState().mood, "idle");

  store.getState().pet();
  assert.equal(store.getState().mood, "celebrating");
  set(1_200 + 1_500);
  store.getState().tick();
  assert.equal(store.getState().mood, "idle");
});

test("sixty seconds of inactivity sleeps the idle figurine and an event wakes it", () => {
  const { store, set } = clocked();
  set(MUSE_INACTIVITY_TIMEOUT_MS - 1);
  store.getState().tick();
  assert.equal(store.getState().mood, "idle");
  set(MUSE_INACTIVITY_TIMEOUT_MS);
  store.getState().tick();
  assert.equal(store.getState().mood, "sleeping");
  store.getState().poke();
  assert.equal(store.getState().mood, "curious");
});

test("a configured inactivity threshold is honoured without changing the default", () => {
  const { store, set } = clocked(1_000);
  set(999);
  store.getState().tick();
  assert.equal(store.getState().mood, "idle");
  set(1_000);
  store.getState().tick();
  assert.equal(store.getState().mood, "sleeping");
  assert.equal(useMuseStore.getState().inactivityMs, MUSE_INACTIVITY_TIMEOUT_MS);
});

test("an error alerts and the expired transient restores the interrupted work", () => {
  const { store, set } = clocked();
  store.getState().dispatch({ type: "agent-prompt" });
  assert.equal(store.getState().mood, "thinking");
  store.getState().dispatch({ type: "alert", reason: "network" });
  assert.equal(store.getState().mood, "alert");
  assert.equal(store.getState().alertReason, "network");
  set(6_000);
  store.getState().tick();
  assert.equal(store.getState().mood, "thinking");
  assert.equal(store.getState().alertReason, null);
});

test("tick settles pending transients and explicit dismiss clears an alert", () => {
  const { store, set } = clocked();
  store.getState().dispatch({ type: "editor-export", kind: "zip" });
  assert.equal(store.getState().mood, "celebrating");
  set(2_000);
  store.getState().tick();
  assert.equal(store.getState().mood, "idle");

  store.getState().dispatch({ type: "alert", reason: "boom" });
  store.getState().dismissAlert();
  assert.equal(store.getState().mood, "idle");
  assert.equal(store.getState().alertReason, null);
});

test("agent progress maps streaming to writing and tool calls to thinking", () => {
  assert.deepEqual(
    museEventForAgentProgress({ sessionId: "s", kind: "stream" }),
    { type: "agent-stream" },
  );
  assert.deepEqual(
    museEventForAgentProgress({ sessionId: "s", kind: "tool", toolName: "search_drafts" }),
    { type: "tool-call", tool: "search_drafts" },
  );
  assert.deepEqual(
    museEventForAgentProgress({ sessionId: "s", kind: "tool" }),
    { type: "tool-call", tool: "tool" },
  );
  assert.equal(museEventForAgentProgress({ sessionId: "s", kind: "nope" } as never), null);
});

function memoryStorage(seed: Record<string, string> = {}): MuseSkinStorage & {
  map: Map<string, string>;
} {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

test("the skin defaults to the red panda and the chosen companion survives a reload", () => {
  const storage = memoryStorage();
  const store = createMuseStore({ now: () => 0, skinStorage: storage });
  assert.equal(DEFAULT_MUSE_SKIN, "red-panda");
  assert.equal(store.getState().skin, "red-panda");
  assert.equal(typeof store.getState().petImpulse, "number");

  store.getState().setSkin("sea-otter");
  assert.equal(store.getState().skin, "sea-otter");
  assert.equal(storage.getItem(MUSE_SKIN_STORAGE_KEY), "sea-otter");

  const restored = createMuseStore({ now: () => 0, skinStorage: storage });
  assert.equal(restored.getState().skin, "sea-otter");
});

test("an unknown persisted skin falls back and a blocked storage never breaks the switch", () => {
  assert.equal(readPersistedMuseSkin(memoryStorage({ [MUSE_SKIN_STORAGE_KEY]: "corgi" })), "red-panda");
  assert.equal(readPersistedMuseSkin(null), "red-panda");

  const throwing: MuseSkinStorage = {
    getItem() {
      throw new Error("storage disabled");
    },
    setItem() {
      throw new Error("quota exceeded");
    },
  };
  assert.equal(readPersistedMuseSkin(throwing), "red-panda");
  assert.doesNotThrow(() => persistMuseSkin("ragdoll-kitten", throwing));

  const store = createMuseStore({ now: () => 0, skinStorage: throwing });
  assert.doesNotThrow(() => store.getState().setSkin("ragdoll-kitten"));
  assert.equal(store.getState().skin, "ragdoll-kitten");
  store.getState().setSkin("corgi" as never);
  assert.equal(store.getState().skin, "ragdoll-kitten", "invalid skins are ignored");
});

test("poke and pet advance a shared impulse while agent events leave it alone", () => {
  const { store } = clocked();
  assert.equal(store.getState().petImpulse, 0);
  store.getState().poke();
  assert.equal(store.getState().petImpulse, 1);
  store.getState().pet();
  assert.equal(store.getState().petImpulse, 2);
  store.getState().dispatch({ type: "agent-prompt" });
  store.getState().dispatch({ type: "listen-start" });
  assert.equal(store.getState().petImpulse, 2);
});

test("tick with a settled snapshot keeps the same object reference", () => {
  const { store } = clocked();
  const first = store.getState().snapshot;
  store.getState().tick();
  assert.equal(store.getState().snapshot, first);
  assert.equal(store.getState().snapshot, stepMuseTimers(first, 0));
});
