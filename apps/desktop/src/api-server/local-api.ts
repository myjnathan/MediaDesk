import crypto from "node:crypto";
import http from "node:http";
import type { AccountMetricSnapshot } from "../adapters/platforms.ts";
import { QuotaExceededError, QuotaLedger } from "../billing/quota-ledger.ts";

export interface ApiKeyRecord {
  id: string;
  prefix: string;
  sha256: string;
  revoked: boolean;
}

export interface LocalApiDependencies {
  ledger: QuotaLedger;
  getSnapshots: () => Promise<AccountMetricSnapshot[]>;
  generateBriefing: () => Promise<string>;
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

  revokeById(id: string): boolean {
    for (const record of this.#keys.values()) {
      if (record.id === id) {
        record.revoked = true;
        return true;
      }
    }
    return false;
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function createLocalApiServer(deps: LocalApiDependencies, keyStore: ApiKeyStore): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const authHeader = req.headers.authorization ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const keyRecord = token ? keyStore.verify(token) : null;

    if (!keyRecord) {
      sendJson(res, 401, { error: "UNAUTHORIZED" });
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/accounts/metrics") {
      const platformsParam = url.searchParams.get("platforms");
      const filter = platformsParam ? new Set(platformsParam.split(",").map((s) => s.trim())) : null;
      const snapshots = await deps.getSnapshots();
      const filtered = filter ? snapshots.filter((item) => filter.has(item.platform)) : snapshots;
      sendJson(res, 200, { items: filtered, keyPrefix: keyRecord.prefix });
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/briefings/daily") {
      if (deps.ledger.tier === "free") {
        sendJson(res, 403, { error: "PRO_PLAN_REQUIRED" });
        return;
      }
      const requestId = (req.headers["x-request-id"] as string | undefined) || crypto.randomUUID();
      try {
        deps.ledger.reserve(requestId, 1);
      } catch (error) {
        if (error instanceof QuotaExceededError) {
          sendJson(res, 402, { error: error.code });
          return;
        }
        throw error;
      }

      try {
        const summary = await deps.generateBriefing();
        deps.ledger.commit(requestId);
        sendJson(res, 200, { summary, remainingQuota: deps.ledger.remaining });
      } catch {
        deps.ledger.rollback(requestId);
        sendJson(res, 502, { error: "BRIEFING_UPSTREAM_FAILED", remainingQuota: deps.ledger.remaining });
      }
      return;
    }

    sendJson(res, 404, { error: "NOT_FOUND" });
  });
}
