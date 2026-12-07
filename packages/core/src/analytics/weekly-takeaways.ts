import type {
  PlatformSlotConfig,
  ScheduleItem,
} from "../schedule/types.ts";
import {
  buildBuckets,
  engagementRate,
  engagementScore,
  zonedWeekdayHour,
  type EngagementEntry,
} from "./performance.ts";
import {
  MIN_BUCKET_SAMPLES,
  type BestBucketTakeaway,
  type PerformanceRecord,
  type PausedDayTakeaway,
  type TopPostTakeaway,
  type WeeklyTakeaway,
} from "./types.ts";

export interface TakeawayInput {
  records: readonly PerformanceRecord[];
  items: readonly ScheduleItem[];
  configs: readonly PlatformSlotConfig[];
}

function timezoneFor(
  configs: readonly PlatformSlotConfig[],
  platform: ScheduleItem["platform"],
): string {
  return configs.find((config) => config.platform === platform)?.timezone ?? "UTC";
}

/** Join performance records to their schedule items and derive weekday×hour. */
export function collectEngagementEntries(input: TakeawayInput): EngagementEntry[] {
  const itemsById = new Map(input.items.map((item) => [item.id, item]));
  const entries: EngagementEntry[] = [];
  for (const record of input.records) {
    const item = itemsById.get(record.itemId);
    if (!item) continue;
    const slot =
      typeof item.plannedAt === "string"
        ? zonedWeekdayHour(item.plannedAt, timezoneFor(input.configs, item.platform))
        : null;
    entries.push({
      itemId: item.id,
      draftId: item.draftId,
      platform: item.platform,
      dayOfWeek: slot?.dayOfWeek ?? null,
      hour: slot?.hour ?? null,
      engagementRate: engagementRate(record),
      metrics: {
        views: record.views,
        likes: record.likes,
        comments: record.comments,
        saves: record.saves,
      },
    });
  }
  return entries.sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
}

function betterTopPost(a: EngagementEntry, b: EngagementEntry): boolean {
  if (a.engagementRate !== b.engagementRate) return a.engagementRate > b.engagementRate;
  const scoreA = engagementScore(a.metrics);
  const scoreB = engagementScore(b.metrics);
  if (scoreA !== scoreB) return scoreA > scoreB;
  return a.itemId < b.itemId;
}

function pickTopPost(entries: readonly EngagementEntry[]): TopPostTakeaway | null {
  if (entries.length === 0) return null;
  let best = entries[0]!;
  for (const entry of entries) {
    if (betterTopPost(entry, best)) best = entry;
  }
  return {
    kind: "TOP_POST",
    itemId: best.itemId,
    draftId: best.draftId,
    platform: best.platform,
    engagementRate: best.engagementRate,
    metrics: best.metrics,
  };
}

type BucketLike = {
  medianEngagementRate: number;
  sampleCount: number;
  dayOfWeek: number;
  hour: number;
};

function betterBucket(a: BucketLike, b: BucketLike): boolean {
  if (a.medianEngagementRate !== b.medianEngagementRate) {
    return a.medianEngagementRate > b.medianEngagementRate;
  }
  if (a.sampleCount !== b.sampleCount) return a.sampleCount > b.sampleCount;
  if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek < b.dayOfWeek;
  return a.hour < b.hour;
}

function pluralityPlatform(members: readonly EngagementEntry[]): EngagementEntry["platform"] {
  const counts = new Map<EngagementEntry["platform"], number>();
  for (const member of members) {
    counts.set(member.platform, (counts.get(member.platform) ?? 0) + 1);
  }
  let winner: EngagementEntry["platform"] = members[0]!.platform;
  let bestCount = -1;
  for (const platform of [...counts.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const count = counts.get(platform)!;
    if (count > bestCount) {
      bestCount = count;
      winner = platform;
    }
  }
  return winner;
}

function pickBestBucket(input: TakeawayInput, entries: readonly EngagementEntry[]): BestBucketTakeaway | null {
  const eligible = buildBuckets(entries).filter(
    (bucket) => bucket.sampleCount >= MIN_BUCKET_SAMPLES,
  );
  if (eligible.length === 0) return null;
  let best = eligible[0]!;
  for (const bucket of eligible) {
    if (betterBucket(bucket, best)) best = bucket;
  }
  const members = entries.filter(
    (entry) => entry.dayOfWeek === best.dayOfWeek && entry.hour === best.hour,
  );
  const platform = pluralityPlatform(members);
  return {
    kind: "BEST_BUCKET",
    platform,
    timezone: timezoneFor(input.configs, platform),
    slot: { dayOfWeek: best.dayOfWeek, hour: best.hour, minute: 0 },
    sampleCount: best.sampleCount,
    medianEngagementRate: best.medianEngagementRate,
  };
}

function pickPausedDays(input: TakeawayInput): PausedDayTakeaway[] {
  const paused: PausedDayTakeaway[] = [];
  const configs = [...input.configs].sort((a, b) => (a.platform < b.platform ? -1 : a.platform > b.platform ? 1 : 0));
  for (const config of configs) {
    const activeDays = new Set(config.slots.map((slot) => slot.dayOfWeek));
    const counts = new Map<number, number>();
    for (const item of input.items) {
      if (item.platform !== config.platform || typeof item.plannedAt !== "string") continue;
      const slot = zonedWeekdayHour(item.plannedAt, config.timezone);
      if (!slot) continue;
      counts.set(slot.dayOfWeek, (counts.get(slot.dayOfWeek) ?? 0) + 1);
    }
    for (const dayOfWeek of [...counts.keys()].sort((a, b) => a - b)) {
      if (activeDays.has(dayOfWeek)) continue;
      paused.push({
        kind: "PAUSED_DAY",
        platform: config.platform,
        dayOfWeek,
        scheduledCount: counts.get(dayOfWeek)!,
      });
    }
  }
  return paused;
}

/**
 * Deterministic, on-device weekly takeaways. The same inputs always produce
 * deeply equal output; an empty performance log yields no advice at all.
 */
export function runWeeklyTakeaways(input: TakeawayInput): WeeklyTakeaway[] {
  if (input.records.length === 0) return [];
  const entries = collectEngagementEntries(input);
  const takeaways: WeeklyTakeaway[] = [];
  const topPost = pickTopPost(entries);
  if (topPost) takeaways.push(topPost);
  const bestBucket = pickBestBucket(input, entries);
  if (bestBucket) takeaways.push(bestBucket);
  takeaways.push(...pickPausedDays(input));
  return takeaways;
}
