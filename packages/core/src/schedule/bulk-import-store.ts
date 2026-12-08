import type { StorageDriver } from "../storage/storage-driver.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import type { BulkImportMapping } from "./bulk-import.ts";

export const BULK_IMPORT_STORAGE_KEY = "schedule/bulk-import-map.json";
const MAX_ID = 256;

export interface BulkImportMappingRecord extends BulkImportMapping {
  updatedAt: string;
}

export type BulkImportStoreErrorCode = "INVALID_PAYLOAD" | "CORRUPT_STORE";

export class BulkImportStoreError extends Error {
  readonly code: BulkImportStoreErrorCode;
  readonly detail: string;

  constructor(code: BulkImportStoreErrorCode, message: string) {
    super(`BulkImportStoreError: ${code}: ${message}`);
    this.name = "BulkImportStoreError";
    this.code = code;
    this.detail = message;
  }
}

type BulkImportStorage = Pick<StorageDriver, "readJson" | "writeJson">;

function requireId(value: unknown, field: string): string {
  const id = typeof value === "string" ? value.trim() : "";
  if (id.length === 0 || id.length > MAX_ID) {
    throw new BulkImportStoreError("INVALID_PAYLOAD", `${field} must be 1-${MAX_ID} characters`);
  }
  return id;
}

function normalize(entry: BulkImportMapping): BulkImportMapping {
  if (!isDraftTarget(entry.platform)) {
    throw new BulkImportStoreError("INVALID_PAYLOAD", "unknown draft platform");
  }
  return {
    externalId: requireId(entry.externalId, "externalId"),
    draftId: requireId(entry.draftId, "draftId"),
    scheduleItemId: requireId(entry.scheduleItemId, "scheduleItemId"),
    platform: entry.platform,
  };
}

/** Idempotent 外部ID → draft/schedule mapping so re-imports update instead of duplicating. */
export class BulkImportStore {
  readonly #storage: BulkImportStorage;
  readonly #now: () => Date;
  #chain: Promise<void> = Promise.resolve();

  constructor(options: { storage: BulkImportStorage; now?: () => Date }) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
  }

  async list(): Promise<BulkImportMappingRecord[]> {
    const all = await this.#readAll();
    return all.slice().sort((a, b) => (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0));
  }

  /** Upsert mappings by externalId; returns the full sorted collection. */
  async saveMany(entries: readonly BulkImportMapping[]): Promise<BulkImportMappingRecord[]> {
    const normalized = entries.map((entry) => normalize(entry));
    return this.#exclusive(async () => {
      const byExternal = new Map<string, BulkImportMappingRecord>();
      for (const record of await this.#readAll()) byExternal.set(record.externalId, record);
      const stamp = this.#now().toISOString();
      for (const entry of normalized) byExternal.set(entry.externalId, { ...entry, updatedAt: stamp });
      const next = [...byExternal.values()].sort((a, b) =>
        a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0,
      );
      await this.#writeAll(next);
      return next;
    });
  }

  async #readAll(): Promise<BulkImportMappingRecord[]> {
    let raw: unknown;
    try {
      raw = await this.#storage.readJson(BULK_IMPORT_STORAGE_KEY);
    } catch {
      throw new BulkImportStoreError("CORRUPT_STORE", "bulk import store is not valid JSON");
    }
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      throw new BulkImportStoreError("CORRUPT_STORE", "bulk import store must be an array");
    }
    return raw as BulkImportMappingRecord[];
  }

  async #writeAll(records: BulkImportMappingRecord[]): Promise<void> {
    await this.#storage.writeJson(BULK_IMPORT_STORAGE_KEY, records);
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
