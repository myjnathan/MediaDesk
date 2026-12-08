// Local marketing-calendar IPC: lists nodes, expands an EXP-023 template into a
// draft, and places that draft into an open EXP-001 queue slot. Draft-First is
// preserved — there is no push or publish path here.
import {
  MarketingCalendarError,
  MarketingCalendarStore,
} from "../../../../packages/core/src/marketing-calendar/store.ts";
import type {
  CalendarCreateDraftResponse,
  CalendarListNodesResponse,
  CalendarScheduleNodeResponse,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

function readOptionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : null;
}

function readOptionalNumber(value: unknown): number | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function buildStore(deps: DesktopIpcDependencies): MarketingCalendarStore | null {
  if (deps.calendarStore) return deps.calendarStore;
  const { storage, runtime, scheduleStore, scheduleQueue } = deps;
  if (!storage || !runtime || !scheduleStore || !scheduleQueue) return null;
  return new MarketingCalendarStore({
    storage,
    templates: { list: () => runtime.templatesStore.list() },
    drafts: { createDraft: (input) => runtime.createDraft(input) },
    schedule: scheduleStore,
    queue: scheduleQueue,
    ...(deps.now ? { now: deps.now } : {}),
  });
}

function failCalendar(error: unknown): ReturnType<typeof fail> {
  if (error instanceof MarketingCalendarError) {
    if (error.code === "INVALID_TIMEZONE") return fail("INVALID_TIMEZONE", error.message);
    return fail("INVALID_PAYLOAD", error.message);
  }
  return fail("INTERNAL_ERROR");
}

export function createCalendarHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  return {
    "calendar:list-nodes": async (payload) => {
      const input = payload === undefined || payload === null ? {} : payload;
      if (!isRecord(input)) return fail("INVALID_PAYLOAD");
      const timezone = readOptionalString(input.timezone);
      const from = readOptionalString(input.from);
      const to = readOptionalString(input.to);
      const leadDays = readOptionalNumber(input.leadDays);
      if (timezone === null || from === null || to === null || leadDays === null) {
        return fail("INVALID_PAYLOAD");
      }
      const store = buildStore(deps);
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const result = await store.listNodes({
          ...(timezone !== undefined ? { timezone } : {}),
          ...(from !== undefined ? { from } : {}),
          ...(to !== undefined ? { to } : {}),
          ...(leadDays !== undefined ? { leadDays } : {}),
        });
        if (!result.ok) {
          return result.code === "INVALID_TIMEZONE"
            ? fail("INVALID_TIMEZONE", result.message)
            : fail("INVALID_PAYLOAD", result.message);
        }
        return ok<CalendarListNodesResponse>({
          timezone: result.timezone,
          today: result.today,
          from: result.from,
          to: result.to,
          nodes: result.nodes,
        });
      } catch (error) {
        return failCalendar(error);
      }
    },

    "calendar:create-draft": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const templateId = nonEmptyString(payload.templateId);
      const nodeDate = nonEmptyString(payload.nodeDate);
      const title = readOptionalString(payload.title);
      const timezone = readOptionalString(payload.timezone);
      if (!templateId || !nodeDate || title === null || timezone === null) {
        return fail("INVALID_PAYLOAD");
      }
      const store = buildStore(deps);
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const result = await store.createDraftFromNode({
          templateId,
          nodeDate,
          ...(title !== undefined ? { title } : {}),
          ...(timezone !== undefined ? { timezone } : {}),
        });
        return ok<CalendarCreateDraftResponse>({
          draft: result.draft,
          text: result.text,
          nodeDate: result.nodeDate,
          timezone: result.timezone,
        });
      } catch (error) {
        return failCalendar(error);
      }
    },

    "calendar:schedule-node": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const nodeDate = nonEmptyString(payload.nodeDate);
      const platform = nonEmptyString(payload.platform);
      const templateId = readOptionalString(payload.templateId);
      const draftId = readOptionalString(payload.draftId);
      const title = readOptionalString(payload.title);
      const timezone = readOptionalString(payload.timezone);
      const leadDays = readOptionalNumber(payload.leadDays);
      if (
        !nodeDate ||
        !platform ||
        templateId === null ||
        draftId === null ||
        title === null ||
        timezone === null ||
        leadDays === null
      ) {
        return fail("INVALID_PAYLOAD");
      }
      const store = buildStore(deps);
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const result = await store.scheduleNodeToQueue({
          nodeDate,
          platform,
          ...(templateId !== undefined ? { templateId } : {}),
          ...(draftId !== undefined ? { draftId } : {}),
          ...(title !== undefined ? { title } : {}),
          ...(timezone !== undefined ? { timezone } : {}),
          ...(leadDays !== undefined ? { leadDays } : {}),
        });
        return ok<CalendarScheduleNodeResponse>({
          scheduled: result.scheduled,
          item: result.item,
          slot: result.slot,
          guardrail: result.guardrail,
          targetDate: result.targetDate,
        });
      } catch (error) {
        return failCalendar(error);
      }
    },
  };
}
