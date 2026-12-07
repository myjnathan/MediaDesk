// Reactive Muse store. Every mood change flows through the pure core reducer
// (reduceMuseState / stepMuseTimers); the exposed mood is a projection of the
// reducer snapshot, never an independently assigned value.

import { create } from "zustand";
import {
  MUSE_INACTIVITY_TIMEOUT_MS,
  createInitialMuseState,
  reduceMuseState,
  stepMuseTimers,
  type MuseInteractionEvent,
  type MuseMaterialFinish,
  type MuseMoodState,
  type MuseStateSnapshot,
} from "../../../../../packages/core/src/muse-3d/index.ts";

export interface MuseTransition {
  from: MuseMoodState;
  to: MuseMoodState;
}

export interface MuseStoreState {
  snapshot: MuseStateSnapshot;
  mood: MuseMoodState;
  previousMood: MuseMoodState;
  lastTransition: MuseTransition | null;
  alertReason: string | null;
  reducedMotion: boolean;
  orbitLocked: boolean;
  finish: MuseMaterialFinish;
  inactivityMs: number;
  dispatch(event: MuseInteractionEvent): void;
  poke(): void;
  pet(): void;
  dismissAlert(): void;
  tick(): void;
  setReducedMotion(value: boolean): void;
  setOrbitLocked(value: boolean): void;
  setFinish(value: MuseMaterialFinish): void;
  setInactivityMs(value: number): void;
}

export interface MuseStoreOptions {
  now?: () => number;
  inactivityMs?: number;
  initial?: MuseStateSnapshot;
  initialReducedMotion?: boolean;
}

type MuseProjection = Pick<
  MuseStoreState,
  "snapshot" | "mood" | "previousMood" | "lastTransition" | "alertReason"
>;

function project(snapshot: MuseStateSnapshot): MuseProjection {
  return {
    snapshot,
    mood: snapshot.mood,
    previousMood: snapshot.previousMood,
    // The reducer only advances previousMood on a real change, so this is the
    // most recent graph edge the live mood actually crossed.
    lastTransition:
      snapshot.mood === snapshot.previousMood
        ? null
        : { from: snapshot.previousMood, to: snapshot.mood },
    alertReason: snapshot.alertReason,
  };
}

export function createMuseStore(options: MuseStoreOptions = {}) {
  const now = options.now ?? (() => performance.now());
  const start = options.initial ?? createInitialMuseState(now());
  return create<MuseStoreState>((set, get) => ({
    ...project(start),
    reducedMotion: options.initialReducedMotion ?? false,
    orbitLocked: false,
    finish: "porcelain",
    inactivityMs: options.inactivityMs ?? MUSE_INACTIVITY_TIMEOUT_MS,

    dispatch(event) {
      const next = reduceMuseState(get().snapshot, event, now(), get().inactivityMs);
      set(project(next));
    },

    poke() {
      get().dispatch({ type: "poke" });
    },

    pet() {
      get().dispatch({ type: "pet" });
    },

    dismissAlert() {
      get().dispatch({ type: "alert-dismiss" });
    },

    tick() {
      const next = stepMuseTimers(get().snapshot, now(), get().inactivityMs);
      if (next !== get().snapshot) set(project(next));
    },

    setReducedMotion(value) {
      set({ reducedMotion: value });
    },

    setOrbitLocked(value) {
      set({ orbitLocked: value });
    },

    setFinish(value) {
      set({ finish: value });
    },

    setInactivityMs(value) {
      if (!Number.isFinite(value) || value <= 0) return;
      set({ inactivityMs: value });
    },
  }));
}

function detectReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const useMuseStore = createMuseStore({
  initialReducedMotion: detectReducedMotion(),
});
