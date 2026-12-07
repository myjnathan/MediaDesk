import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  AnalyticsError,
  type AnalyticsOverview,
  type RecordPerformanceInput,
} from "../../../../packages/core/src/analytics/index.ts";
import type { WeeklySlot } from "../../../../packages/core/src/schedule/types.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";

function failAnalytics(error: unknown): IpcResult<never> {
  if (error instanceof AnalyticsError && error.code === "INVALID_PERFORMANCE_RECORD") {
    return fail("INVALID_PERFORMANCE_RECORD", error.detail);
  }
  return fail("INTERNAL_ERROR");
}

export function createAnalyticsHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "analytics:overview": async () => {
      if (!deps.analyticsStore) return fail("INTERNAL_ERROR");
      try {
        return ok(await deps.analyticsStore.overview());
      } catch (error) {
        return failAnalytics(error);
      }
    },

    "analytics:record-performance": async (payload) => {
      if (!isRecord(payload) || typeof payload.itemId !== "string") {
        return fail("INVALID_PERFORMANCE_RECORD");
      }
      if (!deps.analyticsStore) return fail("INTERNAL_ERROR");
      try {
        const record = await deps.analyticsStore.recordPerformance(
          payload as unknown as RecordPerformanceInput,
        );
        const overview = await deps.analyticsStore.overview();
        return ok({ record, overview });
      } catch (error) {
        return failAnalytics(error);
      }
    },

    "analytics:apply-bucket": async (payload) => {
      if (
        !isRecord(payload) ||
        !isDraftTarget(payload.platform) ||
        typeof payload.timezone !== "string" ||
        !isRecord(payload.slot)
      ) {
        return fail("INVALID_PAYLOAD");
      }
      const slot = payload.slot;
      if (
        typeof slot.dayOfWeek !== "number" ||
        typeof slot.hour !== "number" ||
        typeof slot.minute !== "number"
      ) {
        return fail("INVALID_PAYLOAD");
      }
      if (!deps.analyticsStore) return fail("INTERNAL_ERROR");
      try {
        const result = await deps.analyticsStore.applyBestBucket({
          platform: payload.platform,
          timezone: payload.timezone,
          slot: slot as unknown as WeeklySlot,
        });
        const overview: AnalyticsOverview = await deps.analyticsStore.overview();
        return ok({ ...result, overview });
      } catch {
        return fail("INVALID_PAYLOAD");
      }
    },
  };
}
