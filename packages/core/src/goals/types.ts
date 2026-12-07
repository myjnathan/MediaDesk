// Daily writing-goals domain types. Everything here is local and deterministic:
// there is no LLM, network, schedule, push, or publish path.

export type GoalPaceStatus = "ahead" | "on-track" | "behind" | "done" | "overdue";

export type GoalErrorCode = "GOAL_INVALID_PAYLOAD" | "CORRUPT_STORE";

export class GoalError extends Error {
  readonly code: GoalErrorCode;

  constructor(code: GoalErrorCode, message: string) {
    super(`GoalError: ${code}: ${message}`);
    this.name = "GoalError";
    this.code = code;
  }
}

export interface DraftDeadlineGoal {
  targetWords: number;
  deadline: string;
}

export interface GoalsLedgerState {
  /** User-set daily word target; 0 means "not set". */
  dailyTarget: number;
  /** Local date key (YYYY-MM-DD) -> positive words recorded that day. */
  activity: Record<string, number>;
  /** Draft id -> last saved word count, used to derive positive deltas only. */
  baselines: Record<string, number>;
  /** Draft id -> per-draft deadline goal. */
  deadlines: Record<string, DraftDeadlineGoal>;
}

export interface DraftGoalSummary {
  draftId: string;
  title: string;
  targetWords: number;
  currentWords: number;
  remainingWords: number;
  deadline: string;
  daysLeft: number;
  requiredPerDay: number;
  status: GoalPaceStatus;
}

export interface GoalsSummary {
  date: string;
  todayWords: number;
  dailyTarget: number;
  progress: number;
  metTarget: boolean;
  streak: number;
  deadlines: DraftGoalSummary[];
}

export interface DeadlinePace {
  remainingWords: number;
  daysLeft: number;
  requiredPerDay: number;
  status: GoalPaceStatus;
}

export const GOALS_STORAGE_KEY = "goals/state.json";

export const MS_PER_DAY = 86_400_000;

export const EMPTY_GOALS_STATE: GoalsLedgerState = Object.freeze({
  dailyTarget: 0,
  activity: {},
  baselines: {},
  deadlines: {},
});
