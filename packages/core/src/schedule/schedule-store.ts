import crypto from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import { scheduleItemDigest, type ScheduleCreateInput, type ScheduleItem, type ScheduleScanResult } from "./types.ts";
import {
  ScheduleError,
  filterScheduleItems,
  isValidScheduleDate,
  matchesScheduleAccount,
  scanScheduleItems,
} from "./schedule-partition.ts";

export { ScheduleError } from "./schedule-partition.ts";

export const SCHEDULE_STORAGE_KEY = "schedule/items.json";
const MAX_DRAFT_ID = 256;
const CATCH_UP_LIMIT_MS = 24 * 60 * 60 * 1000;

export interface ScheduleNotifiedEntry {
  id: string;
  digest: string;
  plannedAt?: string | null;
  updatedAt?: string;
  remindedAt?: string | null;
}

type ScheduleStorage = Pick<StorageDriver, "readJson" | "writeJson">;

export class ScheduleStore {
  readonly #storage: ScheduleStorage;
  readonly #now: () => Date;
  readonly #idFactory: () => string;
  #chain: Promise<void> = Promise.resolve();

  constructor(
    storage: ScheduleStorage,
    options: { now?: () => Date; idFactory?: () => string } = {},
  ) {
    this.#storage = storage;
    this.#now = options.now ?? (() => new Date());
    this.#idFactory = options.idFactory ?? (() => crypto.randomUUID());
  }

  async list(accountId?: string | null): Promise<ScheduleItem[]> {
    return filterScheduleItems(await this.#readAll(), accountId);
  }

  async create(input: ScheduleCreateInput): Promise<ScheduleItem> {
    const draftId = typeof input.draftId === "string" ? input.draftId.trim() : "";
    if (draftId.length === 0 || draftId.length > MAX_DRAFT_ID) {
      throw new ScheduleError("invalid_input", "draftId must be 1-256 characters");
    }
    if (!isDraftTarget(input.platform)) {
      throw new ScheduleError("invalid_input", "unknown draft platform");
    }
    let plannedAt: string | null = null;
    if (input.plannedAt !== undefined && input.plannedAt !== null) {
      if (!isValidScheduleDate(input.plannedAt)) {
        throw new ScheduleError("invalid_input", "plannedAt must be a valid ISO date");
      }
      plannedAt = input.plannedAt;
    }
    if (input.guardrailPassed !== undefined && typeof input.guardrailPassed !== "boolean") {
      throw new ScheduleError("invalid_input", "guardrailPassed must be a boolean");
    }
    if (input.accountId !== undefined && input.accountId !== null && typeof input.accountId !== "string") {
      throw new ScheduleError("invalid_input", "accountId must be a string or null");
    }
    const accountId = input.accountId ?? null;

    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const id = this.#nextId(items);
      const now = this.#now().toISOString();
      const item: ScheduleItem = {
        id,
        draftId,
        platform: input.platform,
        plannedAt,
        status: plannedAt === null ? "draft" : "scheduled",
        guardrailPassed: input.guardrailPassed ?? false,
        accountId,
        createdAt: now,
        updatedAt: now,
      };
      items.push(item);
      await this.#writeAll(items);
      return item;
    });
  }

  async reschedule(id: string, plannedAt: string, accountId?: string | null): Promise<ScheduleItem> {
    if (!isValidScheduleDate(plannedAt)) {
      throw new ScheduleError("invalid_input", "plannedAt must be a valid ISO date");
    }
    return this.#transition(id, (item) => {
      if (item.status !== "draft" && item.status !== "scheduled" && item.status !== "attention_needed") {
        throw new ScheduleError("invalid_transition", "item cannot be rescheduled");
      }
      return {
        ...item,
        status: "scheduled",
        plannedAt,
        remindedAt: undefined,
        lastNotifiedDigest: undefined,
        lastError: undefined,
      };
    }, accountId);
  }

  async complete(id: string, accountId?: string | null): Promise<ScheduleItem> {
    return this.#transition(id, (item) => {
      if (item.status === "completed") return item;
      if (
        item.status !== "scheduled" &&
        item.status !== "ready_in_draftbox" &&
        item.status !== "attention_needed"
      ) {
        throw new ScheduleError("invalid_transition", "item cannot be completed");
      }
      return { ...item, status: "completed" };
    }, accountId);
  }

  async markReady(id: string, remoteDraftId?: string, accountId?: string | null): Promise<ScheduleItem> {
    return this.#transition(id, (item) => {
      const next: ScheduleItem = { ...item, status: "ready_in_draftbox" };
      if (remoteDraftId !== undefined) next.remoteDraftId = remoteDraftId;
      return next;
    }, accountId);
  }

  async markAttention(id: string, reason: string, accountId?: string | null): Promise<ScheduleItem> {
    if (typeof reason !== "string" || reason.trim().length === 0) {
      throw new ScheduleError("invalid_input", "reason must not be empty");
    }
    return this.#transition(id, (item) => ({
      ...item,
      status: "attention_needed",
      lastError: reason,
    }), accountId);
  }

  async markReminded(ids: readonly string[], remindedAt?: string, accountId?: string | null): Promise<ScheduleItem[]> {
    if (remindedAt !== undefined && !isValidScheduleDate(remindedAt)) {
      throw new ScheduleError("invalid_input", "remindedAt must be a valid ISO date");
    }
    const target = new Set(ids);
    if (target.size === 0) return [];
    return this.#writeNotified((item) => target.has(item.id), undefined, remindedAt, accountId);
  }

  async markNotified(
    entries: ReadonlyArray<ScheduleNotifiedEntry>,
    remindedAt?: string,
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    if (remindedAt !== undefined && !isValidScheduleDate(remindedAt)) {
      throw new ScheduleError("invalid_input", "remindedAt must be a valid ISO date");
    }
    const digests = new Map<string, ScheduleNotifiedEntry>();
    for (const entry of entries) {
      if (!entry || typeof entry.id !== "string" || !entry.id) {
        throw new ScheduleError("invalid_input", "notified items need ids");
      }
      if (typeof entry.digest !== "string" || !entry.digest || entry.digest.length > 128) {
        throw new ScheduleError("invalid_input", "notified items need digests");
      }
      if (entry.plannedAt !== undefined && entry.plannedAt !== null && typeof entry.plannedAt !== "string") {
        throw new ScheduleError("invalid_input", "notified plannedAt must be a string or null");
      }
      if (entry.updatedAt !== undefined && typeof entry.updatedAt !== "string") {
        throw new ScheduleError("invalid_input", "notified updatedAt must be a string");
      }
      if (entry.remindedAt !== undefined && entry.remindedAt !== null && typeof entry.remindedAt !== "string") {
        throw new ScheduleError("invalid_input", "notified remindedAt must be a string or null");
      }
      digests.set(entry.id, entry);
    }
    if (digests.size === 0) return [];
    return this.#writeNotified((item) => digests.has(item.id), digests, remindedAt, accountId);
  }

  async markReadyForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    remoteDraftId?: string,
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    return this.#updateMatching(draftId, platform, (item) => {
      const next: ScheduleItem = { ...item, status: "ready_in_draftbox" };
      if (remoteDraftId !== undefined) next.remoteDraftId = remoteDraftId;
      return next;
    }, (item) => item.status === "scheduled", accountId);
  }

  async markAttentionForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    reason: string,
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    return this.#updateMatching(
      draftId,
      platform,
      (item) => ({
        ...item,
        status: "attention_needed",
        lastError: reason,
      }),
      (item) => item.status !== "completed",
      accountId,
    );
  }

  async remove(id: string, accountId?: string | null): Promise<boolean> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const index = items.findIndex((item) => item.id === id && matchesScheduleAccount(item, accountId));
      if (index < 0) return false;
      items.splice(index, 1);
      await this.#writeAll(items);
      return true;
    });
  }

  /** Swaps plannedAt instants across scheduled items without touching content or status. */
  async applyPlannedAt(
    updates: ReadonlyArray<{ id: string; plannedAt: string }>,
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    if (!Array.isArray(updates) || updates.length === 0) {
      throw new ScheduleError("invalid_input", "updates must not be empty");
    }
    const seen = new Set<string>();
    for (const update of updates) {
      if (typeof update.id !== "string" || update.id.length === 0 || seen.has(update.id)) {
        throw new ScheduleError("invalid_input", "update ids must be unique and non-empty");
      }
      seen.add(update.id);
      if (!isValidScheduleDate(update.plannedAt)) {
        throw new ScheduleError("invalid_input", "plannedAt must be a valid ISO date");
      }
    }
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const index = new Map(items.map((item, position) => [item.id, position]));
      for (const update of updates) {
        const item = items[index.get(update.id) ?? -1];
        if (!item || !matchesScheduleAccount(item, accountId)) {
          throw new ScheduleError("not_found", `unknown schedule item: ${update.id}`);
        }
        if (item.status !== "scheduled") {
          throw new ScheduleError("invalid_transition", "item cannot be reordered");
        }
      }
      const stamp = this.#now().toISOString();
      const updated: ScheduleItem[] = [];
      for (const update of updates) {
        const position = index.get(update.id)!;
        const changed: ScheduleItem = { ...items[position]!, plannedAt: update.plannedAt, updatedAt: stamp };
        items[position] = changed;
        updated.push(changed);
      }
      await this.#writeAll(items);
      return updated;
    });
  }

  async scan(now: Date = this.#now(), accountId?: string | null): Promise<ScheduleScanResult> {
    return scanScheduleItems(await this.list(accountId), now, CATCH_UP_LIMIT_MS);
  }

  async #writeNotified(
    matches: (item: ScheduleItem) => boolean,
    digests: ReadonlyMap<string, ScheduleNotifiedEntry> | undefined,
    remindedAt?: string,
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const stamp = remindedAt ?? this.#now().toISOString();
      const updated: ScheduleItem[] = [];
      const next = items.map((item) => {
        if (!matches(item) || !matchesScheduleAccount(item, accountId)) return item;
        if (item.status !== "scheduled") return item;
        const entry = digests?.get(item.id);
        if (entry) {
          if (scheduleItemDigest(item) !== entry.digest) return item;
          if (Object.prototype.hasOwnProperty.call(entry, "plannedAt") && item.plannedAt !== entry.plannedAt) return item;
          if (Object.prototype.hasOwnProperty.call(entry, "updatedAt") && item.updatedAt !== entry.updatedAt) return item;
          if (Object.prototype.hasOwnProperty.call(entry, "remindedAt") &&
            (item.remindedAt ?? null) !== (entry.remindedAt ?? null)) return item;
        }
        const changed: ScheduleItem = {
          ...item,
          remindedAt: stamp,
          ...(entry ? { lastNotifiedDigest: entry.digest } : {}),
          updatedAt: stamp,
        };
        updated.push(changed);
        return changed;
      });
      if (updated.length > 0) await this.#writeAll(next);
      return updated;
    });
  }

  async #updateMatching(
    draftId: string,
    platform: DraftTargetPlatform,
    mutator: (item: ScheduleItem) => ScheduleItem,
    matches: (item: ScheduleItem) => boolean = (item) => item.status === "scheduled",
    accountId?: string | null,
  ): Promise<ScheduleItem[]> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const updated: ScheduleItem[] = [];
      const next = items.map((item) => {
        if (item.draftId !== draftId || item.platform !== platform || !matches(item)) {
          return item;
        }
        if (!matchesScheduleAccount(item, accountId)) return item;
        const changed = { ...mutator(item), updatedAt: this.#now().toISOString() };
        updated.push(changed);
        return changed;
      });
      if (updated.length > 0) await this.#writeAll(next);
      return updated;
    });
  }

  async #transition(
    id: string,
    mutator: (item: ScheduleItem) => ScheduleItem,
    accountId?: string | null,
  ): Promise<ScheduleItem> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const index = items.findIndex((item) => item.id === id && matchesScheduleAccount(item, accountId));
      if (index < 0) throw new ScheduleError("not_found", `unknown schedule item: ${id}`);
      const current = items[index]!;
      const changed = mutator(current);
      if (changed === current) return current;
      const updated: ScheduleItem = { ...changed, updatedAt: this.#now().toISOString() };
      items[index] = updated;
      await this.#writeAll(items);
      return updated;
    });
  }

  #nextId(items: readonly ScheduleItem[]): string {
    const used = new Set(items.map((item) => item.id));
    for (let attempt = 0; attempt < 16; attempt += 1) {
      const id = this.#idFactory();
      if (typeof id === "string" && id.length > 0 && !used.has(id)) return id;
    }
    throw new ScheduleError("invalid_input", "idFactory did not produce a unique id");
  }

  async #readAll(): Promise<ScheduleItem[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(SCHEDULE_STORAGE_KEY);
    } catch {
      throw new ScheduleError("corrupt_store", "schedule store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new ScheduleError("corrupt_store", "schedule store must be an array");
    }
    return raw as ScheduleItem[];
  }

  async #writeAll(items: ScheduleItem[]): Promise<void> {
    await this.#storage.writeJson(SCHEDULE_STORAGE_KEY, items);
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
