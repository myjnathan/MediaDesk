import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import { ScheduleError } from "./schedule-store.ts";
import type { ScheduleStore } from "./schedule-store.ts";
import {
  DEFAULT_HORIZON_DAYS,
  computeNextOpenSlot,
  isValidTimeZone,
  listOpenSlots,
} from "./queue-slots.ts";
import type {
  PlatformSlotConfig,
  ScheduleItem,
  UpcomingSlot,
  WeeklySlot,
} from "./types.ts";

export const QUEUE_SLOTS_STORAGE_KEY = "schedule/queue-slots.json";

const MAX_DRAFT_ID = 256;
const MAX_SLOTS = 64;
const QUEUE_PREVIEW_COUNT = 3;

type QueueStorage = Pick<StorageDriver, "readJson" | "writeJson">;
type SchedulePort = Pick<ScheduleStore, "list" | "create">;

export interface QueueNextSlotInput {
  draftId: string;
  platform: PlatformSlotConfig["platform"];
}

export interface QueueNextSlotResult {
  item: ScheduleItem;
  slot: UpcomingSlot;
  preview: UpcomingSlot[];
}

export interface ScheduleQueueStoreOptions {
  storage: QueueStorage;
  scheduleStore: SchedulePort;
  now?: () => Date;
  horizonDays?: number;
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function normalizeSlot(raw: unknown): WeeklySlot {
  if (!raw || typeof raw !== "object") {
    throw new ScheduleError("invalid_input", "each slot must be an object");
  }
  const slot = raw as Record<string, unknown>;
  if (
    !isIntegerIn(slot.dayOfWeek, 1, 7) ||
    !isIntegerIn(slot.hour, 0, 23) ||
    !isIntegerIn(slot.minute, 0, 59)
  ) {
    throw new ScheduleError("invalid_input", "slot day/hour/minute is out of range");
  }
  return { dayOfWeek: slot.dayOfWeek, hour: slot.hour, minute: slot.minute };
}

export function normalizeSlotConfig(input: PlatformSlotConfig): PlatformSlotConfig {
  if (!isDraftTarget(input.platform)) {
    throw new ScheduleError("invalid_input", "unknown draft platform");
  }
  if (!isValidTimeZone(input.timezone)) {
    throw new ScheduleError("invalid_input", "timezone must be a valid IANA zone");
  }
  if (!Array.isArray(input.slots) || input.slots.length === 0) {
    throw new ScheduleError("invalid_input", "at least one weekly slot is required");
  }
  if (input.slots.length > MAX_SLOTS) {
    throw new ScheduleError("invalid_input", `at most ${MAX_SLOTS} slots are allowed`);
  }
  const seen = new Set<string>();
  const slots: WeeklySlot[] = [];
  for (const raw of input.slots) {
    const slot = normalizeSlot(raw);
    const key = `${slot.dayOfWeek}:${slot.hour}:${slot.minute}`;
    if (seen.has(key)) continue;
    seen.add(key);
    slots.push(slot);
  }
  slots.sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek || a.hour - b.hour || a.minute - b.minute,
  );
  return { platform: input.platform, timezone: input.timezone, slots };
}

export class ScheduleQueueStore {
  readonly #storage: QueueStorage;
  readonly #schedule: SchedulePort;
  readonly #now: () => Date;
  readonly #horizonDays: number;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: ScheduleQueueStoreOptions) {
    this.#storage = options.storage;
    this.#schedule = options.scheduleStore;
    this.#now = options.now ?? (() => new Date());
    this.#horizonDays = options.horizonDays ?? DEFAULT_HORIZON_DAYS;
  }

  async listConfigs(): Promise<PlatformSlotConfig[]> {
    return this.#readAll();
  }

  async saveConfig(input: PlatformSlotConfig): Promise<PlatformSlotConfig> {
    const config = normalizeSlotConfig(input);
    return this.#exclusive(async () => {
      const configs = await this.#readAll();
      const index = configs.findIndex((entry) => entry.platform === config.platform);
      if (index >= 0) configs[index] = config;
      else configs.push(config);
      await this.#writeAll(configs);
      return config;
    });
  }

  async preview(
    platform: PlatformSlotConfig["platform"],
    count = QUEUE_PREVIEW_COUNT,
  ): Promise<UpcomingSlot[]> {
    const config = await this.#configFor(platform);
    if (!config) return [];
    return this.#openSlots(config, await this.#occupied(platform), count);
  }

  async queueNextSlot(input: QueueNextSlotInput): Promise<QueueNextSlotResult> {
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (draftId.length === 0 || draftId.length > MAX_DRAFT_ID) {
      throw new ScheduleError("invalid_input", "draftId must be 1-256 characters");
    }
    if (!isDraftTarget(input.platform)) {
      throw new ScheduleError("invalid_input", "unknown draft platform");
    }
    return this.#exclusive(async () => {
      const config = await this.#configFor(input.platform);
      if (!config) {
        throw new ScheduleError(
          "config_missing",
          `尚未为该平台配置队列时段：${input.platform}`,
        );
      }
      const occupied = await this.#occupied(input.platform);
      const slot = computeNextOpenSlot({
        timezone: config.timezone,
        slots: config.slots,
        occupied,
        now: this.#now(),
        horizonDays: this.#horizonDays,
      });
      if (!slot) {
        throw new ScheduleError(
          "queue_full",
          "该平台的队列时段已全部占满，请调整队列时段或手动指定时间。",
        );
      }
      const item = await this.#schedule.create({
        draftId,
        platform: input.platform,
        plannedAt: slot.plannedAt,
      });
      const preview = await this.#openSlots(
        config,
        [...occupied, item.plannedAt],
        QUEUE_PREVIEW_COUNT,
      );
      return { item, slot, preview };
    });
  }

  #openSlots(
    config: PlatformSlotConfig,
    occupied: ReadonlyArray<string | null>,
    count: number,
  ): UpcomingSlot[] {
    return listOpenSlots({
      timezone: config.timezone,
      slots: config.slots,
      occupied,
      now: this.#now(),
      count,
      horizonDays: this.#horizonDays,
    });
  }

  async #occupied(platform: PlatformSlotConfig["platform"]): Promise<string[]> {
    const items = await this.#schedule.list();
    return items
      .filter(
        (item) =>
          item.platform === platform &&
          typeof item.plannedAt === "string" &&
          item.status !== "completed" &&
          item.status !== "draft",
      )
      .map((item) => item.plannedAt as string);
  }

  async #configFor(
    platform: PlatformSlotConfig["platform"],
  ): Promise<PlatformSlotConfig | null> {
    const configs = await this.#readAll();
    return configs.find((config) => config.platform === platform) ?? null;
  }

  async #readAll(): Promise<PlatformSlotConfig[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(QUEUE_SLOTS_STORAGE_KEY);
    } catch {
      throw new ScheduleError("corrupt_store", "queue slot store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new ScheduleError("corrupt_store", "queue slot store must be an array");
    }
    return raw as PlatformSlotConfig[];
  }

  async #writeAll(configs: PlatformSlotConfig[]): Promise<void> {
    await this.#storage.writeJson(QUEUE_SLOTS_STORAGE_KEY, configs);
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
