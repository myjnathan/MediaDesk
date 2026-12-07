import type { VersionSnapshot } from "../../../../packages/core/src/history/index.ts";
import { countWords } from "../../../../packages/core/src/goals/word-count.ts";
import {
  fail,
  isRecord,
  loadDraft,
  nonEmptyString,
  ok,
  StudioRequestError,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";
import type {
  StudioHistoryRestoreResponse,
  StudioHistoryVersionView,
} from "../shared/ipc-studio-types.ts";

function toView(snapshot: VersionSnapshot): StudioHistoryVersionView {
  return {
    id: snapshot.id,
    title: snapshot.title,
    source: snapshot.source,
    wordCount: snapshot.wordCount,
    createdAt: snapshot.createdAt,
  };
}

function readDraftId(payload: Record<string, unknown>): string | null {
  return nonEmptyString(payload.draftId);
}

export function createHistoryHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const historyList: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = readDraftId(payload);
    if (!draftId) return fail("INVALID_PAYLOAD");
    const history = context.history;
    if (!history) return fail("INTERNAL_ERROR");
    try {
      await loadDraft(context.runtime, draftId);
      const versions = await history.list(draftId);
      return ok({ draftId, versions: versions.map(toView) });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  const historyPreview: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = readDraftId(payload);
    const snapshotId = nonEmptyString(payload.snapshotId);
    if (!draftId || !snapshotId) return fail("INVALID_PAYLOAD");
    const history = context.history;
    if (!history) return fail("INTERNAL_ERROR");
    try {
      const draft = await loadDraft(context.runtime, draftId);
      const preview = await history.preview({
        draftId,
        snapshotId,
        currentMarkdown: draft.markdown,
      });
      if (!preview.ok) return fail("INVALID_PAYLOAD");
      return ok({
        draftId,
        snapshotId,
        source: preview.snapshot.source,
        snapshotTitle: preview.snapshot.title,
        snapshotWordCount: preview.snapshot.wordCount,
        currentWordCount: countWords(draft.markdown),
        hunks: preview.hunks,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  const historySnapshot: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = readDraftId(payload);
    if (!draftId) return fail("INVALID_PAYLOAD");
    if (payload.source !== undefined && payload.source !== "manual-checkpoint") {
      return fail("INVALID_PAYLOAD");
    }
    const history = context.history;
    if (!history) return fail("INTERNAL_ERROR");
    try {
      const draft = await loadDraft(context.runtime, draftId);
      const captured = await history.capture({
        draftId,
        title: draft.title,
        markdown: draft.markdown,
        source: "manual-checkpoint",
      });
      return ok({
        draftId,
        captured: captured.snapshot !== null,
        version: captured.snapshot ? toView(captured.snapshot) : null,
        versions: captured.versions.map(toView),
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  const historyRestore: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = readDraftId(payload);
    const snapshotId = nonEmptyString(payload.snapshotId);
    if (!draftId || !snapshotId) return fail("INVALID_PAYLOAD");
    const history = context.history;
    if (!history) return fail("INTERNAL_ERROR");
    try {
      const draft = await loadDraft(context.runtime, draftId);
      const restored = await history.restore({
        draftId,
        snapshotId,
        currentTitle: draft.title,
        currentMarkdown: draft.markdown,
        save: async (patch) => {
          await context.runtime.saveDraft(draftId, patch);
        },
      });
      if (!restored.ok) return fail("INVALID_PAYLOAD");
      const content =
        restored.status === "restored" ? restored.snapshot.markdown : draft.markdown;
      const title = restored.status === "restored" ? restored.snapshot.title : draft.title;
      const response: StudioHistoryRestoreResponse = {
        status: restored.status,
        draftId,
        title,
        content,
        version: toView(restored.snapshot),
        versions: restored.versions.map(toView),
      };
      return ok(response);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:history-list": historyList,
    "studio:history-preview": historyPreview,
    "studio:history-snapshot": historySnapshot,
    "studio:history-restore": historyRestore,
  };
}
