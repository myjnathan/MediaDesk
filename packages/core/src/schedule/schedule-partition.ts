// Pure schedule helpers for ordering and account scoping. No host or IPC imports.
import type { ScheduleItem } from "./types.ts";

export function isValidScheduleDate(value: string): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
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
