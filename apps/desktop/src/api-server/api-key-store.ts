import crypto from "node:crypto";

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

export class ApiKeyStore {
  readonly #keys = new Map<string, ApiKeyRecord>();

  issue(rawKey?: string): { plainKey: string; record: ApiKeyRecord } {
    const plainKey = rawKey ?? `ch_test_${crypto.randomBytes(16).toString("hex")}`;
    const sha256 = crypto.createHash("sha256").update(plainKey).digest("hex");
    const record: ApiKeyRecord = {
      id: crypto.randomUUID(),
      prefix: plainKey.slice(0, 12),
      sha256,
      revoked: false,
      createdAt: new Date().toISOString(),
    };
    this.#keys.set(sha256, record);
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
}
