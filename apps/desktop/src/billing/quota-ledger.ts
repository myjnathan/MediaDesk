import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";

export type PlanTier = "free" | "pro";
export type ReservationState = "reserved" | "committed" | "rolled_back";

export const QUOTA_LEDGER_STORAGE_KEY = "billing/quota-ledger.json";

export class QuotaExceededError extends Error {
  readonly code = "QUOTA_EXCEEDED";

  constructor(message = "Daily sync or briefing quota exceeded") {
    super(message);
    this.name = "QuotaExceededError";
  }
}

interface ReservationRecord {
  requestId: string;
  units: number;
  state: ReservationState;
}

export interface QuotaLedgerSnapshot {
  version: 1;
  tier: PlanTier;
  remaining: number;
  records: ReservationRecord[];
}

export interface QuotaLedgerOptions {
  storage?: Pick<StorageDriver, "writeJson" | "readJson">;
  storageKey?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isState(value: unknown): value is ReservationState {
  return value === "reserved" || value === "committed" || value === "rolled_back";
}

export class QuotaLedger {
  #tier: PlanTier;
  #remaining: number;
  readonly #records = new Map<string, ReservationRecord>();
  readonly #storage: Pick<StorageDriver, "writeJson" | "readJson"> | undefined;
  readonly #storageKey: string;

  constructor(tier: PlanTier, initialRemaining: number, options: QuotaLedgerOptions = {}) {
    this.#tier = tier;
    this.#remaining = initialRemaining;
    this.#storage = options.storage;
    this.#storageKey = options.storageKey ?? QUOTA_LEDGER_STORAGE_KEY;
  }

  get tier(): PlanTier {
    return this.#tier;
  }

  get remaining(): number {
    return this.#remaining;
  }

  setPlan(tier: PlanTier, remaining: number): void {
    this.#tier = tier;
    this.#remaining = remaining;
    this.#schedulePersist();
  }

  reserve(requestId: string, units = 1): void {
    const existing = this.#records.get(requestId);
    if (existing) {
      if (existing.state === "rolled_back") {
        throw new Error(`Request ${requestId} was already rolled back`);
      }
      return;
    }
    if (this.#remaining < units) {
      throw new QuotaExceededError();
    }
    this.#remaining -= units;
    this.#records.set(requestId, { requestId, units, state: "reserved" });
    this.#schedulePersist();
  }

  commit(requestId: string): void {
    const record = this.#records.get(requestId);
    if (!record || record.state !== "reserved") return;
    record.state = "committed";
    this.#schedulePersist();
  }

  rollback(requestId: string): void {
    const record = this.#records.get(requestId);
    if (!record || record.state !== "reserved") return;
    record.state = "rolled_back";
    this.#remaining += record.units;
    this.#schedulePersist();
  }

  getReservationState(requestId: string): ReservationState | undefined {
    return this.#records.get(requestId)?.state;
  }

  snapshot(): QuotaLedgerSnapshot {
    return {
      version: 1,
      tier: this.#tier,
      remaining: this.#remaining,
      records: [...this.#records.values()].map((record) => ({ ...record })),
    };
  }

  loadSnapshot(raw: unknown): boolean {
    if (!isRecord(raw) || raw.version !== 1) return false;
    if (raw.tier !== "free" && raw.tier !== "pro") return false;
    if (typeof raw.remaining !== "number" || !Number.isFinite(raw.remaining) || raw.remaining < 0) {
      return false;
    }
    if (!Array.isArray(raw.records)) return false;
    const next = new Map<string, ReservationRecord>();
    for (const entry of raw.records) {
      if (!isRecord(entry)) return false;
      if (typeof entry.requestId !== "string" || entry.requestId.length === 0) return false;
      if (typeof entry.units !== "number" || !Number.isFinite(entry.units) || entry.units <= 0) {
        return false;
      }
      if (!isState(entry.state)) return false;
      next.set(entry.requestId, {
        requestId: entry.requestId,
        units: entry.units,
        state: entry.state,
      });
    }
    this.#tier = raw.tier;
    this.#remaining = raw.remaining;
    this.#records.clear();
    for (const [requestId, record] of next) {
      this.#records.set(requestId, record);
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
      console.warn("Quota ledger persistence failed.", error);
    });
  }
}
