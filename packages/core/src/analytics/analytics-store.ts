import type { StorageDriver } from "../storage/storage-driver.ts";
import type { PlatformSlotConfig, UpcomingSlot, WeeklySlot } from "../schedule/types.ts";
import type { ScheduleStore } from "../schedule/schedule-store.ts";
import type { ScheduleQueueStore } from "../schedule/queue-store.ts";
import { isValidTimeZone } from "../schedule/queue-slots.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import { buildBuckets } from "./performance.ts";
import { collectEngagementEntries, runWeeklyTakeaways } from "./weekly-takeaways.ts";
import {
  ANALYTICS_STORAGE_KEY,
  type AnalyticsOverview,
  type PerformanceRecord,
} from "./types.ts";

type AnalyticsStorage = Pick<StorageDriver, "readJson" | "writeJson">;
type SchedulePort = Pick<ScheduleStore, "list">;
type QueuePort = Pick<ScheduleQueueStore, "listConfigs" | "saveConfig" | "preview">;

const MAX_ITEM_ID = 256;

export class AnalyticsError extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, message: string) {
    super(`AnalyticsError: ${code}: ${message}`);
    this.name = "AnalyticsError";
    this.code = code;
    this.detail = message;
  }
}

export interface RecordPerformanceInput {
  itemId: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
}

export interface ApplyBucketInput {
  platform: PlatformSlotConfig["platform"];
  timezone: string;
  slot: WeeklySlot;
}

export interface AnalyticsStoreOptions {
  storage: AnalyticsStorage;
  schedule: SchedulePort;
  queue: QueuePort;
  now?: () => Date;
}

function isMetric(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function normalizeSlot(raw: WeeklySlot): WeeklySlot {
  if (
    !raw ||
    !isIntegerIn(raw.dayOfWeek, 1, 7) ||
    !isIntegerIn(raw.hour, 0, 23) ||
    !isIntegerIn(raw.minute, 0, 59)
  ) {
    throw new AnalyticsError("INVALID_BUCKET", "slot day/hour/minute is out of range");
  }
  return { dayOfWeek: raw.dayOfWeek, hour: raw.hour, minute: raw.minute };
}

function mergeSlot(slots: readonly WeeklySlot[], candidate: WeeklySlot): WeeklySlot[] {
  const merged = [...slots];
  const exists = merged.some(
    (slot) =>
      slot.dayOfWeek === candidate.dayOfWeek &&
      slot.hour === candidate.hour &&
      slot.minute === candidate.minute,
  );
  if (!exists) merged.push(candidate);
  merged.sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour || a.minute - b.minute,
  );
  return merged;
}

function isDraftFirstItem(
  status: string,
  remoteDraftId: string | undefined,
): boolean {
  if (status === "completed" || status === "ready_in_draftbox") return true;
  return typeof remoteDraftId === "string" && remoteDraftId.length > 0;
}

export class AnalyticsStore {
  readonly #storage: AnalyticsStorage;
  readonly #schedule: SchedulePort;
  readonly #queue: QueuePort;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: AnalyticsStoreOptions) {
    this.#storage = options.storage;
    this.#schedule = options.schedule;
    this.#queue = options.queue;
    this.#now = options.now ?? (() => new Date());
  }

  async list(): Promise<PerformanceRecord[]> {
    const records = await this.#readAll();
    return records.sort((a, b) => (a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0));
  }

  async recordPerformance(input: RecordPerformanceInput): Promise<PerformanceRecord> {
    const itemId = typeof input.itemId === "string" ? input.itemId.trim() : "";
    if (itemId.length === 0 || itemId.length > MAX_ITEM_ID) {
      throw new AnalyticsError("INVALID_PERFORMANCE_RECORD", "itemId must be 1-256 characters");
    }
    if (
      !isMetric(input.views) ||
      !isMetric(input.likes) ||
      !isMetric(input.comments) ||
      !isMetric(input.saves)
    ) {
      throw new AnalyticsError(
        "INVALID_PERFORMANCE_RECORD",
        "views/likes/comments/saves must be non-negative integers",
      );
    }
    const item = (await this.#schedule.list()).find((candidate) => candidate.id === itemId);
    if (!item) {
      throw new AnalyticsError("INVALID_PERFORMANCE_RECORD", `unknown schedule item: ${itemId}`);
    }
    if (!isDraftFirstItem(item.status, item.remoteDraftId)) {
      throw new AnalyticsError(
        "INVALID_PERFORMANCE_RECORD",
        "performance can only be recorded for pushed Draft-First items",
      );
    }
    return this.#exclusive(async () => {
      const records = await this.#readAll();
      const record: PerformanceRecord = {
        itemId,
        views: input.views,
        likes: input.likes,
        comments: input.comments,
        saves: input.saves,
        recordedAt: this.#now().toISOString(),
      };
      const index = records.findIndex((entry) => entry.itemId === itemId);
      if (index >= 0) records[index] = record;
      else records.push(record);
      await this.#writeAll(records);
      return record;
    });
  }

  async overview(): Promise<AnalyticsOverview> {
    const [records, items, configs] = await Promise.all([
      this.list(),
      this.#schedule.list(),
      this.#queue.listConfigs(),
    ]);
    const entries = collectEngagementEntries({ records, items, configs });
    return {
      records,
      buckets: buildBuckets(entries),
      takeaways: runWeeklyTakeaways({ records, items, configs }),
    };
  }

  async applyBestBucket(input: ApplyBucketInput): Promise<{
    config: PlatformSlotConfig;
    preview: UpcomingSlot[];
  }> {
    if (!isDraftTarget(input.platform)) {
      throw new AnalyticsError("INVALID_BUCKET", "unknown draft platform");
    }
    if (typeof input.timezone !== "string" || !isValidTimeZone(input.timezone)) {
      throw new AnalyticsError("INVALID_BUCKET", "timezone must be a valid IANA zone");
    }
    const slot = normalizeSlot(input.slot);
    const configs = await this.#queue.listConfigs();
    const existing = configs.find((config) => config.platform === input.platform) ?? null;
    const timezone = existing?.timezone ?? input.timezone;
    const slots = mergeSlot(existing?.slots ?? [], slot);
    const config = await this.#queue.saveConfig({
      platform: input.platform,
      timezone,
      slots,
    });
    const preview = await this.#queue.preview(input.platform);
    return { config, preview };
  }

  async #readAll(): Promise<PerformanceRecord[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(ANALYTICS_STORAGE_KEY);
    } catch {
      throw new AnalyticsError("CORRUPT_STORE", "performance store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new AnalyticsError("CORRUPT_STORE", "performance store must be an array");
    }
    const records: PerformanceRecord[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const record = entry as Partial<PerformanceRecord>;
      if (
        typeof record.itemId !== "string" ||
        record.itemId.length === 0 ||
        !isMetric(record.views) ||
        !isMetric(record.likes) ||
        !isMetric(record.comments) ||
        !isMetric(record.saves)
      ) {
        continue;
      }
      records.push({
        itemId: record.itemId,
        views: record.views,
        likes: record.likes,
        comments: record.comments,
        saves: record.saves,
        recordedAt: typeof record.recordedAt === "string" ? record.recordedAt : "",
      });
    }
    return records;
  }

  async #writeAll(records: PerformanceRecord[]): Promise<void> {
    await this.#storage.writeJson(ANALYTICS_STORAGE_KEY, records);
  }

  async #exclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.#chain;
    let release!: () => void;
    this.#chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }
}
