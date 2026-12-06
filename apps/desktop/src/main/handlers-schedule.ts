import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";
import { mapScheduleError } from "./ipc-session-helpers.ts";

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
  };
}
