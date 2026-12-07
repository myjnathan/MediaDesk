import { analyzeTitle } from "../../../../packages/core/src/studio/title-score.ts";
import { fail, isRecord, ok, type StudioHandler } from "./studio-support.ts";

export function createTitleScoreHandlers(): Record<string, StudioHandler> {
  const analyze: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    if (typeof payload.title !== "string") return fail("INVALID_PAYLOAD");
    const result = analyzeTitle(payload.title);
    if (!result.ok) return fail("INVALID_PAYLOAD", result.message);
    return ok(result.report);
  };

  return { "studio:title-score": analyze };
}
