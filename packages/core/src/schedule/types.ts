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
