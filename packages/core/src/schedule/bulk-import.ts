// Bulk scheduler core: turn parsed rows into a per-row plan (ok / update /
// duplicate / queue_full / error) with machine-readable reasons, then apply the
// importable rows. Draft-First only: apply creates local drafts and status
// "scheduled" ScheduleItems — it never pushes or publishes.
import { CHANNEL_VARIANT_PROFILES, countWeightedChars } from "../studio/channel-variants.ts";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import {
  normalizeBulkTitle,
  parseBulkDate,
  parseBulkTime,
  resolvePlatformAlias,
  splitBulkTags,
  type BulkRow,
} from "./bulk-import-parse.ts";
import { listOpenSlots, resolveZonedInstant } from "./queue-slots.ts";
import type { PlatformSlotConfig } from "./types.ts";

const MINUTE_MS = 60_000;

export type BulkRowStatus = "ok" | "update" | "duplicate" | "queue_full" | "error";

export type BulkRowReason =
  | "missing_title"
  | "unknown_platform"
  | "missing_date"
  | "invalid_date"
  | "invalid_time"
  | "invalid_local_time"
  | "missing_time"
  | "title_too_long"
  | "body_too_long"
  | "duplicate_external_id"
  | "duplicate_row"
  | "duplicate_existing"
  | "slot_conflict"
  | "queue_full";

const REASON_TEXT: Record<BulkRowReason, string> = {
  missing_title: "缺少标题",
  unknown_platform: "无法识别的平台",
  missing_date: "缺少日期",
  invalid_date: "日期格式无效",
  invalid_time: "时间格式无效",
  invalid_local_time: "该本地时间不存在（夏令时跳变）",
  missing_time: "缺少时间且未启用自动排期",
  title_too_long: "标题超出平台上限",
  body_too_long: "正文超出平台上限",
  duplicate_external_id: "同一外部ID在本表中重复",
  duplicate_row: "与表中更早的行重复",
  duplicate_existing: "已存在相同平台、时间和标题的排期",
  slot_conflict: "该平台此时段已被占用",
  queue_full: "该平台队列时段已排满或未配置",
};

export interface BulkRowPlan {
  row: number;
  status: BulkRowStatus;
  reasons: BulkRowReason[];
  message: string;
  platform: DraftTargetPlatform | null;
  title: string;
  body: string;
  category: string;
  tags: string[];
  cover: string;
  externalId: string;
  plannedAt: string | null;
  slotSource: "explicit" | "queue" | "update" | null;
  matchDraftId: string | null;
  matchScheduleItemId: string | null;
}

export interface BulkImportSummary {
  total: number;
  ok: number;
  update: number;
  duplicate: number;
  queueFull: number;
  error: number;
  importable: number;
}

export interface BulkImportPlan {
  timezone: string;
  autoQueue: boolean;
  updateExisting: boolean;
  rows: BulkRowPlan[];
  summary: BulkImportSummary;
}

export interface ExistingScheduleItem {
  id: string;
  draftId: string;
  platform: DraftTargetPlatform;
  status: string;
  plannedAt: string | null;
  title: string;
}

export interface BulkImportMapping {
  externalId: string;
  draftId: string;
  scheduleItemId: string;
  platform: DraftTargetPlatform;
}

export interface BulkPlanOptions {
  timezone: string;
  autoQueue: boolean;
  updateExisting: boolean;
  now: Date;
  queueConfigs: readonly PlatformSlotConfig[];
  existing: readonly ExistingScheduleItem[];
  mappings: Readonly<Record<string, BulkImportMapping>>;
  horizonDays?: number;
}

function minuteKey(iso: string): number {
  return Math.floor(Date.parse(iso) / MINUTE_MS);
}

function dupKey(platform: DraftTargetPlatform, iso: string, title: string): string {
  return `${platform}|${minuteKey(iso)}|${normalizeBulkTitle(title)}`;
}

function isActive(item: ExistingScheduleItem): boolean {
  return item.status !== "completed" && item.status !== "draft" && item.plannedAt !== null;
}

/**
 * Build a deterministic per-row plan. Rows are processed in order so an open
 * queue slot or an explicit time consumed by an earlier row is unavailable to a
 * later one.
 */
export function planBulkImport(
  rows: readonly BulkRow[],
  options: BulkPlanOptions,
): BulkImportPlan {
  const configByPlatform = new Map<DraftTargetPlatform, PlatformSlotConfig>();
  for (const config of options.queueConfigs) configByPlatform.set(config.platform, config);
  const existingById = new Map<string, ExistingScheduleItem>();
  const existingDup = new Set<string>();
  const occupiedIso = new Map<DraftTargetPlatform, string[]>();
  const occupiedMinutes = new Map<DraftTargetPlatform, Set<number>>();
  for (const item of options.existing) {
    existingById.set(item.id, item);
    if (item.title.trim().length > 0) existingDup.add(dupKey(item.platform, item.plannedAt ?? "", item.title));
    if (!isActive(item)) continue;
    const iso = occupiedIso.get(item.platform) ?? [];
    iso.push(item.plannedAt!);
    occupiedIso.set(item.platform, iso);
    const minutes = occupiedMinutes.get(item.platform) ?? new Set<number>();
    minutes.add(minuteKey(item.plannedAt!));
    occupiedMinutes.set(item.platform, minutes);
  }
  const rowDup = new Set<string>();
  const externalSeen = new Set<string>();
  const planRows: BulkRowPlan[] = [];

  for (const { row, values } of rows) {
    const title = values.title;
    const body = values.body;
    const platform = resolvePlatformAlias(values.platform);
    const externalId = values.externalId;
    const errors: BulkRowReason[] = [];

    if (title.length === 0) errors.push("missing_title");
    if (platform === null) errors.push("unknown_platform");
    if (platform !== null && title.length > 0) {
      const profile = CHANNEL_VARIANT_PROFILES[platform];
      if (countWeightedChars(title) > profile.title) errors.push("title_too_long");
      if (countWeightedChars(body) > profile.body) errors.push("body_too_long");
    }

    let duplicateKind: BulkRowReason | null = null;
    if (externalId.length > 0) {
      if (externalSeen.has(externalId)) duplicateKind = "duplicate_external_id";
      else externalSeen.add(externalId);
    }

    const mapping = externalId.length > 0 ? options.mappings[externalId] : undefined;
    const updateItem =
      options.updateExisting && mapping ? existingById.get(mapping.scheduleItemId) ?? null : null;
    const updating = updateItem !== null;

    let plannedAt: string | null = null;
    let slotSource: BulkRowPlan["slotSource"] = null;
    let queueFull = false;

    if (values.time.length > 0) {
      const date = parseBulkDate(values.date);
      if (!date) errors.push(values.date.length === 0 ? "missing_date" : "invalid_date");
      const time = parseBulkTime(values.time);
      if (!time) errors.push("invalid_time");
      if (date && time) {
        const resolved = resolveZonedInstant(
          date.year,
          date.month,
          date.day,
          time.hour,
          time.minute,
          options.timezone,
        );
        if (resolved === null) errors.push("invalid_local_time");
        else {
          plannedAt = resolved;
          slotSource = "explicit";
        }
      }
    } else if (updating) {
      plannedAt = updateItem.plannedAt;
      slotSource = "update";
    } else if (options.autoQueue) {
      const config = platform !== null ? configByPlatform.get(platform) : undefined;
      if (!config) {
        queueFull = true;
      } else {
        const open = listOpenSlots({
          timezone: config.timezone,
          slots: config.slots,
          occupied: occupiedIso.get(platform!) ?? [],
          now: options.now,
          count: 1,
          horizonDays: options.horizonDays,
        });
        if (open.length === 0) queueFull = true;
        else {
          plannedAt = open[0]!.plannedAt;
          slotSource = "queue";
        }
      }
    } else {
      errors.push("missing_time");
    }

    if (
      errors.length === 0 &&
      !updating &&
      plannedAt !== null &&
      platform !== null &&
      title.length > 0
    ) {
      const key = dupKey(platform, plannedAt, title);
      if (duplicateKind === null) {
        if (existingDup.has(key)) duplicateKind = "duplicate_existing";
        else if (rowDup.has(key)) duplicateKind = "duplicate_row";
      }
      if (duplicateKind === null) {
        const minute = minuteKey(plannedAt);
        if (occupiedMinutes.get(platform)?.has(minute)) errors.push("slot_conflict");
      }
    }

    let status: BulkRowStatus;
    let reasons: BulkRowReason[];
    if (errors.length > 0) {
      status = "error";
      reasons = errors;
    } else if (duplicateKind !== null) {
      status = "duplicate";
      reasons = [duplicateKind];
    } else if (updating) {
      status = "update";
      reasons = [];
    } else if (queueFull) {
      status = "queue_full";
      reasons = ["queue_full"];
    } else {
      status = "ok";
      reasons = [];
    }

    if ((status === "ok" || status === "update") && platform !== null && plannedAt !== null) {
      if (
        status === "update" &&
        updateItem !== null &&
        updateItem.plannedAt !== null &&
        updateItem.plannedAt !== plannedAt
      ) {
        occupiedMinutes.get(updateItem.platform)?.delete(minuteKey(updateItem.plannedAt));
      }
      const iso = occupiedIso.get(platform) ?? [];
      iso.push(plannedAt);
      occupiedIso.set(platform, iso);
      const minutes = occupiedMinutes.get(platform) ?? new Set<number>();
      minutes.add(minuteKey(plannedAt));
      occupiedMinutes.set(platform, minutes);
      if (status === "ok" && title.length > 0) rowDup.add(dupKey(platform, plannedAt, title));
    }

    planRows.push({
      row,
      status,
      reasons,
      message: reasons.map((reason) => REASON_TEXT[reason]).join("；"),
      platform,
      title,
      body,
      category: values.category,
      tags: splitBulkTags(values.tags),
      cover: values.cover,
      externalId,
      plannedAt,
      slotSource,
      matchDraftId: updating ? mapping!.draftId : null,
      matchScheduleItemId: updating ? mapping!.scheduleItemId : null,
    });
  }

  const summary: BulkImportSummary = {
    total: planRows.length,
    ok: planRows.filter((entry) => entry.status === "ok").length,
    update: planRows.filter((entry) => entry.status === "update").length,
    duplicate: planRows.filter((entry) => entry.status === "duplicate").length,
    queueFull: planRows.filter((entry) => entry.status === "queue_full").length,
    error: planRows.filter((entry) => entry.status === "error").length,
    importable: planRows.filter((entry) => entry.status === "ok" || entry.status === "update").length,
  };
  return {
    timezone: options.timezone,
    autoQueue: options.autoQueue,
    updateExisting: options.updateExisting,
    rows: planRows,
    summary,
  };
}

