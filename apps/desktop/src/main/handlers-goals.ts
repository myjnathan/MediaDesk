import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  countWords,
  GoalError,
  type GoalsSummary,
} from "../../../../packages/core/src/goals/index.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";

function failGoal(error: unknown): IpcResult<never> {
  if (error instanceof GoalError && error.code === "GOAL_INVALID_PAYLOAD") {
    return fail("GOAL_INVALID_PAYLOAD");
  }
  return fail("INTERNAL_ERROR");
}

interface DraftContext {
  wordCounts: Record<string, number>;
  titles: Record<string, string>;
}

async function readDraftContext(deps: DesktopIpcDependencies): Promise<DraftContext> {
  const wordCounts: Record<string, number> = {};
  const titles: Record<string, string> = {};
  if (!deps.runtime) return { wordCounts, titles };
  for (const draft of await deps.runtime.listDrafts()) {
    wordCounts[draft.id] = countWords(draft.markdown ?? "");
    titles[draft.id] = draft.title;
  }
  return { wordCounts, titles };
}

async function summarize(deps: DesktopIpcDependencies): Promise<IpcResult<GoalsSummary>> {
  if (!deps.writingGoals) return fail("INTERNAL_ERROR");
  const { wordCounts, titles } = await readDraftContext(deps);
  return ok(await deps.writingGoals.summary(wordCounts, titles));
}

export function createGoalsHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "goals:summary": async () => {
      try {
        return await summarize(deps);
      } catch (error) {
        return failGoal(error);
      }
    },

    "goals:set-daily-target": async (payload) => {
      if (!isRecord(payload) || typeof payload.targetWords !== "number") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.writingGoals) return fail("INTERNAL_ERROR");
      try {
        await deps.writingGoals.setDailyTarget(payload.targetWords);
        return await summarize(deps);
      } catch (error) {
        return failGoal(error);
      }
    },

    "goals:set-deadline": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (
        !draftId ||
        typeof payload.targetWords !== "number" ||
        typeof payload.deadline !== "string"
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.writingGoals || !deps.runtime) return fail("INTERNAL_ERROR");
      try {
        const draft = await deps.runtime.getDraft(draftId);
        await deps.writingGoals.setDeadline({
          draftId,
          targetWords: payload.targetWords,
          deadline: payload.deadline,
          currentWords: countWords(draft.markdown ?? ""),
        });
        return await summarize(deps);
      } catch (error) {
        if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
          return fail("GOAL_INVALID_PAYLOAD");
        }
        return failGoal(error);
      }
    },

    "goals:remove-deadline": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("INVALID_PAYLOAD");
      if (!deps.writingGoals) return fail("INTERNAL_ERROR");
      try {
        await deps.writingGoals.removeDeadline(draftId);
        return await summarize(deps);
      } catch (error) {
        return failGoal(error);
      }
    },
  };
}
