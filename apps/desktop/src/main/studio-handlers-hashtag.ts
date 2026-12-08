import {
  HASHTAG_PROFILES,
  HashtagError,
  auditDraftTags,
  isHashtagPlatformProfileId,
  parseHashtags,
  removeHashtags,
} from "../../../../packages/core/src/studio/hashtag-sets.ts";
import { buildDraftContext } from "../../../../packages/core/src/automation/rules.ts";
import type {
  HashtagAuditResponse,
  HashtagDeleteResponse,
  HashtagInsertResponse,
  HashtagListView,
  HashtagSaveResponse,
} from "../shared/ipc-studio-hashtag-types.ts";
import { resolveDraftSource } from "./studio-guardrail.ts";
import {
  StudioRequestError,
  fail,
  isRecord,
  loadDraft,
  nonEmptyString,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

function hashtagFailure(error: unknown) {
  if (error instanceof HashtagError) return fail(error.code, error.message);
  if (error instanceof StudioRequestError) return fail(error.code);
  return fail("INTERNAL_ERROR");
}

export function createHashtagHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const runAutomation = async (saved: Parameters<typeof buildDraftContext>[0]): Promise<void> => {
    if (!context.automation) return;
    try {
      await context.automation.run(buildDraftContext(saved));
    } catch (error) {
      // A hashtag insert must not fail because an automation rule failed.
      console.error("[automation] hashtag insert run failed", error);
    }
  };

  const list: StudioHandler = async () => {
    if (!context.hashtagStore) return fail("INTERNAL_ERROR");
    try {
      const state = await context.hashtagStore.list();
      const view: HashtagListView = {
        sets: state.sets,
        profiles: [...HASHTAG_PROFILES],
        usage: state.usage,
      };
      return ok(view);
    } catch (error) {
      return hashtagFailure(error);
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.hashtagStore) return fail("HASHTAG_INVALID_SET");
    try {
      const set = await context.hashtagStore.save(payload);
      const response: HashtagSaveResponse = { set };
      return ok(response);
    } catch (error) {
      return hashtagFailure(error);
    }
  };

  const remove: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.hashtagStore) return fail("HASHTAG_INVALID_SET");
    const id = nonEmptyString(payload.id);
    if (!id) return fail("HASHTAG_INVALID_SET", "hashtag set id is required");
    try {
      const result = await context.hashtagStore.remove(id);
      const response: HashtagDeleteResponse = result;
      return ok(response);
    } catch (error) {
      return hashtagFailure(error);
    }
  };

  const audit: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const platform = payload.platform;
    if (!isHashtagPlatformProfileId(platform)) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const response: HashtagAuditResponse = auditDraftTags(source.markdown, platform);
      return ok(response);
    } catch (error) {
      return hashtagFailure(error);
    }
  };

  const insert: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.hashtagStore) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const setId = nonEmptyString(payload.setId);
    if (!draftId || !setId) return fail("INVALID_PAYLOAD");
    let count: number | undefined;
    if (payload.count !== undefined) {
      if (
        typeof payload.count !== "number" ||
        !Number.isInteger(payload.count) ||
        payload.count < 1
      ) {
        return fail("INVALID_PAYLOAD");
      }
      count = payload.count;
    }
    const shouldRemove = payload.remove === true;

    try {
      const draft = await loadDraft(context.runtime, draftId);
      const state = await context.hashtagStore.list();
      const set = state.sets.find((item) => item.id === setId);
      if (!set) return fail("HASHTAG_NOT_FOUND");
      const auditReport = (content: string) => auditDraftTags(content, set.platform);

      const persist = async (next: string): Promise<HashtagInsertResponse> => {
        const saved = await context.runtime.saveDraft(draftId, { markdown: next });
        if (context.history) {
          await context.history.capture({
            draftId,
            title: saved.title,
            markdown: saved.markdown,
            source: "manual-save",
          });
        }
        await runAutomation(saved);
        return {
          draftId,
          content: saved.markdown,
          title: saved.title,
          inserted: 0,
          tags: [],
          audit: auditReport(saved.markdown),
        };
      };

      if (shouldRemove) {
        const next = removeHashtags(draft.markdown, set.tags);
        const response =
          next === draft.markdown
            ? {
                draftId,
                content: draft.markdown,
                title: draft.title,
                inserted: 0,
                tags: [],
                audit: auditReport(draft.markdown),
              }
            : await persist(next);
        return ok(response);
      }

      const rotation = await context.hashtagStore.rotate(setId, count);
      const existing = new Set(parseHashtags(draft.markdown).map((tag) => tag.toLowerCase()));
      const missing = rotation.tags.filter((tag) => !existing.has(tag.toLowerCase()));
      if (missing.length === 0) {
        const response: HashtagInsertResponse = {
          draftId,
          content: draft.markdown,
          title: draft.title,
          inserted: 0,
          tags: rotation.tags,
          audit: auditReport(draft.markdown),
        };
        return ok(response);
      }
      const next = `${draft.markdown.trimEnd()}\n\n${missing.join(" ")}`;
      const saved = await persist(next);
      return ok({ ...saved, inserted: missing.length, tags: rotation.tags });
    } catch (error) {
      return hashtagFailure(error);
    }
  };

  return {
    "studio:hashtag-list": list,
    "studio:hashtag-save": save,
    "studio:hashtag-delete": remove,
    "studio:hashtag-audit": audit,
    "studio:hashtag-insert": insert,
  };
}
