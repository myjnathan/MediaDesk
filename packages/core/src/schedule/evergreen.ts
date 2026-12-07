import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";

export const EVERGREEN_MIN_INTERVAL_DAYS = 7;
export const EVERGREEN_MAX_INTERVAL_DAYS = 365;
export const EVERGREEN_DAY_MS = 86_400_000;

export class EvergreenError extends Error {
  readonly code = "EVERGREEN_INVALID";
  readonly detail: string;

  constructor(message: string) {
    super(`EvergreenError: EVERGREEN_INVALID: ${message}`);
    this.name = "EvergreenError";
    this.detail = message;
  }
}

export interface EvergreenEntry {
  draftId: string;
  platform: DraftTargetPlatform;
  intervalDays: number;
  enabled: boolean;
  lastQueuedAt: string | null;
  recycleCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SelectRecycleCandidatesInput {
  entries: readonly EvergreenEntry[];
  platform: DraftTargetPlatform;
  now: Date;
  /** Draft ids that already hold a non-completed schedule item on this platform. */
  activeDraftIds?: ReadonlySet<string>;
}

export function isValidIntervalDays(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= EVERGREEN_MIN_INTERVAL_DAYS &&
    value <= EVERGREEN_MAX_INTERVAL_DAYS
  );
}

function recencyKey(lastQueuedAt: string | null): number {
  if (lastQueuedAt === null) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(lastQueuedAt);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function isDue(entry: EvergreenEntry, nowMs: number): boolean {
  if (entry.lastQueuedAt === null) return true;
  const last = Date.parse(entry.lastQueuedAt);
  if (Number.isNaN(last)) return true;
  return nowMs - last >= entry.intervalDays * EVERGREEN_DAY_MS;
}

function isKnownPlatform(value: unknown): value is DraftTargetPlatform {
  return isDraftTarget(value);
}

/**
 * Deterministically pick evergreen entries eligible for this platform: enabled,
 * cooldown elapsed, and not already scheduled. Sorted by least-recently-recycled
 * first (never-recycled last), then createdAt, then draftId. Reads only the
 * injected `now`, never the wall clock.
 */
export function selectRecycleCandidates(input: SelectRecycleCandidatesInput): EvergreenEntry[] {
  if (!isKnownPlatform(input.platform)) {
    throw new EvergreenError("unknown draft platform");
  }
  const nowMs = input.now instanceof Date ? input.now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) throw new EvergreenError("now must be a valid date");
  const active = input.activeDraftIds ?? new Set<string>();
  const candidates = input.entries.filter(
    (entry) =>
      entry.enabled &&
      entry.platform === input.platform &&
      !active.has(entry.draftId) &&
      isDue(entry, nowMs),
  );
  candidates.sort((a, b) => {
    const left = recencyKey(a.lastQueuedAt);
    const right = recencyKey(b.lastQueuedAt);
    if (left !== right) return left < right ? -1 : 1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    if (a.draftId !== b.draftId) return a.draftId < b.draftId ? -1 : 1;
    return 0;
  });
  return candidates;
}
