import { randomUUID } from "node:crypto";

/** Actions the trusted Electron main process may bind to one fresh raw user confirmation. */
const HOST_MUTATING_ACTIONS = [
  "story.generate",
  "delegate.create",
  "delegate.revoke",
  "delegate.pause",
  "delegate.resume",
  "task.cancel",
  "work.reorder",
  "work.approve",
  "work.edit",
  "work.adopt_candidate",
  "work.create_from_candidate",
] as const;

export type HostMutatingAction = (typeof HOST_MUTATING_ACTIONS)[number];

export interface HostGrantRequest {
  readonly accountId: string;
  readonly turnId: string;
  readonly action: HostMutatingAction;
  readonly targetId: string;
  readonly parameterDigest: string;
  readonly expiresAt: number;
}

export interface HostGrant {
  readonly grantId: string;
  readonly accountId: string;
  readonly turnId: string;
  readonly action: HostMutatingAction;
  readonly targetId: string;
  readonly parameterDigest: string;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly consumedAt: number | null;
}

export interface HostGrantUse {
  readonly accountId: string;
  readonly action: HostMutatingAction;
  readonly targetId: string;
  readonly parameterDigest: string;
}

export type HostGrantDecision =
  | { readonly authorized: true; readonly grantId: string }
  | { readonly authorized: false; readonly reason: "HOST_CONFIRMATION_REQUIRED" | "HOST_GRANT_ALREADY_CONSUMED" };

interface HostGrantLedgerOptions {
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly maxTtlMs?: number;
}

const DEFAULT_MAX_TTL_MS = 5 * 60 * 1000;
const SHA_256 = /^[a-f0-9]{64}$/;
const MAX_FIELD_CHARS = 512;

/**
 * Trusted-host-only authorization memory. Model output, renderer payloads and
 * bridge arguments must never be passed to issue(); only a fresh, authenticated
 * user action verified by the main process may create a grant.
 */
export class HostGrantLedger {
  readonly #now: () => number;
  readonly #idFactory: () => string;
  readonly #maxTtlMs: number;
  readonly #records = new Map<string, HostGrant>();

  constructor(options: HostGrantLedgerOptions = {}) {
    const maxTtlMs = options.maxTtlMs ?? DEFAULT_MAX_TTL_MS;
    if (!Number.isFinite(maxTtlMs) || maxTtlMs <= 0) throw new Error("maxTtlMs must be positive");
    this.#now = options.now ?? Date.now;
    this.#idFactory = options.idFactory ?? randomUUID;
    this.#maxTtlMs = maxTtlMs;
  }

  issue(request: HostGrantRequest): HostGrant {
    const issuedAt = this.#now();
    this.#pruneExpired(issuedAt);
    if (!Number.isFinite(issuedAt)) throw new Error("host clock is invalid");
    this.#assertRequest(request);
    if (!Number.isFinite(request.expiresAt) || request.expiresAt <= issuedAt || request.expiresAt > issuedAt + this.#maxTtlMs) {
      throw new Error("host grant expiry is outside the allowed window");
    }
    const grantId = this.#idFactory();
    if (typeof grantId !== "string" || !grantId || grantId.length > 128 || this.#records.has(grantId)) {
      throw new Error("host grant identity is invalid or already exists");
    }
    const grant: HostGrant = Object.freeze({
      grantId,
      accountId: request.accountId,
      turnId: request.turnId,
      action: request.action,
      targetId: request.targetId,
      parameterDigest: request.parameterDigest,
      issuedAt,
      expiresAt: request.expiresAt,
      consumedAt: null,
    });
    this.#records.set(grantId, grant);
    return grant;
  }

  /**
   * Synchronously check and consume in one turn of the JavaScript event loop.
   * Once consumed the grant cannot be used again, even if the side effect later
   * fails or its result is unknown; paid operations need host checkpoints.
   */
  consume(request: HostGrantUse, now = this.#now()): HostGrantDecision {
    this.#pruneExpired(now);
    if (!Number.isFinite(now) || !this.#validUse(request)) {
      return { authorized: false, reason: "HOST_CONFIRMATION_REQUIRED" };
    }
    let alreadyConsumed = false;
    for (const grant of this.#records.values()) {
      if (
        grant.accountId !== request.accountId ||
        grant.action !== request.action ||
        grant.targetId !== request.targetId ||
        grant.parameterDigest !== request.parameterDigest
      ) continue;
      if (grant.consumedAt !== null) {
        alreadyConsumed = true;
        continue;
      }
      this.#records.set(grant.grantId, Object.freeze({ ...grant, consumedAt: now }));
      return { authorized: true, grantId: grant.grantId };
    }
    return {
      authorized: false,
      reason: alreadyConsumed ? "HOST_GRANT_ALREADY_CONSUMED" : "HOST_CONFIRMATION_REQUIRED",
    };
  }

  /** Revoke grants for one account; returns how many still-unused grants were invalidated. */
  revokeAccount(accountId: string): number {
    let removed = 0;
    for (const [grantId, grant] of this.#records) {
      if (grant.accountId !== accountId) continue;
      if (grant.consumedAt === null) removed += 1;
      this.#records.delete(grantId);
    }
    return removed;
  }

  /** Clear every record; returns how many still-unused grants lost authority. */
  revokeAll(): number {
    let removed = 0;
    for (const grant of this.#records.values()) if (grant.consumedAt === null) removed += 1;
    this.#records.clear();
    return removed;
  }

  pendingCount(accountId?: string): number {
    this.#pruneExpired();
    let count = 0;
    for (const grant of this.#records.values()) {
      if (grant.consumedAt === null && (accountId === undefined || grant.accountId === accountId)) count += 1;
    }
    return count;
  }

  #pruneExpired(now = this.#now()): void {
    if (!Number.isFinite(now)) return;
    for (const [grantId, grant] of this.#records) {
      if (grant.expiresAt <= now) this.#records.delete(grantId);
    }
  }

  #assertRequest(request: HostGrantRequest): void {
    if (
      typeof request !== "object" ||
      request === null ||
      !this.#text(request.accountId) ||
      !this.#text(request.turnId) ||
      !this.#text(request.targetId) ||
      !SHA_256.test(request.parameterDigest) ||
      !HOST_MUTATING_ACTIONS.includes(request.action)
    ) throw new Error("host grant request is invalid");
  }

  #validUse(request: HostGrantUse): boolean {
    return this.#text(request.accountId) &&
      this.#text(request.targetId) &&
      SHA_256.test(request.parameterDigest) &&
      HOST_MUTATING_ACTIONS.includes(request.action);
  }

  #text(value: unknown): value is string {
    return typeof value === "string" && value.length > 0 && value.length <= MAX_FIELD_CHARS && value.trim().length > 0;
  }
}
