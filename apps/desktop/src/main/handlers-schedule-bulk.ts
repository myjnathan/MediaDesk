import {
  BULK_COLUMNS,
  BULK_MAX_TEXT,
  BulkImportError,
  BulkImportStore,
  BulkImportStoreError,
  ScheduleError,
  applyBulkImport,
  detectColumnMap,
  isValidTimeZone,
  parseBulkTable,
  planBulkImport,
  toBulkRows,
  type BulkImportColumnKey,
  type BulkImportColumnMap,
  type BulkImportMapping,
  type BulkImportPlan,
  type BulkImportPort,
  type BulkPlanOptions,
  type ExistingScheduleItem,
  type ScheduleStore,
} from "../../../../packages/core/src/schedule/index.ts";
import type { ScheduleBulkImportPreviewResponse } from "../shared/ipc-schedule-types.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import { mapScheduleError } from "./ipc-session-helpers.ts";

const MAX_ROWS = 500;

interface BulkRequest {
  text: string;
  timezone: string;
  autoQueue: boolean;
  updateExisting: boolean;
  columnMap: Partial<Record<BulkImportColumnKey, string>>;
}

function readBoolean(value: unknown, fallback: boolean): boolean | null {
  if (value === undefined) return fallback;
  return typeof value === "boolean" ? value : null;
}

function readColumnOverrides(value: unknown): Partial<Record<BulkImportColumnKey, string>> | null {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) return null;
  const overrides: Partial<Record<BulkImportColumnKey, string>> = {};
  for (const { key } of BULK_COLUMNS) {
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== "string") return null;
    if (raw.trim().length > 0) overrides[key] = raw.trim();
  }
  return overrides;
}

function readRequest(payload: unknown): BulkRequest | null {
  if (!isRecord(payload)) return null;
  const text = typeof payload.text === "string" ? payload.text : null;
  if (text === null || text.trim().length === 0 || text.length > BULK_MAX_TEXT) return null;
  const timezone = typeof payload.timezone === "string" ? payload.timezone.trim() : "";
  if (!isValidTimeZone(timezone)) return null;
  const autoQueue = readBoolean(payload.autoQueue, true);
  const updateExisting = readBoolean(payload.updateExisting, false);
  if (autoQueue === null || updateExisting === null) return null;
  const columnMap = readColumnOverrides(payload.columnMap);
  if (columnMap === null) return null;
  return { text, timezone, autoQueue, updateExisting, columnMap };
}

function failBulk(error: unknown): ReturnType<typeof fail> {
  if (error instanceof BulkImportError) {
    return error.code === "BULK_MISSING_COLUMN"
      ? fail("BULK_MISSING_COLUMN", error.detail)
      : fail("INVALID_CSV", error.detail);
  }
  if (error instanceof BulkImportStoreError) return fail("INTERNAL_ERROR");
  if (error instanceof ScheduleError) return fail(mapScheduleError(error), error.detail);
  return fail("INTERNAL_ERROR");
}

async function buildPlan(
  deps: DesktopIpcDependencies,
  scheduleStore: ScheduleStore,
  store: BulkImportStore,
  request: BulkRequest,
): Promise<ScheduleBulkImportPreviewResponse> {
  const table = parseBulkTable(request.text);
  const detected = detectColumnMap(table.headers);
  const columns: BulkImportColumnMap = { ...detected, ...request.columnMap };
  if (!columns.platform || !columns.title) {
    throw new BulkImportError("BULK_MISSING_COLUMN", "需要至少包含平台与标题列");
  }
  const rows = toBulkRows(table.headers, table.rows, columns);
  if (rows.length === 0) throw new BulkImportError("INVALID_CSV", "表格没有数据行");
  if (rows.length > MAX_ROWS) {
    throw new BulkImportError("INVALID_CSV", `行数超过上限 ${MAX_ROWS}`);
  }

  const drafts = await deps.runtime!.listDrafts();
  const titleByDraft = new Map(drafts.map((draft) => [draft.id, draft.title]));
  const existing: ExistingScheduleItem[] = (await scheduleStore.list()).map((item) => ({
    id: item.id,
    draftId: item.draftId,
    platform: item.platform,
    status: item.status,
    plannedAt: item.plannedAt,
    title: titleByDraft.get(item.draftId) ?? "",
  }));
  const mappings: Record<string, BulkImportMapping> = {};
  for (const record of await store.list()) {
    mappings[record.externalId] = {
      externalId: record.externalId,
      draftId: record.draftId,
      scheduleItemId: record.scheduleItemId,
      platform: record.platform,
    };
  }
  const options: BulkPlanOptions = {
    timezone: request.timezone,
    autoQueue: request.autoQueue,
    updateExisting: request.updateExisting,
    now: deps.now ? deps.now() : new Date(),
    queueConfigs: await deps.scheduleQueue!.listConfigs(),
    existing,
    mappings,
  };
  const plan: BulkImportPlan = planBulkImport(rows, options);
  return { plan, columns };
}

export function createScheduleBulkHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const store = deps.storage ? new BulkImportStore({ storage: deps.storage, now: deps.now }) : null;

  const ready = (): boolean =>
    store !== null &&
    deps.runtime !== undefined &&
    deps.scheduleStore !== undefined &&
    deps.scheduleQueue !== undefined;

  return {
    "schedule:bulk-import-preview": async (payload) => {
      const request = readRequest(payload);
      if (!request) return fail("INVALID_PAYLOAD");
      if (!ready()) return fail("INTERNAL_ERROR");
      try {
        return ok(await buildPlan(deps, deps.scheduleStore!, store!, request));
      } catch (error) {
        return failBulk(error);
      }
    },

    "schedule:bulk-import-apply": async (payload) => {
      const request = readRequest(payload);
      if (!request) return fail("INVALID_PAYLOAD");
      if (!ready()) return fail("INTERNAL_ERROR");
      try {
        const scheduleStore = deps.scheduleStore!;
        const preview = await buildPlan(deps, scheduleStore, store!, request);
        const port: BulkImportPort = {
          createDraft: (input) => deps.runtime!.createDraft(input),
          saveDraft: (draftId, patch) => deps.runtime!.saveDraft(draftId, patch),
          createSchedule: (input) => scheduleStore.create(input),
          reschedule: (id, plannedAt) => scheduleStore.reschedule(id, plannedAt),
        };
        const result = await applyBulkImport(preview.plan, port);
        const entries = Object.values(result.mappings);
        if (entries.length > 0) await store!.saveMany(entries);
        return ok({
          plan: preview.plan,
          columns: preview.columns,
          result: { created: result.created, updated: result.updated, skipped: result.skipped },
        });
      } catch (error) {
        return failBulk(error);
      }
    },
  };
}
