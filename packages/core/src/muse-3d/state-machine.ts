import type {
  MuseInteractionEvent,
  MuseMoodState,
  MuseStateGraph,
  MuseStateSnapshot,
  MuseTransitionEdge,
} from "./types.ts";

export const MUSE_MOOD_STATES: readonly MuseMoodState[] = [
  "idle",
  "curious",
  "listening",
  "thinking",
  "writing",
  "syncing",
  "celebrating",
  "alert",
  "sleeping",
];

/**
 * Higher wins. The order is alert > celebrating > active work >
 * listening/curious > idle > sleeping, exactly as the blueprint specifies.
 */
export const MUSE_STATE_PRIORITY: Record<MuseMoodState, number> = {
  alert: 5,
  celebrating: 4,
  thinking: 3,
  writing: 3,
  syncing: 3,
  listening: 2,
  curious: 2,
  idle: 1,
  sleeping: 0,
};

export const MUSE_INACTIVITY_TIMEOUT_MS = 60_000;

const TRANSIENT_MS = {
  celebrating: 2_400,
  alert: 6_000,
  curious: 1_200,
} as const;

const EXPORT_MS = 2_000;
const PET_MS = 1_500;

function edge(
  from: MuseMoodState,
  to: MuseMoodState,
  trigger: string,
): MuseTransitionEdge {
  return { from, to, trigger, priority: MUSE_STATE_PRIORITY[to] };
}

export const MUSE_STATE_GRAPH: MuseStateGraph = {
  states: MUSE_MOOD_STATES,
  initialState: "idle",
  edges: [
    edge("idle", "curious", "poke"),
    edge("idle", "listening", "listen-start"),
    edge("idle", "thinking", "agent-prompt"),
    edge("idle", "writing", "editor-typing"),
    edge("idle", "syncing", "sync-start"),
    edge("idle", "celebrating", "pet"),
    edge("idle", "sleeping", "inactivity"),
    edge("curious", "idle", "poke-burst-expired"),
    edge("curious", "listening", "listen-start"),
    edge("curious", "thinking", "agent-prompt"),
    edge("curious", "writing", "editor-typing"),
    edge("curious", "celebrating", "pet"),
    edge("listening", "idle", "listen-end"),
    edge("listening", "thinking", "agent-prompt"),
    edge("listening", "writing", "editor-typing"),
    edge("listening", "curious", "poke"),
    edge("thinking", "writing", "agent-stream"),
    edge("thinking", "celebrating", "agent-complete"),
    edge("thinking", "idle", "agent-abort"),
    edge("thinking", "alert", "alert"),
    edge("writing", "thinking", "tool-call"),
    edge("writing", "celebrating", "diff-applied"),
    edge("writing", "alert", "alert"),
    edge("writing", "idle", "agent-abort"),
    edge("syncing", "celebrating", "sync-complete"),
    edge("syncing", "alert", "alert"),
    edge("syncing", "idle", "agent-abort"),
    edge("celebrating", "idle", "transient-expired"),
    edge("celebrating", "alert", "alert"),
    edge("celebrating", "thinking", "agent-prompt"),
    edge("alert", "idle", "alert-dismiss"),
    edge("alert", "thinking", "agent-prompt"),
    edge("sleeping", "curious", "poke"),
    edge("sleeping", "listening", "listen-start"),
    edge("sleeping", "thinking", "agent-prompt"),
    edge("sleeping", "writing", "editor-typing"),
  ],
};

interface MuseEventOutcome {
  mood: MuseMoodState;
  transientMs: number;
  force: boolean;
  alertReason: string | null;
}

function outcome(
  mood: MuseMoodState,
  transientMs = 0,
  force = false,
  alertReason: string | null = null,
): MuseEventOutcome {
  return { mood, transientMs, force, alertReason };
}

function eventOutcome(event: MuseInteractionEvent): MuseEventOutcome {
  switch (event.type) {
    case "agent-prompt":
      return outcome("thinking", 0, true);
    case "agent-stream":
      return outcome("writing");
    case "agent-complete":
      return outcome("celebrating", TRANSIENT_MS.celebrating);
    case "agent-abort":
      return outcome("idle", 0, true);
    case "tool-call":
      return outcome("thinking");
    case "editor-typing":
      return outcome("writing");
    case "editor-export":
      return outcome("celebrating", EXPORT_MS);
    case "diff-applied":
      return outcome("celebrating", EXPORT_MS);
    case "sync-start":
      return outcome("syncing");
    case "sync-complete":
      return outcome("celebrating", TRANSIENT_MS.celebrating);
    case "alert":
      return outcome("alert", TRANSIENT_MS.alert, true, event.reason);
    case "alert-dismiss":
      return outcome("idle", 0, true);
    case "listen-start":
      return outcome("listening");
    case "listen-end":
      return outcome("idle", 0, true);
    case "poke":
      return outcome("curious", TRANSIENT_MS.curious);
    case "pet":
      return outcome("celebrating", PET_MS);
    // Motion Studio's explicit trigger; the deck must drive all nine moods.
    case "sleep":
      return outcome("sleeping", 0, true);
  }
}

function isActiveWork(mood: MuseMoodState): boolean {
  return mood === "thinking" || mood === "writing" || mood === "syncing";
}

function effectiveInactivity(inactivityMs: number): number {
  return Number.isFinite(inactivityMs) && inactivityMs > 0
    ? inactivityMs
    : MUSE_INACTIVITY_TIMEOUT_MS;
}

function restingMood(
  snapshot: MuseStateSnapshot,
  now: number,
  inactivityMs: number,
): MuseMoodState {
  if (now - snapshot.lastEventAt >= effectiveInactivity(inactivityMs)) return "sleeping";
  // An alert interrupted active work: hand the mood back once the alert clears.
  if (snapshot.mood === "alert" && isActiveWork(snapshot.previousMood)) {
    return snapshot.previousMood;
  }
  return "idle";
}

export function createInitialMuseState(now = 0): MuseStateSnapshot {
  return {
    mood: "idle",
    previousMood: "idle",
    enteredAt: now,
    lastEventAt: now,
    transientUntil: 0,
    alertReason: null,
    interactionCount: 0,
  };
}

export function stepMuseTimers(
  snapshot: MuseStateSnapshot,
  now: number,
  inactivityMs: number = MUSE_INACTIVITY_TIMEOUT_MS,
): MuseStateSnapshot {
  if (snapshot.transientUntil > 0 && now >= snapshot.transientUntil) {
    return {
      mood: restingMood(snapshot, now, inactivityMs),
      previousMood: snapshot.mood,
      enteredAt: now,
      lastEventAt: snapshot.lastEventAt,
      transientUntil: 0,
      alertReason: null,
      interactionCount: snapshot.interactionCount,
    };
  }
  const passive = snapshot.mood === "idle" || snapshot.mood === "curious";
  if (
    passive &&
    snapshot.transientUntil === 0 &&
    now - snapshot.lastEventAt >= effectiveInactivity(inactivityMs)
  ) {
    return {
      ...snapshot,
      mood: "sleeping",
      previousMood: snapshot.mood,
      enteredAt: now,
      transientUntil: 0,
      alertReason: null,
    };
  }
  return snapshot;
}

export function reduceMuseState(
  snapshot: MuseStateSnapshot,
  event: MuseInteractionEvent,
  now: number,
  inactivityMs: number = MUSE_INACTIVITY_TIMEOUT_MS,
): MuseStateSnapshot {
  const settled = stepMuseTimers(snapshot, now, inactivityMs);
  const wanted = eventOutcome(event);
  const interactionCount = settled.interactionCount + 1;
  const wins =
    wanted.force ||
    MUSE_STATE_PRIORITY[wanted.mood] >= MUSE_STATE_PRIORITY[settled.mood];
  if (!wins) {
    return { ...settled, lastEventAt: now, interactionCount };
  }
  const moodChanged = wanted.mood !== settled.mood;
  return {
    mood: wanted.mood,
    previousMood: moodChanged ? settled.mood : settled.previousMood,
    enteredAt: moodChanged ? now : settled.enteredAt,
    lastEventAt: now,
    transientUntil: wanted.transientMs > 0 ? now + wanted.transientMs : 0,
    alertReason: wanted.mood === "alert" ? wanted.alertReason : null,
    interactionCount,
  };
}
