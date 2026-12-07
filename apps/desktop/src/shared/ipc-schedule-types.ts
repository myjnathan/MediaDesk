import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  PlatformSlotConfig,
  ScheduleCreateInput,
  ScheduleItem,
  UpcomingSlot,
  WeeklySlot,
} from "../../../../packages/core/src/schedule/types.ts";
import type { EvergreenEntry } from "../../../../packages/core/src/schedule/evergreen.ts";
import type {
  FeedPlan,
  FeedReorderUpdate,
  FeedTile,
} from "../../../../packages/core/src/schedule/feed-plan.ts";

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

export interface ScheduleEvergreenListResponse {
  entries: EvergreenEntry[];
}

export interface ScheduleEvergreenSaveResponse {
  entry: EvergreenEntry;
}

export interface ScheduleEvergreenRemoveResponse {
  removed: boolean;
  entries: EvergreenEntry[];
}

export interface ScheduleEvergreenRecycleResponse {
  queued: ScheduleItem[];
  unfilled: number;
  entries: EvergreenEntry[];
}

export interface FeedTileView extends FeedTile {
  /** Resolved file URL for an asset cover, null when it cannot be displayed. */
  coverUrl: string | null;
}

export interface FeedPlanView extends Omit<FeedPlan, "tiles"> {
  tiles: FeedTileView[];
}

export interface ScheduleFeedPlanRequest {
  platform: DraftTargetPlatform;
}

export interface ScheduleFeedPlanResponse {
  plan: FeedPlanView;
}

export interface ScheduleFeedCoverRequest {
  scheduleId: string;
  assetId: string | null;
}

export interface ScheduleFeedCoverResponse {
  overrides: Record<string, string>;
}

export interface ScheduleFeedReorderRequest {
  platform: DraftTargetPlatform;
  orderedIds: string[];
}

export interface ScheduleFeedReorderResponse {
  plan: FeedPlanView;
  updates: FeedReorderUpdate[];
}
