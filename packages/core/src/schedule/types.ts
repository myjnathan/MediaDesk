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
  guardrailPassed: boolean;
  remoteDraftId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduleCreateInput {
  draftId: string;
  platform: DraftTargetPlatform;
  plannedAt?: string | null;
  guardrailPassed?: boolean;
}

export interface ScheduleScanItem extends ScheduleItem {
  overdueMs: number;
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
