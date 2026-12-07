import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  ContentMixError,
  ContentMixStore,
  ScheduleError,
  type ContentMixReport,
  type ContentMixState,
  type UpcomingSlot,
} from "../../../../packages/core/src/schedule/index.ts";
import type { ContentMixResponse } from "../shared/ipc-content-mix-types.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

const MAX_WINDOW_DAYS = 365;

function windowDaysOf(value: unknown): number | undefined | null {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > MAX_WINDOW_DAYS) {
    return null;
  }
  return value;
}

function failMix(error: unknown): ReturnType<typeof fail> {
  if (error instanceof ContentMixError) {
    if (error.code === "INVALID_MIX_TARGETS") return fail("INVALID_MIX_TARGETS", error.detail);
    if (error.code === "UNKNOWN_CATEGORY") return fail("UNKNOWN_CATEGORY", error.detail);
    return fail("INVALID_PAYLOAD", error.detail);
  }
  if (error instanceof ScheduleError) return fail("SCHEDULE_INVALID", error.detail);
  return fail("INTERNAL_ERROR");
}

function makeStore(deps: DesktopIpcDependencies): ContentMixStore | null {
  if (!deps.storage || !deps.scheduleStore) return null;
  return new ContentMixStore({
    storage: deps.storage,
    scheduleStore: deps.scheduleStore,
    now: deps.now,
  });
}

export function createContentMixHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  const store = makeStore(deps);

  const view = async (
    platform: DraftTargetPlatform,
    windowDays: number | undefined,
  ): Promise<ContentMixResponse> => {
    const active = store!;
    return {
      state: await active.getState(platform),
      report: await active.report({ platform, windowDays }),
    };
  };

  const draftIds = async (): Promise<string[]> =>
    deps.runtime ? (await deps.runtime.listDrafts()).map((draft) => draft.id) : [];

  const openSlots = async (
    platform: DraftTargetPlatform,
    count: number,
  ): Promise<UpcomingSlot[]> =>
    deps.scheduleQueue && count > 0 ? deps.scheduleQueue.preview(platform, count) : [];

  return {
    "schedule:content-mix-get": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      const windowDays = windowDaysOf(payload.windowDays);
      if (windowDays === null) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        return ok(await view(payload.platform, windowDays));
      } catch (error) {
        return failMix(error);
      }
    },

    "schedule:content-mix-save": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      if (!Array.isArray(payload.targets)) return fail("INVALID_MIX_TARGETS", "targets must be an array");
      const windowDays = windowDaysOf(payload.windowDays);
      if (windowDays === null) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        await store.saveTargets({ platform: payload.platform, targets: payload.targets });
        return ok(await view(payload.platform, windowDays));
      } catch (error) {
        return failMix(error);
      }
    },

    "schedule:content-mix-assign": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("INVALID_PAYLOAD");
      if (payload.categoryId !== null && typeof payload.categoryId !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const categoryId = payload.categoryId === null ? null : nonEmptyString(payload.categoryId);
      if (payload.categoryId !== null && !categoryId) return fail("INVALID_PAYLOAD");
      const windowDays = windowDaysOf(payload.windowDays);
      if (windowDays === null) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        await store.assign({ platform: payload.platform, draftId, categoryId });
        return ok(await view(payload.platform, windowDays));
      } catch (error) {
        return failMix(error);
      }
    },

    "schedule:content-mix-suggest": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      const windowDays = windowDaysOf(payload.windowDays);
      if (windowDays === null) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const result = await store.suggest({
          platform: payload.platform,
          windowDays,
          draftIds: await draftIds(),
        });
        return ok({
          ...result,
          openSlots: await openSlots(payload.platform, Math.max(1, result.eligibleDraftIds.length)),
        });
      } catch (error) {
        return failMix(error);
      }
    },

    "schedule:content-mix-fill": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      const categoryId = nonEmptyString(payload.categoryId);
      if (!categoryId) return fail("INVALID_PAYLOAD");
      const windowDays = windowDaysOf(payload.windowDays);
      if (windowDays === null) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const ids = await draftIds();
        const eligible = await store.eligibleDrafts({
          platform: payload.platform,
          categoryId,
          draftIds: ids,
        });
        const slots = await openSlots(payload.platform, eligible.length);
        const filled = await store.fillGap({
          platform: payload.platform,
          categoryId,
          draftIds: ids,
          slots: slots.map((slot) => slot.plannedAt),
        });
        const report: ContentMixReport = await store.report({
          platform: payload.platform,
          windowDays,
        });
        const state: ContentMixState = await store.getState(payload.platform);
        return ok({
          queued: filled.queued,
          state,
          report,
          eligibleCount: eligible.length,
        });
      } catch (error) {
        return failMix(error);
      }
    },
  };
}
