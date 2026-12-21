import crypto from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget, type DraftTargetPlatform } from "../studio/draft-first.ts";
import type {
  ScheduleCreateInput,
  ScheduleItem,
  ScheduleScanItem,
  ScheduleScanResult,
} from "./types.ts";
import { scheduleItemDigest } from "./types.ts";

export const SCHEDULE_STORAGE_KEY = "schedule/items.json";
const MAX_DRAFT_ID = 256;
const CATCH_UP_LIMIT_MS = 24 * 60 * 60 * 1000;

export class ScheduleError extends Error {
  readonly code: string;
  readonly detail: string;

  constructor(code: string, message: string) {
    super(`ScheduleError: ${code}: ${message}`);
    this.name = "ScheduleError";
    this.code = code;
    this.detail = message;
  }
}

type ScheduleStorage = Pick<StorageDriver, "readJson" | "writeJson">;

function isValidDate(value: string): boolean {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function compareItems(a: ScheduleItem, b: ScheduleItem): number {
  if (a.plannedAt === null && b.plannedAt !== null) return 1;
  if (a.plannedAt !== null && b.plannedAt === null) return -1;
  if (a.plannedAt !== null && b.plannedAt !== null && a.plannedAt !== b.plannedAt) {
    return a.plannedAt < b.plannedAt ? -1 : 1;
  }
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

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

  async list(): Promise<ScheduleItem[]> {
    return (await this.#readAll()).sort(compareItems);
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
      if (!isValidDate(input.plannedAt)) {
        throw new ScheduleError("invalid_input", "plannedAt must be a valid ISO date");
      }
      plannedAt = input.plannedAt;
    }
    if (input.guardrailPassed !== undefined && typeof input.guardrailPassed !== "boolean") {
      throw new ScheduleError("invalid_input", "guardrailPassed must be a boolean");
    }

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
        createdAt: now,
        updatedAt: now,
      };
      items.push(item);
      await this.#writeAll(items);
      return item;
    });
  }

  async reschedule(id: string, plannedAt: string): Promise<ScheduleItem> {
    if (!isValidDate(plannedAt)) {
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
    });
  }

  async complete(id: string): Promise<ScheduleItem> {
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
    });
  }

  async markReady(id: string, remoteDraftId?: string): Promise<ScheduleItem> {
    return this.#transition(id, (item) => {
      const next: ScheduleItem = { ...item, status: "ready_in_draftbox" };
      if (remoteDraftId !== undefined) next.remoteDraftId = remoteDraftId;
      return next;
    });
  }

  async markAttention(id: string, reason: string): Promise<ScheduleItem> {
    if (typeof reason !== "string" || reason.trim().length === 0) {
      throw new ScheduleError("invalid_input", "reason must not be empty");
    }
    return this.#transition(id, (item) => ({
      ...item,
      status: "attention_needed",
      lastError: reason,
    }));
  }

  async markReminded(ids: readonly string[], remindedAt?: string): Promise<ScheduleItem[]> {
    if (remindedAt !== undefined && !isValidDate(remindedAt)) {
      throw new ScheduleError("invalid_input", "remindedAt must be a valid ISO date");
    }
    const target = new Set(ids);
    if (target.size === 0) return [];
    return this.#writeNotified((item) => target.has(item.id), undefined, remindedAt);
  }

  async markNotified(
    entries: ReadonlyArray<{ id: string; digest: string }>,
    remindedAt?: string,
  ): Promise<ScheduleItem[]> {
    if (remindedAt !== undefined && !isValidDate(remindedAt)) {
      throw new ScheduleError("invalid_input", "remindedAt must be a valid ISO date");
    }
    const digests = new Map<string, string>();
    for (const entry of entries) {
      if (!entry || typeof entry.id !== "string" || !entry.id) {
        throw new ScheduleError("invalid_input", "notified items need ids");
      }
      if (typeof entry.digest !== "string" || !entry.digest || entry.digest.length > 128) {
        throw new ScheduleError("invalid_input", "notified items need digests");
      }
      digests.set(entry.id, entry.digest);
    }
    if (digests.size === 0) return [];
    return this.#writeNotified((item) => digests.has(item.id), digests, remindedAt);
  }

  async markReadyForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    remoteDraftId?: string,
  ): Promise<ScheduleItem[]> {
    return this.#updateMatching(draftId, platform, (item) => {
      const next: ScheduleItem = { ...item, status: "ready_in_draftbox" };
      if (remoteDraftId !== undefined) next.remoteDraftId = remoteDraftId;
      return next;
    });
  }

  async markAttentionForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    reason: string,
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
    );
  }

  async remove(id: string): Promise<boolean> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const next = items.filter((item) => item.id !== id);
      if (next.length === items.length) return false;
      await this.#writeAll(next);
      return true;
    });
  }

  /** Swaps plannedAt instants across scheduled items without touching content or status. */
  async applyPlannedAt(
    updates: ReadonlyArray<{ id: string; plannedAt: string }>,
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
      if (!isValidDate(update.plannedAt)) {
        throw new ScheduleError("invalid_input", "plannedAt must be a valid ISO date");
      }
    }
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const index = new Map(items.map((item, position) => [item.id, position]));
      for (const update of updates) {
        const item = items[index.get(update.id) ?? -1];
        if (!item) throw new ScheduleError("not_found", `unknown schedule item: ${update.id}`);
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

  async scan(now: Date = this.#now()): Promise<ScheduleScanResult> {
    const items = await this.list();
    const due: ScheduleScanItem[] = [];
    for (const item of items) {
      if (item.status !== "scheduled" || item.plannedAt === null) continue;
      const planned = Date.parse(item.plannedAt);
      if (Number.isNaN(planned) || planned > now.getTime()) continue;
      if (item.remindedAt && (item.lastNotifiedDigest === undefined ||
        item.lastNotifiedDigest === scheduleItemDigest(item))) continue;
      due.push({ ...item, overdueMs: now.getTime() - planned });
    }
    const catchUp = due.filter((item) => item.overdueMs <= CATCH_UP_LIMIT_MS);
    const stale = due.filter((item) => item.overdueMs > CATCH_UP_LIMIT_MS);
    return {
      now: now.toISOString(),
      due,
      catchUp,
      stale,
      summary: {
        dueCount: due.length,
        catchUpCount: catchUp.length,
        staleCount: stale.length,
        message:
          catchUp.length > 0
            ? `您有 ${catchUp.length} 条定时创作计划已到时间`
            : null,
      },
    };
  }

  async #writeNotified(
    matches: (item: ScheduleItem) => boolean,
    digests: Map<string, string> | undefined,
    remindedAt?: string,
  ): Promise<ScheduleItem[]> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const stamp = remindedAt ?? this.#now().toISOString();
      const updated: ScheduleItem[] = [];
      const next = items.map((item) => {
        if (!matches(item)) return item;
        const digest = digests?.get(item.id);
        const changed: ScheduleItem = {
          ...item,
          remindedAt: stamp,
          ...(digest !== undefined ? { lastNotifiedDigest: digest } : {}),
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
  ): Promise<ScheduleItem[]> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const updated: ScheduleItem[] = [];
      const next = items.map((item) => {
        if (item.draftId !== draftId || item.platform !== platform || !matches(item)) {
          return item;
        }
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
  ): Promise<ScheduleItem> {
    return this.#exclusive(async () => {
      const items = await this.#readAll();
      const index = items.findIndex((item) => item.id === id);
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
