// Pure schedule helpers for ordering, scanning and account scoping. No host or IPC imports.
import type { ScheduleItem, ScheduleScanItem, ScheduleScanResult } from "./types.ts";
import { scheduleItemDigest } from "./types.ts";

export class ScheduleError extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, message: string) {
    super(`ScheduleError: ${code}: ${message}`);
    this.name = "ScheduleError";
    this.code = code;
    this.detail = message;
  }
}

export function isValidScheduleDate(value: string): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

export function scanScheduleItems(
  items: readonly ScheduleItem[],
  now: Date,
  catchUpLimitMs: number,
): ScheduleScanResult {
  const due: ScheduleScanItem[] = [];
  for (const item of items) {
    if (item.status !== "scheduled" || item.plannedAt === null) continue;
    const planned = Date.parse(item.plannedAt);
    if (Number.isNaN(planned) || planned > now.getTime()) continue;
    if (item.remindedAt && (item.lastNotifiedDigest === undefined ||
      item.lastNotifiedDigest === scheduleItemDigest(item))) continue;
    due.push({ ...item, overdueMs: now.getTime() - planned });
  }
  const catchUp = due.filter((item) => item.overdueMs <= catchUpLimitMs);
  const stale = due.filter((item) => item.overdueMs > catchUpLimitMs);
  return {
    now: now.toISOString(),
    due,
    catchUp,
    stale,
    summary: {
      dueCount: due.length,
      catchUpCount: catchUp.length,
      staleCount: stale.length,
      message: catchUp.length > 0 ? `您有 ${catchUp.length} 条定时创作计划已到时间` : null,
    },
  };
}

function compareScheduleItems(a: ScheduleItem, b: ScheduleItem): number {
  if (a.plannedAt === null && b.plannedAt !== null) return 1;
  if (a.plannedAt !== null && b.plannedAt === null) return -1;
  if (a.plannedAt !== null && b.plannedAt !== null && a.plannedAt !== b.plannedAt) {
    return a.plannedAt < b.plannedAt ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function scheduleAccountOf(item: Pick<ScheduleItem, "accountId">): string | null {
  return item.accountId ?? null;
}

export function matchesScheduleAccount(
  item: Pick<ScheduleItem, "accountId">,
  accountId?: string | null,
): boolean {
  if (accountId === undefined) return true;
  return scheduleAccountOf(item) === (accountId ?? null);
}

export function filterScheduleItems(
  items: readonly ScheduleItem[],
  accountId?: string | null,
): ScheduleItem[] {
  return items.filter((item) => matchesScheduleAccount(item, accountId)).sort(compareScheduleItems);
}
