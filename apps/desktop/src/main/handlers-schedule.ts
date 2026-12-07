import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  EvergreenError,
  FeedPlanError,
  applyFeedReorder,
  buildFeedPlan,
  planFeedReorder,
  ScheduleError,
  type UpcomingSlot,
  type WeeklySlot,
} from "../../../../packages/core/src/schedule/index.ts";
import type { FeedPlanView } from "../shared/ipc-schedule-types.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";
import { mapScheduleError } from "./ipc-session-helpers.ts";

function failSchedule(error: unknown): ReturnType<typeof fail> {
  const code = mapScheduleError(error);
  return error instanceof ScheduleError ? fail(code, error.detail) : fail(code);
}

function failEvergreen(error: unknown): ReturnType<typeof fail> {
  return error instanceof EvergreenError
    ? fail("EVERGREEN_INVALID", error.detail)
    : fail("INTERNAL_ERROR");
}

function failFeed(error: unknown): ReturnType<typeof fail> {
  if (!(error instanceof FeedPlanError)) return fail("INTERNAL_ERROR");
  if (error.code === "MEDIA_ASSET_MISSING") return fail("MEDIA_ASSET_MISSING", error.detail);
  if (error.code === "INVALID_FEED_ORDER") return fail("SCHEDULE_INVALID", error.detail);
  if (error.code === "INVALID_PAYLOAD" || error.code === "INVALID_FEED_PLATFORM") {
    return fail("INVALID_PAYLOAD", error.detail);
  }
  return fail("INTERNAL_ERROR");
}

async function buildFeedPlanView(
  deps: DesktopIpcDependencies,
  platform: DraftTargetPlatform,
): Promise<FeedPlanView> {
  const items = await deps.scheduleStore!.list();
  const drafts = (await deps.runtime!.listDrafts()).map((draft) => ({
    id: draft.id,
    title: draft.title,
    markdown: draft.markdown,
  }));
  const overrides = await deps.feedPlanStore!.listOverrides();
  const plan = buildFeedPlan({ platform, items, drafts, overrides });
  const coverUrls = new Map<string, string>();
  if (deps.mediaLibrary) {
    for (const asset of await deps.mediaLibrary.listAssets()) {
      coverUrls.set(asset.id, asset.fileUrl);
    }
  }
  return {
    ...plan,
    tiles: plan.tiles.map((tile) => ({
      ...tile,
      coverUrl: tile.cover.kind === "asset" ? coverUrls.get(tile.cover.assetId) ?? null : null,
    })),
  };
}

export function createScheduleHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "schedule:list": async () => {
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const items = await deps.scheduleStore.list();
        const scan = await deps.scheduleStore.scan();
        return ok({
          items,
          scan: {
            dueCount: scan.summary.dueCount,
            catchUpCount: scan.summary.catchUpCount,
            staleCount: scan.summary.staleCount,
            message: scan.summary.message,
          },
        });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "schedule:create": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      if (
        payload.plannedAt !== undefined &&
        payload.plannedAt !== null &&
        typeof payload.plannedAt !== "string"
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (payload.guardrailPassed !== undefined && typeof payload.guardrailPassed !== "boolean") {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.create({
          draftId,
          platform: payload.platform,
          plannedAt:
            typeof payload.plannedAt === "string" ? payload.plannedAt : (payload.plannedAt ?? null),
          guardrailPassed:
            typeof payload.guardrailPassed === "boolean" ? payload.guardrailPassed : undefined,
        });
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "schedule:reschedule": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id || typeof payload.plannedAt !== "string") return fail("INVALID_PAYLOAD");
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.reschedule(id, payload.plannedAt);
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "schedule:complete": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      if (!deps.scheduleStore) return fail("INTERNAL_ERROR");
      try {
        const item = await deps.scheduleStore.complete(id);
        return ok({ item });
      } catch (error) {
        return fail(mapScheduleError(error));
      }
    },

    "schedule:queue-state": async () => {
      if (!deps.scheduleQueue) return fail("INTERNAL_ERROR");
      try {
        const configs = await deps.scheduleQueue.listConfigs();
        const previews: Record<string, UpcomingSlot[]> = {};
        for (const config of configs) {
          previews[config.platform] = await deps.scheduleQueue.preview(config.platform);
        }
        return ok({ configs, previews });
      } catch (error) {
        return failSchedule(error);
      }
    },

    "schedule:queue-save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (!isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      if (typeof payload.timezone !== "string" || !Array.isArray(payload.slots)) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.scheduleQueue) return fail("INTERNAL_ERROR");
      try {
        const config = await deps.scheduleQueue.saveConfig({
          platform: payload.platform,
          timezone: payload.timezone,
          slots: payload.slots as WeeklySlot[],
        });
        const preview = await deps.scheduleQueue.preview(config.platform);
        return ok({ config, preview });
      } catch (error) {
        return failSchedule(error);
      }
    },

    "schedule:queue-next-slot": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId || !isDraftTarget(payload.platform)) return fail("INVALID_PAYLOAD");
      if (!deps.scheduleQueue) return fail("INTERNAL_ERROR");
      try {
        const result = await deps.scheduleQueue.queueNextSlot({
          draftId,
          platform: payload.platform,
        });
        return ok(result);
      } catch (error) {
        return failSchedule(error);
      }
    },

    "schedule:evergreen-list": async () => {
      if (!deps.evergreenStore) return fail("INTERNAL_ERROR");
      try {
        return ok({ entries: await deps.evergreenStore.list() });
      } catch (error) {
        return failEvergreen(error);
      }
    },

    "schedule:evergreen-save": async (payload) => {
      if (!isRecord(payload)) return fail("EVERGREEN_INVALID", "payload must be an object");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("EVERGREEN_INVALID", "draftId is required");
      if (!isDraftTarget(payload.platform)) {
        return fail("EVERGREEN_INVALID", "unknown draft platform");
      }
      if (typeof payload.intervalDays !== "number") {
        return fail("EVERGREEN_INVALID", "intervalDays must be a number");
      }
      if (payload.enabled !== undefined && typeof payload.enabled !== "boolean") {
        return fail("EVERGREEN_INVALID", "enabled must be a boolean");
      }
      if (!deps.evergreenStore) return fail("INTERNAL_ERROR");
      try {
        const entry = await deps.evergreenStore.save({
          draftId,
          platform: payload.platform,
          intervalDays: payload.intervalDays,
          enabled: payload.enabled as boolean | undefined,
        });
        return ok({ entry });
      } catch (error) {
        return failEvergreen(error);
      }
    },

    "schedule:evergreen-remove": async (payload) => {
      if (!isRecord(payload)) return fail("EVERGREEN_INVALID", "payload must be an object");
      const draftId = nonEmptyString(payload.draftId);
      if (!draftId) return fail("EVERGREEN_INVALID", "draftId is required");
      if (!isDraftTarget(payload.platform)) {
        return fail("EVERGREEN_INVALID", "unknown draft platform");
      }
      if (!deps.evergreenStore) return fail("INTERNAL_ERROR");
      try {
        return ok(await deps.evergreenStore.remove({ draftId, platform: payload.platform }));
      } catch (error) {
        return failEvergreen(error);
      }
    },

    "schedule:evergreen-recycle": async (payload) => {
      if (!isRecord(payload)) return fail("EVERGREEN_INVALID", "payload must be an object");
      if (!isDraftTarget(payload.platform)) {
        return fail("EVERGREEN_INVALID", "unknown draft platform");
      }
      if (payload.limit !== undefined && typeof payload.limit !== "number") {
        return fail("EVERGREEN_INVALID", "limit must be a number");
      }
      if (!deps.evergreenStore) return fail("INTERNAL_ERROR");
      try {
        return ok(
          await deps.evergreenStore.recycleIntoSlots({
            platform: payload.platform,
            limit: payload.limit as number | undefined,
          }),
        );
      } catch (error) {
        return failEvergreen(error);
      }
    },

    "schedule:feed-plan": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.scheduleStore || !deps.runtime || !deps.feedPlanStore) {
        return fail("INTERNAL_ERROR");
      }
      try {
        return ok({ plan: await buildFeedPlanView(deps, payload.platform) });
      } catch (error) {
        return failFeed(error);
      }
    },

    "schedule:feed-cover": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const scheduleId = nonEmptyString(payload.scheduleId);
      if (!scheduleId) return fail("INVALID_PAYLOAD");
      if (payload.assetId !== null && typeof payload.assetId !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const assetId = payload.assetId === null ? null : nonEmptyString(payload.assetId);
      if (payload.assetId !== null && !assetId) return fail("INVALID_PAYLOAD");
      if (!deps.feedPlanStore) return fail("INTERNAL_ERROR");
      try {
        const overrides =
          assetId === null
            ? await deps.feedPlanStore.removeCover(scheduleId)
            : await deps.feedPlanStore.setCover({ scheduleId, assetId });
        return ok({ overrides });
      } catch (error) {
        return failFeed(error);
      }
    },

    "schedule:feed-reorder": async (payload) => {
      if (!isRecord(payload) || !isDraftTarget(payload.platform)) {
        return fail("INVALID_PAYLOAD");
      }
      if (!Array.isArray(payload.orderedIds) || !payload.orderedIds.every((id) => typeof id === "string")) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.scheduleStore || !deps.runtime || !deps.feedPlanStore) {
        return fail("INTERNAL_ERROR");
      }
      try {
        const items = await deps.scheduleStore.list();
        const plan = planFeedReorder({
          platform: payload.platform,
          items,
          orderedIds: payload.orderedIds as string[],
        });
        await applyFeedReorder(plan, deps.scheduleStore);
        return ok({
          plan: await buildFeedPlanView(deps, payload.platform),
          updates: plan.updates,
        });
      } catch (error) {
        return failFeed(error);
      }
    },
  };
}
