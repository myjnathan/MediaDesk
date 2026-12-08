// Persistent per-platform UTM presets (stored under studio/utm-presets.json)
// behind the studio:utm-config-* IPC. Reads merge saved records over the
// disabled defaults so every platform always has a usable source/medium.
import type { StorageDriver } from "../storage/storage-driver.ts";
import { DRAFT_TARGETS, type DraftTargetPlatform } from "./draft-first.ts";
import {
  defaultUtmPreset,
  tagLinksForPlatform,
  validateUtmPreset,
  type UtmPreset,
  type UtmTaggingResult,
} from "./utm.ts";

type UtmStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export type UtmStoreErrorCode = "INVALID_CONFIG" | "CORRUPT_STORE";

export class UtmStoreError extends Error {
  readonly code: UtmStoreErrorCode;

  constructor(code: UtmStoreErrorCode, message: string) {
    super(`UtmStoreError: ${code}: ${message}`);
    this.name = "UtmStoreError";
    this.code = code;
  }
}

export const UTM_PRESETS_STORAGE_KEY = "studio/utm-presets.json";

interface UtmPresetStoreOptions {
  storage: UtmStorage;
  now?: () => Date;
}

export interface UtmPresetSaveInput {
  platform?: unknown;
  enabled?: unknown;
  source?: unknown;
  medium?: unknown;
  campaign?: unknown;
  term?: unknown;
  content?: unknown;
}

export class UtmPresetStore {
  readonly #storage: UtmStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: UtmPresetStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async get(platform: DraftTargetPlatform): Promise<UtmPreset> {
    const saved = await this.#readAll();
    return saved.find((preset) => preset.platform === platform) ?? defaultUtmPreset(platform);
  }

  async list(): Promise<UtmPreset[]> {
    const saved = await this.#readAll();
    const byPlatform = new Map(saved.map((preset) => [preset.platform, preset]));
    return DRAFT_TARGETS.map(
      (platform) => byPlatform.get(platform) ?? defaultUtmPreset(platform),
    );
  }

  async save(input: UtmPresetSaveInput): Promise<UtmPreset> {
    const validation = validateUtmPreset(input);
    if (!validation.ok) throw new UtmStoreError("INVALID_CONFIG", validation.message);
    const record: UtmPreset = { ...validation.preset, updatedAt: this.#now().toISOString() };
    return this.#exclusive(async () => {
      const all = await this.#readAll();
      const index = all.findIndex((preset) => preset.platform === record.platform);
      if (index >= 0) all[index] = record;
      else all.push(record);
      await this.#storage.writeJson(UTM_PRESETS_STORAGE_KEY, all);
      return record;
    });
  }

  /** Tag an outbound markdown copy for a platform, or return it untouched. */
  async tagMarkdown(
    markdown: string,
    platform: DraftTargetPlatform,
  ): Promise<UtmTaggingResult> {
    const preset = await this.get(platform);
    if (!preset.enabled) {
      return { markdown, links: [], taggedUrls: [], warnings: [] };
    }
    return tagLinksForPlatform(markdown, preset);
  }

  async #readAll(): Promise<UtmPreset[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(UTM_PRESETS_STORAGE_KEY);
    } catch {
      throw new UtmStoreError("CORRUPT_STORE", "UTM preset store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new UtmStoreError("CORRUPT_STORE", "UTM preset store must be an array");
    }
    return raw as UtmPreset[];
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
