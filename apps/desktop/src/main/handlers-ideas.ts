import { IdeaError, type IdeaStatus } from "../../../../packages/core/src/ideas/index.ts";
import { ScheduleError } from "../../../../packages/core/src/schedule/index.ts";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  IdeaConvertResponse,
  IdeaCreateRequest,
  IdeaCreateResponse,
  IdeaDeleteResponse,
  IdeaListRequest,
  IdeaListResponse,
  IdeaScheduleResponse,
  IdeaUpdateRequest,
  IdeaUpdateResponse,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok, readOptionalRecord } from "./ipc-result.ts";

const STATUSES: readonly IdeaStatus[] = ["inbox", "draft", "scheduled"];

function failIdeas(error: unknown): ReturnType<typeof fail> {
  if (error instanceof IdeaError) {
    if (error.code === "NOT_FOUND") return fail("IDEA_NOT_FOUND", error.message);
    if (error.code === "UNAVAILABLE") return fail("INTERNAL_ERROR", error.message);
    return fail("INVALID_PAYLOAD", error.message);
  }
  if (error instanceof ScheduleError) return fail("SCHEDULE_INVALID", error.message);
  return fail("INTERNAL_ERROR");
}

function optionalTags(value: unknown): string[] | undefined | null {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((tag) => typeof tag !== "string")) return null;
  return value as string[];
}

export function createIdeasHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  const store = () => deps.ideasStore;
  return {
    "ideas:list": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      if (record.tag !== undefined && typeof record.tag !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.search !== undefined && typeof record.search !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (record.status !== undefined && !STATUSES.includes(record.status as IdeaStatus)) {
        return fail("INVALID_PAYLOAD");
      }
      const ideas = store();
      if (!ideas) return fail("INTERNAL_ERROR");
      try {
        const query: IdeaListRequest = {};
        if (typeof record.tag === "string") query.tag = record.tag;
        if (typeof record.search === "string") query.search = record.search;
        if (record.status !== undefined) query.status = record.status as IdeaStatus;
        return ok<IdeaListResponse>({ ideas: await ideas.list(query) });
      } catch (error) {
        return failIdeas(error);
      }
    },

    "ideas:create": async (payload) => {
      if (!isRecord(payload) || typeof payload.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.note !== undefined && typeof payload.note !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const tags = optionalTags(payload.tags);
      if (tags === null) return fail("INVALID_PAYLOAD");
      const ideas = store();
      if (!ideas) return fail("INTERNAL_ERROR");
      try {
        const input: IdeaCreateRequest = { title: payload.title };
        if (typeof payload.note === "string") input.note = payload.note;
        if (tags !== undefined) input.tags = tags;
        return ok<IdeaCreateResponse>(await ideas.create(input));
      } catch (error) {
        return failIdeas(error);
      }
    },

    "ideas:update": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (payload.title !== undefined && typeof payload.title !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.note !== undefined && typeof payload.note !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const tags = optionalTags(payload.tags);
      if (tags === null) return fail("INVALID_PAYLOAD");
      const ideas = store();
      if (!ideas) return fail("INTERNAL_ERROR");
      try {
        const input: IdeaUpdateRequest = { id };
        if (typeof payload.title === "string") input.title = payload.title;
        if (typeof payload.note === "string") input.note = payload.note;
        if (tags !== undefined) input.tags = tags;
        return ok<IdeaUpdateResponse>({ idea: await ideas.update(input) });
      } catch (error) {
        return failIdeas(error);
      }
    },

    "ideas:delete": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      const ideas = store();
      if (!ideas) return fail("INTERNAL_ERROR");
      try {
        const result = await ideas.remove(id);
        return ok<IdeaDeleteResponse>({ removed: result.removed, ideas: result.ideas });
      } catch (error) {
        return failIdeas(error);
      }
    },

    "ideas:convert-to-draft": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      const ideas = store();
      if (!ideas || !deps.runtime) return fail("INTERNAL_ERROR");
      try {
        const result = await ideas.convertToDraft(id);
        const draft = await deps.runtime.getDraft(result.draftId);
        return ok<IdeaConvertResponse>({ idea: result.idea, draft });
      } catch (error) {
        return failIdeas(error);
      }
    },

    "ideas:schedule": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      const ideas = store();
      if (!ideas) return fail("INTERNAL_ERROR");
      try {
        const result = await ideas.scheduleIdea(id, payload.platform);
        return ok<IdeaScheduleResponse>({ idea: result.idea, item: result.item });
      } catch (error) {
        return failIdeas(error);
      }
    },
  };
}
