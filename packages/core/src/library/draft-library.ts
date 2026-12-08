import { countWords } from "../goals/word-count.ts";
import type { ScheduleItem } from "../schedule/types.ts";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import {
  DRAFT_GROUP_FIELDS,
  UNCATEGORIZED_ROW_LABEL,
  defaultViewSort,
  type BuildDraftRowsInput,
  type DraftGroupField,
  type DraftRow,
  type DraftRowStatus,
  type DraftSortField,
  type DraftSortRule,
  type DraftViewDefinition,
  type DraftViewGroup,
  type DraftViewResult,
  type QueueSelectionEntry,
  type QueueSelectionResult,
  type QueueSkipReason,
} from "./types.ts";

const DAY_MS = 86_400_000;
const STATUS_RANK: Record<DraftRowStatus, number> = {
  unscheduled: 0,
  scheduled: 1,
  pushed: 2,
};
const STATUS_ORDER: readonly DraftRowStatus[] = ["unscheduled", "scheduled", "pushed"];
const STATUS_LABEL: Record<DraftRowStatus, string> = {
  unscheduled: "待排期",
  scheduled: "已排期",
  pushed: "已推送",
};

function timeOf(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function earliestPlanned(items: readonly ScheduleItem[]): string | null {
  let best: string | null = null;
  for (const item of items) {
    if (item.status !== "scheduled" || typeof item.plannedAt !== "string") continue;
    if (best === null || item.plannedAt < best) best = item.plannedAt;
  }
  return best;
}

function isPushed(draft: BuildDraftRowsInput["drafts"][number], items: readonly ScheduleItem[]): boolean {
  if (draft.sourceStatus === "pushed" || typeof draft.pushedAt === "string") return true;
  return items.some(
    (item) => item.status === "ready_in_draftbox" || item.status === "completed",
  );
}

function platformFromItems(items: readonly ScheduleItem[]): DraftTargetPlatform | null {
  if (items.length === 0) return null;
  const ordered = [...items].sort((a, b) => {
    const plannedA = timeOf(a.plannedAt);
    const plannedB = timeOf(b.plannedAt);
    if (plannedA !== plannedB) {
      if (plannedA === null) return 1;
      if (plannedB === null) return -1;
      return plannedB - plannedA;
    }
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return ordered[0]!.platform;
}

function platformFromAssignments(
  draftId: string,
  categories: BuildDraftRowsInput["categories"],
): DraftTargetPlatform | null {
  const byPlatform = categories?.assignments[draftId];
  if (!byPlatform) return null;
  const keys = Object.keys(byPlatform).sort();
  return keys.length > 0 ? (keys[0] as DraftTargetPlatform) : null;
}

function categoryOf(
  draftId: string,
  platform: DraftTargetPlatform | null,
  categories: BuildDraftRowsInput["categories"],
): { categoryId: string | null; categoryLabel: string } {
  const byPlatform = categories?.assignments[draftId];
  if (!byPlatform) return { categoryId: null, categoryLabel: UNCATEGORIZED_ROW_LABEL };
  const keys = Object.keys(byPlatform).sort();
  const categoryId =
    (platform !== null ? byPlatform[platform] : undefined) ??
    (keys.length === 1 ? byPlatform[keys[0]!] : undefined) ??
    null;
  if (categoryId === null) return { categoryId: null, categoryLabel: UNCATEGORIZED_ROW_LABEL };
  const label = categories?.labels[categoryId];
  return { categoryId, categoryLabel: label ?? categoryId };
}

/**
 * Derive one property row per draft from drafts, schedule items, content-mix
 * assignments and writing-goal deadlines. Pure and deterministic: never reads
 * the clock, never mutates its inputs, sorted by draftId for a stable baseline.
 */
export function buildDraftRows(input: BuildDraftRowsInput): DraftRow[] {
  const byDraft = new Map<string, ScheduleItem[]>();
  for (const item of input.scheduleItems) {
    const current = byDraft.get(item.draftId);
    if (current) current.push(item);
    else byDraft.set(item.draftId, [item]);
  }

  const seen = new Set<string>();
  const rows: DraftRow[] = [];
  for (const draft of input.drafts) {
    if (seen.has(draft.id)) continue;
    seen.add(draft.id);
    const items = byDraft.get(draft.id) ?? [];
    const pushed = isPushed(draft, items);
    const scheduledAt = earliestPlanned(items);
    const status: DraftRowStatus = pushed
      ? "pushed"
      : scheduledAt !== null
        ? "scheduled"
        : "unscheduled";
    const platform =
      draft.platform ?? platformFromItems(items) ?? platformFromAssignments(draft.id, input.categories);
    const category = categoryOf(draft.id, platform, input.categories);
    const deadline = input.deadlines?.[draft.id]?.deadline;
    rows.push({
      draftId: draft.id,
      title: draft.title,
      platform,
      status,
      categoryId: category.categoryId,
      categoryLabel: category.categoryLabel,
      wordCount: countWords(draft.markdown),
      deadline: typeof deadline === "string" && timeOf(deadline) !== null ? deadline : null,
      updatedAt: draft.updatedAt,
      pushedAt: typeof draft.pushedAt === "string" ? draft.pushedAt : null,
      scheduledAt,
    });
  }
  rows.sort((a, b) => (a.draftId < b.draftId ? -1 : a.draftId > b.draftId ? 1 : 0));
  return rows;
}

function matchesFilter(row: DraftRow, view: DraftViewDefinition, nowMs: number): boolean {
  const filter = view.filter;
  if (filter.platform !== undefined && filter.platform !== null && row.platform !== filter.platform) {
    return false;
  }
  if (filter.status !== undefined && filter.status !== null && row.status !== filter.status) {
    return false;
  }
  if (filter.categoryId !== undefined && filter.categoryId !== null && row.categoryId !== filter.categoryId) {
    return false;
  }
  if (typeof filter.deadlineWithinDays === "number") {
    const deadline = timeOf(row.deadline);
    if (deadline === null) return false;
    const windowMs = filter.deadlineWithinDays * DAY_MS;
    if (deadline < nowMs || deadline > nowMs + windowMs) return false;
  }
  if (typeof filter.text === "string" && filter.text.trim().length > 0) {
    if (!row.title.toLocaleLowerCase().includes(filter.text.trim().toLocaleLowerCase())) return false;
  }
  return true;
}

function compareMaybeNull<T>(a: T | null, b: T | null, compare: (x: T, y: T) => number): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return compare(a, b);
}

function compareField(a: DraftRow, b: DraftRow, field: DraftSortField): number {
  switch (field) {
    case "wordCount":
      return a.wordCount - b.wordCount;
    case "title":
      return a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
    case "status":
      return STATUS_RANK[a.status] - STATUS_RANK[b.status];
    case "platform":
      return compareMaybeNull(a.platform, b.platform, (x, y) => (x < y ? -1 : x > y ? 1 : 0));
    case "deadline":
      return compareMaybeNull(timeOf(a.deadline), timeOf(b.deadline), (x, y) => x - y);
    case "scheduledAt":
      return compareMaybeNull(timeOf(a.scheduledAt), timeOf(b.scheduledAt), (x, y) => x - y);
    case "pushedAt":
      return compareMaybeNull(timeOf(a.pushedAt), timeOf(b.pushedAt), (x, y) => x - y);
    case "updatedAt":
      return compareMaybeNull(timeOf(a.updatedAt), timeOf(b.updatedAt), (x, y) => x - y);
    default:
      return 0;
  }
}

function compareRows(a: DraftRow, b: DraftRow, rules: readonly DraftSortRule[]): number {
  for (const rule of rules) {
    const cmp = compareField(a, b, rule.field);
    if (cmp !== 0) return rule.direction === "asc" ? cmp : -cmp;
  }
  return a.draftId < b.draftId ? -1 : a.draftId > b.draftId ? 1 : 0;
}

function groupKey(row: DraftRow, groupBy: DraftGroupField): string {
  if (groupBy === "status") return row.status;
  if (groupBy === "platform") return row.platform ?? "none";
  return row.categoryId ?? "none";
}

function groupLabel(row: DraftRow | undefined, groupBy: DraftGroupField, key: string): string {
  if (groupBy === "status") return STATUS_LABEL[key as DraftRowStatus] ?? key;
  if (groupBy === "platform") return key === "none" ? "未指定" : key;
  if (key === "none") return UNCATEGORIZED_ROW_LABEL;
  return row?.categoryLabel ?? key;
}

/** Distinct bucket keys from the full row set so empty groups still render. */
function bucketKeys(rows: readonly DraftRow[], groupBy: DraftGroupField): string[] {
  if (groupBy === "status") return [...STATUS_ORDER];
  const seen = new Map<string, DraftRow>();
  for (const row of rows) {
    const key = groupKey(row, groupBy);
    if (!seen.has(key)) seen.set(key, row);
  }
  const keys = [...seen.keys()].filter((key) => key !== "none");
  keys.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  if (seen.has("none")) keys.push("none");
  return keys;
}

function groupRows(rows: readonly DraftRow[], all: readonly DraftRow[], groupBy: DraftGroupField | null): DraftViewGroup[] {
  if (groupBy === null || !DRAFT_GROUP_FIELDS.includes(groupBy)) {
    return [{ key: "all", label: "全部", rows: [...rows] }];
  }
  const buckets = new Map<string, DraftRow[]>();
  for (const key of bucketKeys(all, groupBy)) buckets.set(key, []);
  for (const row of rows) {
    const key = groupKey(row, groupBy);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }
  const firstRow = new Map<string, DraftRow>();
  for (const row of all) {
    const key = groupKey(row, groupBy);
    if (!firstRow.has(key)) firstRow.set(key, row);
  }
  return [...buckets.entries()].map(([key, bucket]) => ({
    key,
    label: groupLabel(firstRow.get(key), groupBy, key),
    rows: bucket,
  }));
}

/**
 * Combine the platform/status/category/deadline/text filters, a stable
 * multi-key sort and optional grouping. Never throws for an empty result: the
 * flat rows list is empty and the group buckets are returned with no rows.
 */
export function applyDraftView(
  rows: readonly DraftRow[],
  view: DraftViewDefinition,
  now: Date = new Date(),
): DraftViewResult {
  const nowMs = now.getTime();
  const filtered = rows.filter((row) => matchesFilter(row, view, nowMs));
  const rules = view.sort.length > 0 ? view.sort : defaultViewSort();
  const sorted = [...filtered].sort((a, b) => compareRows(a, b, rules));
  const groups = groupRows(sorted, rows, view.groupBy);
  return { view, rows: sorted, groups, total: sorted.length };
}

/** The queueing port: only the Draft-First next-open-slot scheduler is called. */
export interface QueueSelectionPort {
  queueNextSlot(input: { draftId: string; platform: DraftTargetPlatform }): Promise<{
    item: { id: string; plannedAt: string | null };
    slot?: { plannedAt: string };
  }>;
}

function skipReasonFor(error: unknown): QueueSkipReason {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "config_missing") return "config_missing";
  if (code === "queue_full") return "queue_full";
  return "invalid_selection";
}

/**
 * Queue each selected eligible draft into its next open EXP-001 slot as a
 * Draft-First scheduled item. Ineligible drafts are reported with a skip
 * reason; no push, publish or network path exists here.
 */
export async function queueDraftSelection(input: {
  draftIds: readonly string[];
  rows: readonly DraftRow[];
  port: QueueSelectionPort;
}): Promise<QueueSelectionResult> {
  const byId = new Map(input.rows.map((row) => [row.draftId, row]));
  const entries: QueueSelectionEntry[] = [];
  const seen = new Set<string>();
  for (const raw of input.draftIds) {
    const draftId = typeof raw === "string" ? raw.trim() : "";
    if (draftId.length === 0 || seen.has(draftId)) continue;
    seen.add(draftId);
    const row = byId.get(draftId);
    if (!row) {
      entries.push({ draftId, queued: false, skipReason: "unknown_draft" });
      continue;
    }
    if (row.status === "pushed") {
      entries.push({ draftId, queued: false, skipReason: "already_pushed" });
      continue;
    }
    if (row.status === "scheduled") {
      entries.push({ draftId, queued: false, skipReason: "already_scheduled" });
      continue;
    }
    if (row.platform === null) {
      entries.push({ draftId, queued: false, skipReason: "no_platform" });
      continue;
    }
    try {
      const result = await input.port.queueNextSlot({ draftId, platform: row.platform });
      const plannedAt =
        result.slot?.plannedAt ??
        (typeof result.item.plannedAt === "string" ? result.item.plannedAt : undefined);
      const entry: QueueSelectionEntry = { draftId, queued: true, itemId: result.item.id };
      if (plannedAt !== undefined) entry.plannedAt = plannedAt;
      entries.push(entry);
    } catch (error) {
      entries.push({ draftId, queued: false, skipReason: skipReasonFor(error) });
    }
  }
  const scheduled = entries.filter((entry) => entry.queued).length;
  return { entries, scheduled, skipped: entries.length - scheduled };
}
