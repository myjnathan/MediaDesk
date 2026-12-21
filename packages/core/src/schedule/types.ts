import { createHash } from "node:crypto";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

export type ScheduleStatus =
  | "draft"
  | "scheduled"
  | "ready_in_draftbox"
  | "completed"
  | "attention_needed";

export interface ScheduleItem {
  id: string;
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt: string | null;
  status: ScheduleStatus;
  lastError?: string;
  remindedAt?: string;
  lastNotifiedDigest?: string;
  guardrailPassed: boolean;
  remoteDraftId?: string;
  accountId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleCreateInput {
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt?: string | null;
  guardrailPassed?: boolean;
  accountId?: string | null;
}

export interface ScheduleScanItem extends ScheduleItem {
  overdueMs: number;
}

export interface ScheduleDigestItem {
  id: string;
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt: string | null;
  status: ScheduleStatus;
  guardrailPassed: boolean;
}

/** Stable digest over reminder-relevant content, independent of timestamps. */
export function scheduleDigest(items: readonly ScheduleDigestItem[]): string {
  const canonical = [...items]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((item) => [
      item.id,
      item.draftId,
      item.platform,
      item.plannedAt ?? "",
      item.status,
      item.guardrailPassed ? "1" : "0",
    ]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 32);
}

export function scheduleItemDigest(item: ScheduleDigestItem): string {
  return scheduleDigest([item]);
}

export interface ScheduleScanResult {
  now: string;
  due: ScheduleScanItem[];
  catchUp: ScheduleScanItem[];
  stale: ScheduleScanItem[];
  summary: {
    dueCount: number;
    catchUpCount: number;
    staleCount: number;
    message: string | null;
  };
}

/** ISO weekday (1 = Monday … 7 = Sunday) and a wall-clock minute of the day. */
export interface WeeklySlot {
  dayOfWeek: number;
  hour: number;
  minute: number;
}

/** Recurring weekly posting slots for one platform in one IANA timezone. */
export interface PlatformSlotConfig {
  platform: DraftTargetPlatform;
  timezone: string;
  slots: WeeklySlot[];
}

/** A resolved future slot, already converted to an absolute UTC instant. */
export interface UpcomingSlot {
  plannedAt: string;
  dayOfWeek: number;
  hour: number;
  minute: number;
  timezone: string;
}
