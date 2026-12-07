// links:* IPC: on-demand cross-draft wiki-link index and mention conversion.
// Reads and writes local draft markdown only; there is no schedule, push or
// transport call anywhere on this path.

import {
  LinksError,
  collectBacklinks,
  collectUnlinkedMentions,
  convertMention,
  type LinkableDraft,
} from "../../../../packages/core/src/links/index.ts";
import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import type { IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

export type LinksRuntime = Pick<MediaDeskRuntime, "listDrafts" | "getDraft" | "saveDraft">;

function toLinkable(draft: { id: string; title: string; markdown: string }): LinkableDraft {
  return {
    id: draft.id,
    title: typeof draft.title === "string" ? draft.title : "",
    markdown: typeof draft.markdown === "string" ? draft.markdown : "",
  };
}

function failLinks(error: unknown): IpcResult<never> {
  if (error instanceof LinksError) return fail("INVALID_PAYLOAD", error.message);
  if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
    return fail("DRAFT_NOT_FOUND");
  }
  return fail("INTERNAL_ERROR");
}

export function createLinksIpcHandlers(runtime: LinksRuntime): Partial<IpcHandlers> {
  return {
    "links:backlinks": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("INVALID_PAYLOAD");
      try {
        const drafts = (await runtime.listDrafts()).map(toLinkable);
        const target = drafts.find((draft) => draft.id === draftId);
        if (!target) return fail("DRAFT_NOT_FOUND");
        return ok({
          draftId,
          draftTitle: target.title,
          backlinks: collectBacklinks(target, drafts),
        });
      } catch (error) {
        return failLinks(error);
      }
    },

    "links:unlinked": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("INVALID_PAYLOAD");
      try {
        const drafts = (await runtime.listDrafts()).map(toLinkable);
        const target = drafts.find((draft) => draft.id === draftId);
        if (!target) return fail("DRAFT_NOT_FOUND");
        return ok({ draftId, mentions: collectUnlinkedMentions(target, drafts) });
      } catch (error) {
        return failLinks(error);
      }
    },

    "links:convert": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      const targetId = nonEmptyString(payload.targetId);
      if (!draftId || !targetId) return fail("INVALID_PAYLOAD");
      if (
        typeof payload.start !== "number" ||
        typeof payload.end !== "number" ||
        !Number.isInteger(payload.start) ||
        !Number.isInteger(payload.end)
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (typeof payload.expectedText !== "string") return fail("INVALID_PAYLOAD");
      try {
        const source = await runtime.getDraft(draftId);
        await runtime.getDraft(targetId);
        const result = convertMention(source.markdown, {
          start: payload.start,
          end: payload.end,
          expectedText: payload.expectedText,
          targetId,
        });
        await runtime.saveDraft(draftId, { markdown: result.markdown });
        return ok({
          draftId,
          markdown: result.markdown,
          start: result.start,
          end: result.end,
          inserted: result.inserted,
        });
      } catch (error) {
        return failLinks(error);
      }
    },
  };
}
