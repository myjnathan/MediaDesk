import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  THREAD_LIMIT_BOUNDS,
  splitThreadPosts,
  type ThreadSplitOptions,
} from "../../../../packages/core/src/studio/thread-split.ts";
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

// The request carries either a saved draft id (whose X variant is split) or a
// raw markdown selection; exactly one of the two must be present.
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
    const resolved = context.runtime.variantStore
      ? await context.runtime.variantStore.resolve(draftId, "x", draft.title, draft.markdown)
      : draft;
    return { ok: true, markdown: resolved.markdown };
  } catch (error) {
    if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
      return { ok: false, result: fail("DRAFT_NOT_FOUND") };
    }
    return { ok: false, result: fail("INTERNAL_ERROR") };
  }
}

// Returns undefined when the field is absent, null when it is present but not an
// integer inside the clamped bounds, and the number otherwise.
function readLimit(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < THREAD_LIMIT_BOUNDS.min || value > THREAD_LIMIT_BOUNDS.max) return null;
  return value;
}

export function createThreadHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const planThread: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");

    const limit = readLimit(payload.limit);
    if (limit === null) return fail("INVALID_PAYLOAD");
    if (payload.numbering !== undefined && typeof payload.numbering !== "boolean") {
      return fail("INVALID_PAYLOAD");
    }

    const resolved = await resolveMarkdown(context, payload);
    if (!resolved.ok) return resolved.result;

    const options: ThreadSplitOptions = {};
    if (limit !== undefined) options.limit = limit;
    if (typeof payload.numbering === "boolean") options.numbering = payload.numbering;

    const result = splitThreadPosts(resolved.markdown, options);
    if (!result.ok) return fail("SINGLE_TOKEN_TOO_LONG", result.message);
    return ok(result.plan);
  };

  return { "studio:thread-plan": planThread };
}
