import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  PlatformSlotConfig,
  ScheduleCreateInput,
  ScheduleItem,
  UpcomingSlot,
  WeeklySlot,
} from "../../../../packages/core/src/schedule/types.ts";

export interface ScheduleListResponse {
  items: ScheduleItem[];
  scan: {
    dueCount: number;
    catchUpCount: number;
    staleCount: number;
    message: string | null;
  };
}

export type ScheduleCreateRequest = ScheduleCreateInput;

export interface ScheduleCreateResponse {
  item: ScheduleItem;
}

export interface ScheduleRescheduleRequest {
  id: string;
  plannedAt: string;
}

export interface ScheduleRescheduleResponse {
  item: ScheduleItem;
}

export interface ScheduleCompleteRequest {
  id: string;
}

export interface ScheduleCompleteResponse {
  item: ScheduleItem;
}

export interface ScheduleQueueStateResponse {
  configs: PlatformSlotConfig[];
  previews: Record<string, UpcomingSlot[]>;
}

export interface ScheduleQueueSaveRequest {
  platform: DraftTargetPlatform;
  timezone: string;
  slots: WeeklySlot[];
}

export interface ScheduleQueueSaveResponse {
  config: PlatformSlotConfig;
  preview: UpcomingSlot[];
}

export interface ScheduleQueueNextRequest {
  draftId: string;
  platform: DraftTargetPlatform;
}

export interface ScheduleQueueNextResponse {
  item: ScheduleItem;
  slot: UpcomingSlot;
  preview: UpcomingSlot[];
}
