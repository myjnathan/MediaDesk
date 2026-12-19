import crypto from "node:crypto";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";

export const API_KEYS_STORAGE_KEY = "billing/api-keys.json";
export const LIVE_API_KEY_PREFIX = "md_live_";

export interface ApiKeyRecord {
  id: string;
  prefix: string;
  sha256: string;
  revoked: boolean;
  createdAt: string;
}

export interface MaskedApiKey {
  id: string;
  prefix: string;
  masked: string;
  revoked: boolean;
  createdAt: string;
}

export interface ApiKeyStoreSnapshot {
  version: 1;
  records: ApiKeyRecord[];
}

export interface ApiKeyStoreOptions {
  storage?: Pick<StorageDriver, "writeJson" | "readJson">;
  storageKey?: string;
  keyPrefix?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRecord(value: unknown): ApiKeyRecord | null {
  if (!isRecord(value)) return null;
  const { id, prefix, sha256, revoked, createdAt } = value;
  if (typeof id !== "string" || typeof prefix !== "string" || typeof sha256 !== "string") return null;
  if (typeof revoked !== "boolean" || typeof createdAt !== "string") return null;
  return { id, prefix, sha256, revoked, createdAt };
}

export class ApiKeyStore {
  readonly #keys = new Map<string, ApiKeyRecord>();
  readonly #storage: Pick<StorageDriver, "writeJson" | "readJson"> | undefined;
  readonly #storageKey: string;
  readonly #keyPrefix: string;

  constructor(options: ApiKeyStoreOptions = {}) {
    this.#storage = options.storage;
    this.#storageKey = options.storageKey ?? API_KEYS_STORAGE_KEY;
    this.#keyPrefix = options.keyPrefix ?? "ch_test_";
  }

  issue(rawKey?: string): { plainKey: string; record: ApiKeyRecord } {
    const plainKey = rawKey ?? `${this.#keyPrefix}${crypto.randomBytes(16).toString("hex")}`;
    const sha256 = crypto.createHash("sha256").update(plainKey).digest("hex");
    const record: ApiKeyRecord = {
      id: crypto.randomUUID(),
      prefix: plainKey.slice(0, 12),
      sha256,
      revoked: false,
      createdAt: new Date().toISOString(),
    };
    this.#keys.set(sha256, record);
    this.#schedulePersist();
    return { plainKey, record };
  }

  verify(plainKey: string): ApiKeyRecord | null {
    const sha256 = crypto.createHash("sha256").update(plainKey).digest("hex");
    const found = this.#keys.get(sha256);
    if (!found || found.revoked) return null;
    return found;
  }

  listMasked(): MaskedApiKey[] {
    return [...this.#keys.values()].map((record) => ({
      id: record.id,
      prefix: record.prefix,
      masked: `${record.prefix}****`,
      revoked: record.revoked,
      createdAt: record.createdAt,
    }));
  }

  revokeById(id: string): boolean {
    for (const record of this.#keys.values()) {
      if (record.id === id) {
        record.revoked = true;
        this.#schedulePersist();
        return true;
      }
    }
    return false;
  }

  hasActiveKeys(): boolean {
    for (const record of this.#keys.values()) {
      if (!record.revoked) return true;
    }
    return false;
  }

  snapshot(): ApiKeyStoreSnapshot {
    return { version: 1, records: [...this.#keys.values()].map((record) => ({ ...record })) };
  }

  loadSnapshot(raw: unknown): boolean {
    if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.records)) return false;
    const next = new Map<string, ApiKeyRecord>();
    for (const entry of raw.records) {
      const record = parseRecord(entry);
      if (!record) return false;
      next.set(record.sha256, record);
    }
    this.#keys.clear();
    for (const [sha256, record] of next) {
      this.#keys.set(sha256, record);
    }
    return true;
  }

  async flush(): Promise<void> {
    if (!this.#storage) return;
    await this.#storage.writeJson(this.#storageKey, this.snapshot());
  }

  #schedulePersist(): void {
    if (!this.#storage) return;
    void this.flush().catch((error: unknown) => {
      console.warn("API key store persistence failed.", error);
    });
  }
}
