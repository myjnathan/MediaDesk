import type { GoalsSummary } from "../../../../packages/core/src/goals/index.ts";

export type {
  DraftGoalSummary,
  GoalsSummary,
  GoalPaceStatus,
} from "../../../../packages/core/src/goals/index.ts";

export interface GoalsSetDailyTargetRequest {
  targetWords: number;
}

export interface GoalsSetDeadlineRequest {
  draftId: string;
  targetWords: number;
  deadline: string;
}

export interface GoalsRemoveDeadlineRequest {
  draftId: string;
}

export type GoalsSummaryResponse = GoalsSummary;
