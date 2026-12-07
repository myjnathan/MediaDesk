import type { DraftTargetPlatform } from "../studio/draft-first.ts";
import type {
  PerformanceBucket,
  PerformanceMetrics,
} from "./types.ts";

export interface EngagementEntry {
  itemId: string;
  draftId: string;
  platform: DraftTargetPlatform;
  dayOfWeek: number | null;
  hour: number | null;
  engagementRate: number;
  metrics: PerformanceMetrics;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/** Interactions per view; zero views cannot produce a meaningful rate. */
export function engagementRate(metrics: PerformanceMetrics): number {
  const interactions = metrics.likes + metrics.comments + metrics.saves;
  return metrics.views > 0 ? interactions / metrics.views : 0;
}

export function engagementScore(metrics: PerformanceMetrics): number {
  return metrics.likes + metrics.comments + metrics.saves;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle]!;
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** ISO weekday (1=Mon … 7=Sun) and wall-clock hour of an instant in a zone. */
export function zonedWeekdayHour(
  iso: string,
  timeZone: string,
): { dayOfWeek: number; hour: number } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(ms));
  } catch {
    return null;
  }
  let dayOfWeek: number | null = null;
  let hour: number | null = null;
  for (const part of parts) {
    if (part.type === "weekday") dayOfWeek = WEEKDAY_INDEX[part.value] ?? null;
    else if (part.type === "hour") hour = Number(part.value);
  }
  if (dayOfWeek === null || hour === null || !Number.isFinite(hour)) return null;
  return { dayOfWeek, hour };
}

/**
 * Group entries that carry a weekday×hour into deterministic buckets sorted by
 * weekday then hour. Entries without a resolvable slot are ignored here.
 */
export function buildBuckets(entries: readonly EngagementEntry[]): PerformanceBucket[] {
  const groups = new Map<string, { dayOfWeek: number; hour: number; rates: number[] }>();
  for (const entry of entries) {
    if (entry.dayOfWeek === null || entry.hour === null) continue;
    const key = `${entry.dayOfWeek}:${entry.hour}`;
    let group = groups.get(key);
    if (!group) {
      group = { dayOfWeek: entry.dayOfWeek, hour: entry.hour, rates: [] };
      groups.set(key, group);
    }
    group.rates.push(entry.engagementRate);
  }
  return [...groups.values()]
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour)
    .map((group) => ({
      dayOfWeek: group.dayOfWeek,
      hour: group.hour,
      sampleCount: group.rates.length,
      meanEngagementRate:
        group.rates.reduce((sum, rate) => sum + rate, 0) / group.rates.length,
      medianEngagementRate: median(group.rates),
    }));
}
