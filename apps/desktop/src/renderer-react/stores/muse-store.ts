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
  type MusePetSkin,
  type MuseStateSnapshot,
} from "../../../../../packages/core/src/muse-3d/index.ts";
import { isMusePetSkin } from "../../shared/muse-assets.ts";

export const MUSE_SKIN_STORAGE_KEY = "mediadesk.muse.skin";
export const DEFAULT_MUSE_SKIN: MusePetSkin = "red-panda";

export interface MuseSkinStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultSkinStorage(): MuseSkinStorage | null {
  try {
    const storage = (globalThis as { localStorage?: MuseSkinStorage }).localStorage;
    return storage ?? null;
  } catch (error) {
    // Storage can be disabled by the embedder; the skin simply stays in memory.
    void error;
    return null;
  }
}

/** Read the persisted skin, falling back to the red panda on any bad state. */
export function readPersistedMuseSkin(
  storage: MuseSkinStorage | null = defaultSkinStorage(),
): MusePetSkin {
  try {
    const raw = storage?.getItem(MUSE_SKIN_STORAGE_KEY);
    return isMusePetSkin(raw) ? raw : DEFAULT_MUSE_SKIN;
  } catch (error) {
    void error;
    return DEFAULT_MUSE_SKIN;
  }
}

export function persistMuseSkin(
  skin: MusePetSkin,
  storage: MuseSkinStorage | null = defaultSkinStorage(),
): void {
  try {
    storage?.setItem(MUSE_SKIN_STORAGE_KEY, skin);
  } catch (error) {
    // A full or blocked localStorage must never break the companion switch.
    void error;
  }
}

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
  skin: MusePetSkin;
  petImpulse: number;
  inactivityMs: number;
  dispatch(event: MuseInteractionEvent): void;
  poke(): void;
  pet(): void;
  dismissAlert(): void;
  tick(): void;
  setReducedMotion(value: boolean): void;
  setOrbitLocked(value: boolean): void;
  setFinish(value: MuseMaterialFinish): void;
  setSkin(value: MusePetSkin): void;
  setInactivityMs(value: number): void;
}

export interface MuseStoreOptions {
  now?: () => number;
  inactivityMs?: number;
  initial?: MuseStateSnapshot;
  initialReducedMotion?: boolean;
  initialSkin?: MusePetSkin;
  skinStorage?: MuseSkinStorage | null;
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
  const skinStorage =
    options.skinStorage === undefined ? defaultSkinStorage() : options.skinStorage;
  const initialSkin = options.initialSkin ?? readPersistedMuseSkin(skinStorage);
  return create<MuseStoreState>((set, get) => ({
    ...project(start),
    reducedMotion: options.initialReducedMotion ?? false,
    orbitLocked: false,
    finish: "porcelain",
    skin: initialSkin,
    petImpulse: 0,
    inactivityMs: options.inactivityMs ?? MUSE_INACTIVITY_TIMEOUT_MS,

    dispatch(event) {
      const next = reduceMuseState(get().snapshot, event, now(), get().inactivityMs);
      set(project(next));
      if (event.type === "poke" || event.type === "pet") {
        set({ petImpulse: get().petImpulse + 1 });
      }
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

    setSkin(value) {
      if (!isMusePetSkin(value)) return;
      set({ skin: value });
      persistMuseSkin(value, skinStorage);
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
