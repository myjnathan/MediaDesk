import {
  ReviewError,
  type ReviewGrade,
} from "../../../../packages/core/src/review/index.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

const GRADES: readonly ReviewGrade[] = ["keep", "master", "discard"];

function failReview(error: unknown): ReturnType<typeof fail> {
  if (error instanceof ReviewError) {
    if (error.code === "INVALID_PAYLOAD") return fail("INVALID_PAYLOAD", error.message);
    if (error.code === "NOT_FOUND") return fail("REVIEW_NOT_FOUND", error.message);
  }
  return fail("INTERNAL_ERROR");
}

export function createReviewHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "review:daily": async () => {
      if (!deps.reviewStore) return fail("INTERNAL_ERROR");
      try {
        return ok({ items: await deps.reviewStore.selectDailyQueue() });
      } catch (error) {
        return failReview(error);
      }
    },

    "review:save-passage": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId || typeof payload.markdown !== "string") return fail("INVALID_PAYLOAD");
      if (
        typeof payload.start !== "number" ||
        typeof payload.end !== "number" ||
        !Number.isInteger(payload.start) ||
        !Number.isInteger(payload.end)
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.title !== undefined && typeof payload.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.reviewStore) return fail("INTERNAL_ERROR");
      try {
        const passage = await deps.reviewStore.capturePassage({
          draftId,
          markdown: payload.markdown,
          start: payload.start,
          end: payload.end,
          title: typeof payload.title === "string" ? payload.title : undefined,
        });
        return ok({ passage });
      } catch (error) {
        return failReview(error);
      }
    },

    "review:grade": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id || !GRADES.includes(payload.action as ReviewGrade)) return fail("INVALID_PAYLOAD");
      if (!deps.reviewStore) return fail("INTERNAL_ERROR");
      try {
        const passage = await deps.reviewStore.grade(id, payload.action as ReviewGrade);
        return ok({ passage });
      } catch (error) {
        return failReview(error);
      }
    },
  };
}
