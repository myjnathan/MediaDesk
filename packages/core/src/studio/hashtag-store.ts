// StorageDriver-backed 话题标签库: named sets plus a persisted rotation usage
// map. Every read/write is serialized; nothing here schedules, pushes or
// publishes, so Draft-First is preserved.

import type { StorageDriver } from "../storage/storage-driver.ts";
import {
  HashtagError,
  pickRotation,
  validateHashtagSetInput,
  type HashtagSet,
  type HashtagUsageMap,
} from "./hashtag-sets.ts";

const HASHTAGS_STORAGE_KEY = "studio/hashtag-sets.json";
const ID_PATTERN = /^tag-set-(\d+)$/;

type HashtagStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export interface HashtagStoreOptions {
  storage: HashtagStorage;
  now?: () => Date;
}

export interface HashtagStoreState {
  sets: HashtagSet[];
  usage: HashtagUsageMap;
}

interface StoredState {
  sets: HashtagSet[];
  usage: HashtagUsageMap;
}

function nextSetId(records: readonly HashtagSet[]): string {
  let highest = 0;
  for (const record of records) {
    const match = ID_PATTERN.exec(record.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `tag-set-${String(highest + 1).padStart(4, "0")}`;
}

function copySet(set: HashtagSet): HashtagSet {
  return { ...set, tags: [...set.tags] };
}

function copyState(state: HashtagStoreState): HashtagStoreState {
  return { sets: state.sets.map(copySet), usage: { ...state.usage } };
}

export class HashtagStore {
  readonly #storage: HashtagStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: HashtagStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async list(): Promise<HashtagStoreState> {
    return copyState(await this.#readState());
  }

  async save(value: unknown): Promise<HashtagSet> {
    const draft = validateHashtagSetInput(value);
    const at = this.#now().toISOString();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      if (draft.id !== undefined) {
        const index = state.sets.findIndex((set) => set.id === draft.id);
        if (index < 0) {
          throw new HashtagError("HASHTAG_NOT_FOUND", `hashtag set not found: ${draft.id}`);
        }
        const current = state.sets[index]!;
        const updated: HashtagSet = {
          ...current,
          name: draft.name,
          platform: draft.platform,
          tags: [...draft.tags],
          updatedAt: at,
        };
        state.sets[index] = updated;
        await this.#writeState(state);
        return copySet(updated);
      }
      const created: HashtagSet = {
        id: nextSetId(state.sets),
        name: draft.name,
        platform: draft.platform,
        tags: [...draft.tags],
        createdAt: at,
        updatedAt: at,
      };
      state.sets.push(created);
      await this.#writeState(state);
      return copySet(created);
    });
  }

  async remove(id: string): Promise<{ id: string; removed: boolean }> {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new HashtagError("HASHTAG_INVALID_SET", "hashtag set id is required");
    }
    const setId = id.trim();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      const index = state.sets.findIndex((set) => set.id === setId);
      if (index < 0) {
        throw new HashtagError("HASHTAG_NOT_FOUND", `hashtag set not found: ${setId}`);
      }
      state.sets.splice(index, 1);
      await this.#writeState(state);
      return { id: setId, removed: true };
    });
  }

  async rotate(
    setId: string,
    count?: number,
  ): Promise<{ set: HashtagSet; tags: string[]; usage: HashtagUsageMap }> {
    if (typeof setId !== "string" || setId.trim().length === 0) {
      throw new HashtagError("HASHTAG_INVALID_SET", "hashtag set id is required");
    }
    const target = setId.trim();
    return this.#exclusive(async () => {
      const state = await this.#readState();
      const set = state.sets.find((item) => item.id === target);
      if (!set) throw new HashtagError("HASHTAG_NOT_FOUND", `hashtag set not found: ${target}`);
      const requested = count === undefined ? set.tags.length : Math.max(1, Math.floor(count));
      const rotation = pickRotation(set, requested, state.usage, this.#now());
      state.usage = rotation.usage;
      await this.#writeState(state);
      return { set: copySet(set), tags: rotation.tags, usage: { ...rotation.usage } };
    });
  }

  async #readState(): Promise<StoredState> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(HASHTAGS_STORAGE_KEY);
    } catch {
      throw new HashtagError("HASHTAG_INVALID_SET", "hashtag store is not valid JSON");
    }
    if (raw === null || raw === undefined) return { sets: [], usage: {} };
    if (typeof raw !== "object" || Array.isArray(raw)) {
      throw new HashtagError("HASHTAG_INVALID_SET", "hashtag store must be an object");
    }
    const record = raw as Record<string, unknown>;
    if (!Array.isArray(record.sets)) {
      throw new HashtagError("HASHTAG_INVALID_SET", "hashtag store must contain a sets array");
    }
    const usage: HashtagUsageMap = {};
    if (record.usage && typeof record.usage === "object" && !Array.isArray(record.usage)) {
      for (const [key, value] of Object.entries(record.usage as Record<string, unknown>)) {
        if (typeof value === "string") usage[key] = value;
      }
    }
    return { sets: record.sets as HashtagSet[], usage };
  }

  async #writeState(state: StoredState): Promise<void> {
    await this.#storage.writeJson(HASHTAGS_STORAGE_KEY, state);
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
