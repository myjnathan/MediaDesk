import type { StorageDriver } from "../storage/storage-driver.ts";
import { FeedPlanError } from "./feed-plan.ts";

export const FEED_COVERS_STORAGE_KEY = "schedule/feed-covers.json";

type FeedCoverStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface FeedCoverAssetLookup {
  (assetId: string): Promise<boolean>;
}

export interface FeedPlanStoreOptions {
  storage: FeedCoverStorage;
  assetExists?: FeedCoverAssetLookup;
}

export type FeedCoverOverrides = Record<string, string>;

function requiredId(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new FeedPlanError("INVALID_PAYLOAD", `${label} must be a non-empty string`);
  }
  return value.trim();
}

export class FeedPlanStore {
  readonly #storage: FeedCoverStorage;
  readonly #assetExists?: FeedCoverAssetLookup;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: FeedPlanStoreOptions) {
    this.#storage = options.storage;
    this.#assetExists = options.assetExists;
  }

  async listOverrides(): Promise<FeedCoverOverrides> {
    return { ...(await this.#readAll()) };
  }

  async setCover(input: { scheduleId: string; assetId: string }): Promise<FeedCoverOverrides> {
    const scheduleId = requiredId(input.scheduleId, "scheduleId");
    const assetId = requiredId(input.assetId, "assetId");
    if (this.#assetExists && !(await this.#assetExists(assetId))) {
      throw new FeedPlanError("MEDIA_ASSET_MISSING", `asset ${assetId} does not exist`);
    }
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      if (all[scheduleId] === assetId) return { ...all };
      all[scheduleId] = assetId;
      await this.#written(all);
      return { ...all };
    });
  }

  async removeCover(scheduleIdInput: string): Promise<FeedCoverOverrides> {
    const scheduleId = requiredId(scheduleIdInput, "scheduleId");
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      if (!(scheduleId in all)) return { ...all };
      delete all[scheduleId];
      await this.#written(all);
      return { ...all };
    });
  }

  async #readAll(): Promise<FeedCoverOverrides> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(FEED_COVERS_STORAGE_KEY);
    } catch {
      throw new FeedPlanError("INVALID_PAYLOAD", "feed cover store is not valid JSON");
    }
    if (raw === null || raw === undefined) return {};
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new FeedPlanError("INVALID_PAYLOAD", "feed cover store must be an object");
    }
    const overrides: FeedCoverOverrides = {};
    for (const [scheduleId, assetId] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof assetId === "string" && assetId.length > 0) overrides[scheduleId] = assetId;
    }
    return overrides;
  }

  async #written(overrides: FeedCoverOverrides): Promise<void> {
    await this.#storage.writeJson(FEED_COVERS_STORAGE_KEY, overrides);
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
