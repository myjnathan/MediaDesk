import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { parseOutline } from "../../../../packages/core/src/studio/outline.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import {
  fail,
  isRecord,
  nonEmptyString,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

type ResolvedMarkdown = { ok: true; markdown: string } | { ok: false; result: IpcResult<never> };

// The request carries either a saved draft id or raw markdown; exactly one of the
// two must be present so a caller never silently outlines the wrong source.
async function resolveMarkdown(
  context: StudioInputContext,
  record: Record<string, unknown>,
): Promise<ResolvedMarkdown> {
  const hasDraft = record.draftId !== undefined;
  const hasMarkdown = record.markdown !== undefined;
  if (hasDraft === hasMarkdown) return { ok: false, result: fail("INVALID_PAYLOAD") };
  if (hasMarkdown) {
    if (typeof record.markdown !== "string") return { ok: false, result: fail("INVALID_PAYLOAD") };
    return { ok: true, markdown: record.markdown };
  }
  const draftId = nonEmptyString(record.draftId);
  if (!draftId) return { ok: false, result: fail("INVALID_PAYLOAD") };
  try {
    const draft = await context.runtime.getDraft(draftId);
    return { ok: true, markdown: draft.markdown };
  } catch (error) {
    if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
      return { ok: false, result: fail("DRAFT_NOT_FOUND") };
    }
    return { ok: false, result: fail("INTERNAL_ERROR") };
  }
}

export function createOutlineHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const outline: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const resolved = await resolveMarkdown(context, payload);
    if (!resolved.ok) return resolved.result;
    return ok(parseOutline(resolved.markdown));
  };
  return { "studio:outline": outline };
}
