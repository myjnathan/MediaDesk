// Apply half of the bulk scheduler core: write the "ok" rows (one local draft +
// one status "scheduled" ScheduleItem each) and the "update" rows in place.
// Draft-First only: it never pushes or publishes.
import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import type {
  BulkImportMapping,
  BulkImportPlan,
  BulkRowReason,
  BulkRowStatus,
} from "./bulk-import.ts";

export interface BulkImportPort {
  createDraft(input: { title?: string; markdown?: string }): Promise<{ id: string }>;
  saveDraft(draftId: string, patch: { title?: string; markdown?: string }): Promise<{ id: string }>;
  createSchedule(input: {
    draftId: string;
    platform: DraftTargetPlatform;
    plannedAt: string;
  }): Promise<{ id: string }>;
  reschedule(id: string, plannedAt: string): Promise<unknown>;
}

export interface BulkAppliedRow {
  row: number;
  draftId: string;
  scheduleItemId: string;
  externalId: string;
  platform: DraftTargetPlatform;
  plannedAt: string | null;
}

export interface BulkApplyResult {
  created: BulkAppliedRow[];
  updated: BulkAppliedRow[];
  skipped: Array<{ row: number; status: BulkRowStatus; reasons: BulkRowReason[] }>;
  mappings: Record<string, BulkImportMapping>;
}

/** Apply the "ok" rows (new draft + scheduled item) and "update" rows in place. */
export async function applyBulkImport(
  plan: BulkImportPlan,
  port: BulkImportPort,
): Promise<BulkApplyResult> {
  const created: BulkAppliedRow[] = [];
  const updated: BulkAppliedRow[] = [];
  const skipped: BulkApplyResult["skipped"] = [];
  const mappings: Record<string, BulkImportMapping> = {};

  for (const row of plan.rows) {
    if (row.status === "ok" && row.platform !== null && row.plannedAt !== null) {
      const draft = await port.createDraft({ title: row.title, markdown: row.body });
      const item = await port.createSchedule({
        draftId: draft.id,
        platform: row.platform,
        plannedAt: row.plannedAt,
      });
      created.push({
        row: row.row,
        draftId: draft.id,
        scheduleItemId: item.id,
        externalId: row.externalId,
        platform: row.platform,
        plannedAt: row.plannedAt,
      });
      if (row.externalId.length > 0) {
        mappings[row.externalId] = {
          externalId: row.externalId,
          draftId: draft.id,
          scheduleItemId: item.id,
          platform: row.platform,
        };
      }
      continue;
    }
    if (
      row.status === "update" &&
      row.platform !== null &&
      row.matchDraftId !== null &&
      row.matchScheduleItemId !== null
    ) {
      await port.saveDraft(row.matchDraftId, { title: row.title, markdown: row.body });
      if (row.slotSource === "explicit" && row.plannedAt !== null) {
        await port.reschedule(row.matchScheduleItemId, row.plannedAt);
      }
      updated.push({
        row: row.row,
        draftId: row.matchDraftId,
        scheduleItemId: row.matchScheduleItemId,
        externalId: row.externalId,
        platform: row.platform,
        plannedAt: row.plannedAt,
      });
      if (row.externalId.length > 0) {
        mappings[row.externalId] = {
          externalId: row.externalId,
          draftId: row.matchDraftId,
          scheduleItemId: row.matchScheduleItemId,
          platform: row.platform,
        };
      }
      continue;
    }
    skipped.push({ row: row.row, status: row.status, reasons: row.reasons });
  }

  return { created, updated, skipped, mappings };
}
