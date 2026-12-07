import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import type { WeeklySlot } from "../schedule/types.ts";

export const ANALYTICS_STORAGE_KEY = "analytics/performance.json";

/** A weekday×hour bucket needs this many samples before it can be recommended. */
export const MIN_BUCKET_SAMPLES = 3;

export interface PerformanceMetrics {
  views: number;
  likes: number;
  comments: number;
  saves: number;
}

/** One locally logged performance snapshot per completed schedule item. */
export interface PerformanceRecord extends PerformanceMetrics {
  itemId: string;
  recordedAt: string;
}

/** Aggregate engagement for one observed ISO weekday (1=Mon … 7=Sun) × hour. */
export interface PerformanceBucket {
  dayOfWeek: number;
  hour: number;
  sampleCount: number;
  meanEngagementRate: number;
  medianEngagementRate: number;
}

export interface TopPostTakeaway {
  kind: "TOP_POST";
  itemId: string;
  draftId: string;
  platform: DraftTargetPlatform;
  engagementRate: number;
  metrics: PerformanceMetrics;
}

export interface BestBucketTakeaway {
  kind: "BEST_BUCKET";
  platform: DraftTargetPlatform;
  timezone: string;
  slot: WeeklySlot;
  sampleCount: number;
  medianEngagementRate: number;
}

export interface PausedDayTakeaway {
  kind: "PAUSED_DAY";
  platform: DraftTargetPlatform;
  dayOfWeek: number;
  scheduledCount: number;
}

export type WeeklyTakeaway =
  | TopPostTakeaway
  | BestBucketTakeaway
  | PausedDayTakeaway;

export interface AnalyticsOverview {
  records: PerformanceRecord[];
  buckets: PerformanceBucket[];
  takeaways: WeeklyTakeaway[];
}
