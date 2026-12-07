import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  PlatformSlotConfig,
  UpcomingSlot,
  WeeklySlot,
} from "../../../../packages/core/src/schedule/types.ts";
import type {
  AnalyticsOverview,
  PerformanceRecord,
} from "../../../../packages/core/src/analytics/index.ts";

export type {
  AnalyticsOverview,
  PerformanceBucket,
  PerformanceRecord,
  WeeklyTakeaway,
} from "../../../../packages/core/src/analytics/index.ts";

export type AnalyticsOverviewResponse = AnalyticsOverview;

export interface AnalyticsRecordPerformanceRequest {
  itemId: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
}

export interface AnalyticsRecordPerformanceResponse {
  record: PerformanceRecord;
  overview: AnalyticsOverview;
}

export interface AnalyticsApplyBucketRequest {
  platform: DraftTargetPlatform;
  timezone: string;
  slot: WeeklySlot;
}

export interface AnalyticsApplyBucketResponse {
  config: PlatformSlotConfig;
  preview: UpcomingSlot[];
  overview: AnalyticsOverview;
}
