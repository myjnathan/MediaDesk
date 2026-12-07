import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import {
  CONTENT_MIX_STORAGE_KEY,
  ContentMixError,
  MAX_MIX_CATEGORY_ID,
  computeContentMix,
  normalizeMixTargets,
  suggestCategory,
  type ContentMixReport,
  type MixSuggestion,
  type MixTarget,
} from "./content-mix.ts";
import type { ScheduleStore } from "./schedule-store.ts";
import type { ScheduleItem } from "./types.ts";

const MAX_DRAFT_ID = 256;

type MixStorage = Pick<StorageDriver, "readJson" | "writeJson">;
type SchedulePort = Pick<ScheduleStore, "list" | "create">;

interface StoredContentMix {
  /** Category target plans keyed by platform. */
  platforms: Record<string, MixTarget[]>;
  /** draftId -> platform -> categoryId. */
  assignments: Record<string, Record<string, string>>;
}

/** A platform-scoped view: its category plan plus each draft's assigned category. */
export interface ContentMixState {
  platform: DraftTargetPlatform;
  categories: MixTarget[];
  assignments: Record<string, string>;
}

export interface ContentMixStoreOptions {
  storage: MixStorage;
  scheduleStore: SchedulePort;
  now?: () => Date;
}

export interface ContentMixReportInput {
  platform: DraftTargetPlatform;
  windowDays?: number;
}

export interface ContentMixSuggestInput extends ContentMixReportInput {
  draftIds: readonly string[];
}

export interface ContentMixSuggestResult {
  suggestion: MixSuggestion | null;
  eligibleDraftIds: string[];
  report: ContentMixReport;
  state: ContentMixState;
}

export interface ContentMixFillInput {
  platform: DraftTargetPlatform;
  categoryId: string;
  draftIds: readonly string[];
  slots: readonly string[];
}

export interface ContentMixFillResult {
  queued: ScheduleItem[];
  state: ContentMixState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requirePlatform(value: unknown): DraftTargetPlatform {
  if (!isDraftTarget(value)) {
    throw new ContentMixError("INVALID_PAYLOAD", "unknown draft platform");
  }
  return value;
}

function requireDraftId(value: unknown): string {
  const draftId = typeof value === "string" ? value.trim() : "";
  if (draftId.length === 0 || draftId.length > MAX_DRAFT_ID) {
    throw new ContentMixError("INVALID_PAYLOAD", "draftId must be 1-256 characters");
  }
  return draftId;
}

export class ContentMixStore {
  readonly #storage: MixStorage;
  readonly #schedule: SchedulePort;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: ContentMixStoreOptions) {
    this.#storage = options.storage;
    this.#schedule = options.scheduleStore;
    this.#now = options.now ?? (() => new Date());
  }

  async getState(platform: DraftTargetPlatform): Promise<ContentMixState> {
    const target = requirePlatform(platform);
    return this.#stateFrom(await this.#read(), target);
  }

  async saveTargets(input: {
    platform: DraftTargetPlatform;
    targets: unknown;
  }): Promise<ContentMixState> {
    const platform = requirePlatform(input.platform);
    const targets = normalizeMixTargets(input.targets);
    return this.#exclusive(async () => {
      const data = await this.#read();
      const allowed = new Set(targets.map((entry) => entry.categoryId));
      data.platforms[platform] = targets;
      for (const [draftId, byPlatform] of Object.entries(data.assignments)) {
        const assigned = byPlatform[platform];
        if (assigned === undefined) continue;
        if (allowed.has(assigned)) continue;
        delete byPlatform[platform];
        if (Object.keys(byPlatform).length === 0) delete data.assignments[draftId];
      }
      await this.#write(data);
      return this.#stateFrom(data, platform);
    });
  }

  async assign(input: {
    platform: DraftTargetPlatform;
    draftId: string;
    categoryId: string | null;
  }): Promise<ContentMixState> {
    const platform = requirePlatform(input.platform);
    const draftId = requireDraftId(input.draftId);
    const categoryId = input.categoryId === null ? null : input.categoryId.trim();
    if (categoryId !== null && (categoryId.length === 0 || categoryId.length > MAX_MIX_CATEGORY_ID)) {
      throw new ContentMixError("INVALID_PAYLOAD", "categoryId must be 1-64 characters or null");
    }
    return this.#exclusive(async () => {
      const data = await this.#read();
      if (categoryId !== null) {
        const known = data.platforms[platform] ?? [];
        if (!known.some((entry) => entry.categoryId === categoryId)) {
          throw new ContentMixError("UNKNOWN_CATEGORY", `unknown category: ${categoryId}`);
        }
        const current = data.assignments[draftId];
        data.assignments[draftId] = current
          ? { ...current, [platform]: categoryId }
          : { [platform]: categoryId };
      } else if (data.assignments[draftId]) {
        const byPlatform = { ...data.assignments[draftId]! };
        delete byPlatform[platform];
        if (Object.keys(byPlatform).length === 0) delete data.assignments[draftId];
        else data.assignments[draftId] = byPlatform;
      }
      await this.#write(data);
      return this.#stateFrom(data, platform);
    });
  }

  /** Remove a platform category; its items fall back to 未分类 in the report. */
  async deleteCategory(input: {
    platform: DraftTargetPlatform;
    categoryId: string;
  }): Promise<ContentMixState> {
    const platform = requirePlatform(input.platform);
    const categoryId = typeof input.categoryId === "string" ? input.categoryId.trim() : "";
    if (categoryId.length === 0) {
      throw new ContentMixError("INVALID_PAYLOAD", "categoryId is required");
    }
    return this.#exclusive(async () => {
      const data = await this.#read();
      data.platforms[platform] = (data.platforms[platform] ?? []).filter(
        (entry) => entry.categoryId !== categoryId,
      );
      for (const [draftId, byPlatform] of Object.entries(data.assignments)) {
        if (byPlatform[platform] !== categoryId) continue;
        delete byPlatform[platform];
        if (Object.keys(byPlatform).length === 0) delete data.assignments[draftId];
      }
      await this.#write(data);
      return this.#stateFrom(data, platform);
    });
  }

  async report(input: ContentMixReportInput): Promise<ContentMixReport> {
    const platform = requirePlatform(input.platform);
    const data = await this.#read();
    return this.#report(data, platform, input.windowDays);
  }

  async suggest(input: ContentMixSuggestInput): Promise<ContentMixSuggestResult> {
    const platform = requirePlatform(input.platform);
    const data = await this.#read();
    const report = await this.#report(data, platform, input.windowDays);
    const suggestion = suggestCategory(report);
    const eligibleDraftIds =
      suggestion === null
        ? []
        : await this.#eligible(data, platform, suggestion.categoryId, input.draftIds);
    return { suggestion, eligibleDraftIds, report, state: this.#stateFrom(data, platform) };
  }

  async eligibleDrafts(input: {
    platform: DraftTargetPlatform;
    categoryId: string;
    draftIds: readonly string[];
  }): Promise<string[]> {
    const platform = requirePlatform(input.platform);
    const data = await this.#read();
    return this.#eligible(data, platform, input.categoryId, input.draftIds);
  }

  /**
   * Create Draft-First schedule items only (status "scheduled", no push): place
   * eligible drafts of the category into the supplied open slots.
   */
  async fillGap(input: ContentMixFillInput): Promise<ContentMixFillResult> {
    const platform = requirePlatform(input.platform);
    const categoryId = typeof input.categoryId === "string" ? input.categoryId.trim() : "";
    if (categoryId.length === 0) {
      throw new ContentMixError("INVALID_PAYLOAD", "categoryId is required");
    }
    const slots = Array.isArray(input.slots) ? input.slots : [];
    for (const slot of slots) {
      if (typeof slot !== "string" || Number.isNaN(Date.parse(slot))) {
        throw new ContentMixError("INVALID_PAYLOAD", "each slot must be an ISO date");
      }
    }
    const data = await this.#read();
    const known = data.platforms[platform] ?? [];
    if (!known.some((entry) => entry.categoryId === categoryId)) {
      throw new ContentMixError("UNKNOWN_CATEGORY", `unknown category: ${categoryId}`);
    }
    const eligible = await this.#eligible(data, platform, categoryId, input.draftIds);
    const pairs = Math.min(eligible.length, slots.length);
    const queued: ScheduleItem[] = [];
    for (let cursor = 0; cursor < pairs; cursor += 1) {
      queued.push(
        await this.#schedule.create({
          draftId: eligible[cursor]!,
          platform,
          plannedAt: slots[cursor]!,
        }),
      );
    }
    return { queued, state: this.#stateFrom(data, platform) };
  }

  async #report(data: StoredContentMix, platform: DraftTargetPlatform, windowDays?: number): Promise<ContentMixReport> {
    return computeContentMix({
      platform,
      targets: data.platforms[platform] ?? [],
      assignments: this.#stateFrom(data, platform).assignments,
      items: await this.#schedule.list(),
      now: this.#now(),
      windowDays,
    });
  }

  async #eligible(
    data: StoredContentMix,
    platform: DraftTargetPlatform,
    categoryId: string,
    draftIds: readonly string[],
  ): Promise<string[]> {
    const known = data.platforms[platform] ?? [];
    if (!known.some((entry) => entry.categoryId === categoryId)) {
      throw new ContentMixError("UNKNOWN_CATEGORY", `unknown category: ${categoryId}`);
    }
    const active = new Set(
      (await this.#schedule.list())
        .filter((entry) => entry.platform === platform && entry.status !== "completed")
        .map((entry) => entry.draftId),
    );
    const eligible: string[] = [];
    const seen = new Set<string>();
    for (const draftId of draftIds) {
      if (typeof draftId !== "string" || seen.has(draftId)) continue;
      seen.add(draftId);
      if (data.assignments[draftId]?.[platform] !== categoryId) continue;
      if (active.has(draftId)) continue;
      eligible.push(draftId);
    }
    eligible.sort();
    return eligible;
  }

  #stateFrom(data: StoredContentMix, platform: DraftTargetPlatform): ContentMixState {
    const assignments: Record<string, string> = {};
    for (const [draftId, byPlatform] of Object.entries(data.assignments)) {
      const categoryId = byPlatform[platform];
      if (typeof categoryId === "string") assignments[draftId] = categoryId;
    }
    return { platform, categories: data.platforms[platform] ?? [], assignments };
  }

  async #read(): Promise<StoredContentMix> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(CONTENT_MIX_STORAGE_KEY);
    } catch {
      throw new ContentMixError("INVALID_PAYLOAD", "content mix store is not valid JSON");
    }
    if (raw === null || raw === undefined) return { platforms: {}, assignments: {} };
    if (!isRecord(raw)) {
      throw new ContentMixError("INVALID_PAYLOAD", "content mix store must be an object");
    }
    const platforms: Record<string, MixTarget[]> = {};
    if (isRecord(raw.platforms)) {
      for (const [platform, value] of Object.entries(raw.platforms)) {
        if (Array.isArray(value)) platforms[platform] = value as MixTarget[];
      }
    }
    const assignments: Record<string, Record<string, string>> = {};
    if (isRecord(raw.assignments)) {
      for (const [draftId, value] of Object.entries(raw.assignments)) {
        if (!isRecord(value)) continue;
        const byPlatform: Record<string, string> = {};
        for (const [platform, categoryId] of Object.entries(value)) {
          if (typeof categoryId === "string") byPlatform[platform] = categoryId;
        }
        assignments[draftId] = byPlatform;
      }
    }
    return { platforms, assignments };
  }

  async #write(data: StoredContentMix): Promise<void> {
    await this.#storage.writeJson(CONTENT_MIX_STORAGE_KEY, data);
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
