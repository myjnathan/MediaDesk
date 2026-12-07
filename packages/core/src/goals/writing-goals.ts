// Pure, deterministic writing-goals computations. Every function derives its
// result from its arguments (injected `now` + IANA time zone) so repeated runs
// over the same inputs are identical and no wall clock, randomness, or network
// is read.

import {
  GoalError,
  MS_PER_DAY,
  type DeadlinePace,
  type DraftGoalSummary,
  type GoalPaceStatus,
  type GoalsLedgerState,
  type GoalsSummary,
} from "./types.ts";

/** Render an instant as a YYYY-MM-DD calendar key in the given IANA zone. */
export function localDateKey(date: Date, timeZone: string): string {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "now must be a valid Date");
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
  } catch {
    throw new GoalError("GOAL_INVALID_PAYLOAD", `invalid time zone: ${timeZone}`);
  }
  const lookup = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  const year = lookup("year");
  const month = lookup("month");
  const day = lookup("day");
  if (year.length === 0 || month.length === 0 || day.length === 0) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", `invalid time zone: ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

/** The calendar day immediately before `dateKey` (both YYYY-MM-DD). */
export function previousDateKey(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const cursor = new Date(Date.UTC(year!, month! - 1, day!));
  cursor.setUTCDate(cursor.getUTCDate() - 1);
  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, "0");
  const d = String(cursor.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function calendarDayNumber(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number);
  return Math.floor(Date.UTC(year!, month! - 1, day!) / MS_PER_DAY);
}

function isRealDateKey(dateKey: string): boolean {
  const [year, month, day] = dateKey.split("-").map(Number);
  const cursor = new Date(Date.UTC(year!, month! - 1, day!));
  return (
    cursor.getUTCFullYear() === year &&
    cursor.getUTCMonth() === month! - 1 &&
    cursor.getUTCDate() === day
  );
}

/**
 * Resolve a deadline to a YYYY-MM-DD calendar key in `timeZone`. A date-only
 * string (as `<input type="date">` emits) is a local calendar date and must not
 * pass through a UTC instant, or a west-of-UTC evening would shift it a day
 * earlier; any other string or Date is an absolute instant rendered in `timeZone`.
 */
export function resolveDeadlineDateKey(deadline: string | Date, timeZone: string): string {
  if (typeof deadline === "string") {
    const trimmed = deadline.trim();
    if (DATE_ONLY.test(trimmed)) {
      if (!isRealDateKey(trimmed)) {
        throw new GoalError("GOAL_INVALID_PAYLOAD", "deadline must be a valid date");
      }
      return trimmed;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isNaN(parsed)) {
      throw new GoalError("GOAL_INVALID_PAYLOAD", "deadline must be a valid date");
    }
    return localDateKey(new Date(parsed), timeZone);
  }
  if (!(deadline instanceof Date) || Number.isNaN(deadline.getTime())) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "deadline must be a valid date");
  }
  return localDateKey(deadline, timeZone);
}

/**
 * Whole calendar days from `now`'s local date to the deadline's local date,
 * both resolved in `timeZone`. Positive means the deadline is ahead, 0 means
 * today, negative means past.
 */
export function computeDaysLeft(deadline: string | Date, now: Date, timeZone: string): number {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "now must be a valid Date");
  }
  const deadlineKey = resolveDeadlineDateKey(deadline, timeZone);
  const todayKey = localDateKey(now, timeZone);
  return calendarDayNumber(deadlineKey) - calendarDayNumber(todayKey);
}

/**
 * Fold one draft save into the ledger. Only the positive delta over the draft's
 * previous saved word count is added, keyed by `dateKey`; the baseline always
 * moves to the latest count so a shrink records zero and the next day baselines
 * from the smaller value.
 */
export function applyWordDelta(
  state: GoalsLedgerState,
  draftId: string,
  wordCount: number,
  dateKey: string,
): GoalsLedgerState {
  const baseline = state.baselines[draftId] ?? 0;
  const delta = Math.max(0, wordCount - baseline);
  const activity =
    delta > 0
      ? { ...state.activity, [dateKey]: (state.activity[dateKey] ?? 0) + delta }
      : state.activity;
  return {
    ...state,
    activity,
    baselines: { ...state.baselines, [draftId]: wordCount },
  };
}

/**
 * Count consecutive completed days that met `dailyTarget`, walking back from
 * today. An unmet today is skipped (yesterday's streak survives), but a fully
 * missed prior day ends the streak.
 */
export function computeStreak(
  activity: Record<string, number>,
  dailyTarget: number,
  now: Date,
  timeZone: string,
): number {
  if (!Number.isInteger(dailyTarget) || dailyTarget <= 0) return 0;
  let cursor = localDateKey(now, timeZone);
  if ((activity[cursor] ?? 0) < dailyTarget) cursor = previousDateKey(cursor);
  let streak = 0;
  while ((activity[cursor] ?? 0) >= dailyTarget) {
    streak += 1;
    cursor = previousDateKey(cursor);
  }
  return streak;
}

export interface DeadlinePaceInput {
  targetWords: number;
  currentWords: number;
  deadline: string | Date;
  now: Date;
  dailyTarget: number;
  timeZone: string;
}

/**
 * Required words/day and an ahead/on-track/behind status relative to the daily
 * target. Malformed numbers or dates throw GOAL_INVALID_PAYLOAD; reached targets
 * report "done" and elapsed deadlines report "overdue" so a pace line stays
 * meaningful as time passes.
 */
export function computeDeadlinePace(input: DeadlinePaceInput): DeadlinePace {
  const { targetWords, currentWords, now, dailyTarget } = input;
  if (!Number.isInteger(targetWords) || targetWords < 0) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "targetWords must be a non-negative integer");
  }
  if (!Number.isInteger(currentWords) || currentWords < 0) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "currentWords must be a non-negative integer");
  }
  if (!Number.isInteger(dailyTarget) || dailyTarget < 0) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "dailyTarget must be a non-negative integer");
  }
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new GoalError("GOAL_INVALID_PAYLOAD", "now must be a valid Date");
  }
  const daysLeft = computeDaysLeft(input.deadline, now, input.timeZone);
  const remainingWords = Math.max(0, targetWords - currentWords);
  if (remainingWords === 0) {
    return { remainingWords, daysLeft, requiredPerDay: 0, status: "done" };
  }
  if (daysLeft <= 0) {
    return { remainingWords, daysLeft, requiredPerDay: remainingWords, status: "overdue" };
  }
  const requiredPerDay = Math.ceil(remainingWords / daysLeft);
  const status: GoalPaceStatus =
    dailyTarget <= 0
      ? "behind"
      : requiredPerDay < dailyTarget
        ? "ahead"
        : requiredPerDay === dailyTarget
          ? "on-track"
          : "behind";
  return { remainingWords, daysLeft, requiredPerDay, status };
}

export interface SummaryInputs {
  now: Date;
  timeZone: string;
  /** Current word count per draft, resolved by the caller from live drafts. */
  wordCounts: Record<string, number>;
  titles: Record<string, string>;
}

export function buildGoalsSummary(
  state: GoalsLedgerState,
  inputs: SummaryInputs,
): GoalsSummary {
  const date = localDateKey(inputs.now, inputs.timeZone);
  const todayWords = state.activity[date] ?? 0;
  const dailyTarget = state.dailyTarget;
  const streak = computeStreak(state.activity, dailyTarget, inputs.now, inputs.timeZone);
  const deadlines: DraftGoalSummary[] = Object.entries(state.deadlines)
    .map(([draftId, goal]) => {
      const currentWords = inputs.wordCounts[draftId] ?? 0;
      const pace = computeDeadlinePace({
        targetWords: goal.targetWords,
        currentWords,
        deadline: goal.deadline,
        now: inputs.now,
        dailyTarget,
        timeZone: inputs.timeZone,
      });
      return {
        draftId,
        title: inputs.titles[draftId] ?? "未命名草稿",
        targetWords: goal.targetWords,
        currentWords,
        ...pace,
        deadline: goal.deadline,
      };
    })
    .sort((a, b) =>
      a.daysLeft !== b.daysLeft
        ? a.daysLeft - b.daysLeft
        : a.draftId < b.draftId
          ? -1
          : a.draftId > b.draftId
            ? 1
            : 0,
    );
  return {
    date,
    todayWords,
    dailyTarget,
    progress: dailyTarget > 0 ? todayWords / dailyTarget : 0,
    metTarget: dailyTarget > 0 && todayWords >= dailyTarget,
    streak,
    deadlines,
  };
}
