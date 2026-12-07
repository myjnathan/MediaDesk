// Deterministic SM-2-lite scheduler. All timing is derived from the injected
// clock so repeated runs over the same inputs yield identical output.

import {
  DAILY_QUEUE_LIMIT,
  SM2_LITE_INTERVALS,
  type ReviewPassage,
} from "./types.ts";

const DAY_MS = 86_400_000;

export interface ReviewAdvance {
  intervalDays: number;
  repetitions: number;
  dueAt: string;
}

export function scheduleNextReview(repetitions: number, now: Date): ReviewAdvance {
  const index = Math.min(
    Math.max(Number.isFinite(repetitions) ? Math.trunc(repetitions) : 0, 0),
    SM2_LITE_INTERVALS.length - 1,
  );
  const intervalDays = SM2_LITE_INTERVALS[index]!;
  return {
    intervalDays,
    repetitions: repetitions + 1,
    dueAt: new Date(now.getTime() + intervalDays * DAY_MS).toISOString(),
  };
}

function isDue(passage: ReviewPassage, now: Date): boolean {
  return passage.status === "active" && Date.parse(passage.dueAt) <= now.getTime();
}

function comparePassages(a: ReviewPassage, b: ReviewPassage): number {
  if (a.dueAt !== b.dueAt) return a.dueAt < b.dueAt ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

export function selectDailyQueue(
  passages: readonly ReviewPassage[],
  now: Date,
  limit = DAILY_QUEUE_LIMIT,
): ReviewPassage[] {
  return passages
    .filter((passage) => isDue(passage, now))
    .sort(comparePassages)
    .slice(0, Math.max(0, limit));
}
