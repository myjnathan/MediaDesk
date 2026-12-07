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
  type MuseMoodState,
  type MuseStateSnapshot,
} from "../../../../../packages/core/src/muse-3d/index.ts";

export interface MuseStoreState {
  snapshot: MuseStateSnapshot;
  mood: MuseMoodState;
  previousMood: MuseMoodState;
  alertReason: string | null;
  reducedMotion: boolean;
  orbitLocked: boolean;
  inactivityMs: number;
  dispatch(event: MuseInteractionEvent): void;
  poke(): void;
  pet(): void;
  dismissAlert(): void;
  tick(): void;
  setReducedMotion(value: boolean): void;
  setOrbitLocked(value: boolean): void;
  setInactivityMs(value: number): void;
}

export interface MuseStoreOptions {
  now?: () => number;
  inactivityMs?: number;
  initial?: MuseStateSnapshot;
}

type MuseProjection = Pick<
  MuseStoreState,
  "snapshot" | "mood" | "previousMood" | "alertReason"
>;

function project(snapshot: MuseStateSnapshot): MuseProjection {
  return {
    snapshot,
    mood: snapshot.mood,
    previousMood: snapshot.previousMood,
    alertReason: snapshot.alertReason,
  };
}

export function createMuseStore(options: MuseStoreOptions = {}) {
  const now = options.now ?? (() => performance.now());
  const start = options.initial ?? createInitialMuseState(now());
  return create<MuseStoreState>((set, get) => ({
    ...project(start),
    reducedMotion: false,
    orbitLocked: false,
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

    setInactivityMs(value) {
      if (!Number.isFinite(value) || value <= 0) return;
      set({ inactivityMs: value });
    },
  }));
}

export const useMuseStore = createMuseStore();
