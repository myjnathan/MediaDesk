import type {
  ScheduleCreateInput,
  ScheduleItem,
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
