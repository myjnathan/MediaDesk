export type PlanTier = "free" | "pro";
export type ReservationState = "reserved" | "committed" | "rolled_back";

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
  state: "reserved" | "committed" | "rolled_back";
}

export class QuotaLedger {
  #tier: PlanTier;
  #remaining: number;
  readonly #records = new Map<string, ReservationRecord>();

  constructor(tier: PlanTier, initialRemaining: number) {
    this.#tier = tier;
    this.#remaining = initialRemaining;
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
  }

  commit(requestId: string): void {
    const record = this.#records.get(requestId);
    if (!record || record.state !== "reserved") return;
    record.state = "committed";
  }

  rollback(requestId: string): void {
    const record = this.#records.get(requestId);
    if (!record || record.state !== "reserved") return;
    record.state = "rolled_back";
    this.#remaining += record.units;
  }

  getReservationState(requestId: string): ReservationState | undefined {
    return this.#records.get(requestId)?.state;
  }
}
