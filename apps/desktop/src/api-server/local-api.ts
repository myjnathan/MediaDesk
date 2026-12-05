import crypto from "node:crypto";
import http from "node:http";
import type {
  AccountMetricSnapshot,
  PlatformDescriptor,
  PlatformId,
} from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import { QuotaExceededError, QuotaLedger } from "../billing/quota-ledger.ts";

const MAX_BODY_BYTES = 64 * 1024;
const PLATFORM_IDS: ReadonlySet<string> = new Set(SUPPORTED_PLATFORMS.map((p) => p.id));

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

export interface LocalApiDependencies {
  ledger: QuotaLedger;
  getSnapshots: () => Promise<AccountMetricSnapshot[]>;
  generateBriefing: () => Promise<string>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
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

class BodyError extends Error {
  readonly code: "INVALID_BODY" | "BODY_TOO_LARGE";

  constructor(code: "INVALID_BODY" | "BODY_TOO_LARGE") {
    super(code);
    this.name = "BodyError";
    this.code = code;
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readRawBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new BodyError("BODY_TOO_LARGE");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJsonObject(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BodyError("INVALID_BODY");
  }
  if (!isRecord(parsed)) throw new BodyError("INVALID_BODY");
  return parsed;
}

function bearerToken(req: http.IncomingMessage): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

type ParsedPlatforms =
  | { ok: true; platforms: PlatformId[] }
  | { ok: false; error: "INVALID_BODY" | "INVALID_PLATFORM" };

function parsePlatforms(value: unknown): ParsedPlatforms {
  const all = SUPPORTED_PLATFORMS.map((p) => p.id);
  if (value === undefined || (Array.isArray(value) && value.length === 0)) {
    return { ok: true, platforms: all };
  }
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    return { ok: false, error: "INVALID_BODY" };
  }
  const seen = new Set<PlatformId>();
  const platforms: PlatformId[] = [];
  for (const id of value as string[]) {
    if (!PLATFORM_IDS.has(id)) return { ok: false, error: "INVALID_PLATFORM" };
    const platform = id as PlatformId;
    if (seen.has(platform)) continue;
    seen.add(platform);
    platforms.push(platform);
  }
  if (platforms.length === 0) return { ok: true, platforms: all };
  return { ok: true, platforms };
}

type RequestIdResult = { ok: true; value: string } | { ok: false };

function resolveRequestId(header: string | string[] | undefined, bodyValue: unknown): RequestIdResult {
  let candidate: unknown = Array.isArray(header) ? header[0] : header;
  if (candidate === undefined || candidate === "") candidate = bodyValue;
  if (candidate === undefined) return { ok: true, value: crypto.randomUUID() };
  if (typeof candidate !== "string" || candidate.length < 1 || candidate.length > 128) {
    return { ok: false };
  }
  return { ok: true, value: candidate };
}

function rpcResult(res: http.ServerResponse, id: unknown, result: unknown): void {
  sendJson(res, 200, { jsonrpc: "2.0", id, result });
}

function rpcError(
  res: http.ServerResponse,
  id: unknown,
  code: number,
  message: string,
  dataCode: string,
): void {
  sendJson(res, 200, {
    jsonrpc: "2.0",
    id,
    error: { code, message, data: { code: dataCode } },
  });
}

interface RpcRequest {
  id: string | number | null;
  method: string;
  params: Record<string, unknown>;
}

function parseRpcRequest(parsed: unknown): RpcRequest | null {
  if (!isRecord(parsed)) return null;
  if (parsed.jsonrpc !== "2.0" || typeof parsed.method !== "string") return null;
  const rawId = parsed.id ?? null;
  if (rawId !== null && typeof rawId !== "string" && typeof rawId !== "number") return null;
  if (parsed.params !== undefined && !isRecord(parsed.params)) return null;
  return {
    id: rawId,
    method: parsed.method,
    params: (parsed.params as Record<string, unknown> | undefined) ?? {},
  };
}

async function handleRpc(
  parsed: unknown,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  deps: LocalApiDependencies,
): Promise<void> {
  if (Array.isArray(parsed)) {
    rpcError(res, null, -32600, "Invalid Request", "INVALID_REQUEST");
    return;
  }
  const request = parseRpcRequest(parsed);
  if (!request) {
    rpcError(res, isRecord(parsed) ? (parsed.id ?? null) : null, -32600, "Invalid Request", "INVALID_REQUEST");
    return;
  }
  const { id, method, params } = request;

  switch (method) {
    case "list_platforms": {
      const result: { platforms: readonly PlatformDescriptor[] } = { platforms: SUPPORTED_PLATFORMS };
      rpcResult(res, id, result);
      return;
    }
    case "get_account_metrics": {
      const requested = params.platforms;
      let filter: Set<string> | null = null;
      if (requested !== undefined) {
        if (!Array.isArray(requested) || requested.some((p) => typeof p !== "string" || !PLATFORM_IDS.has(p))) {
          rpcError(res, id, -32602, "Invalid params", "INVALID_PARAMS");
          return;
        }
        filter = new Set(requested as string[]);
      }
      const snapshots = await deps.getSnapshots();
      const items = filter ? snapshots.filter((item) => filter!.has(item.platform)) : snapshots;
      rpcResult(res, id, { items });
      return;
    }
    case "generate_daily_briefing": {
      if (deps.ledger.tier === "free") {
        rpcError(res, id, -32001, "Pro plan required", "PRO_PLAN_REQUIRED");
        return;
      }
      const requestId = resolveRequestId(req.headers["x-request-id"], params.requestId);
      if (!requestId.ok) {
        rpcError(res, id, -32602, "Invalid params", "INVALID_PARAMS");
        return;
      }
      if (deps.ledger.getReservationState(requestId.value) === "rolled_back") {
        rpcError(res, id, -32002, "Quota exceeded", "QUOTA_EXCEEDED");
        return;
      }
      try {
        deps.ledger.reserve(requestId.value, 1);
      } catch (error) {
        if (error instanceof QuotaExceededError) {
          rpcError(res, id, -32002, "Quota exceeded", "QUOTA_EXCEEDED");
          return;
        }
        rpcError(res, id, -32002, "Quota exceeded", "QUOTA_EXCEEDED");
        return;
      }
      try {
        const summary = await deps.generateBriefing();
        deps.ledger.commit(requestId.value);
        rpcResult(res, id, { summary, remainingQuota: deps.ledger.remaining });
      } catch {
        deps.ledger.rollback(requestId.value);
        rpcError(res, id, -32003, "Briefing upstream failed", "BRIEFING_UPSTREAM_FAILED");
      }
      return;
    }
    default:
      rpcError(res, id, -32601, "Method not found", "METHOD_NOT_FOUND");
  }
}

function handleBodyError(res: http.ServerResponse, error: unknown): boolean {
  if (!(error instanceof BodyError)) return false;
  sendJson(res, error.code === "BODY_TOO_LARGE" ? 413 : 400, { error: error.code });
  return true;
}

export function createLocalApiServer(deps: LocalApiDependencies, keyStore: ApiKeyStore): http.Server {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;
      const method = req.method ?? "GET";
      const token = bearerToken(req);
      const keyRecord = token ? keyStore.verify(token) : null;

      // Bootstrap exception: the very first key may be created without auth
      // while no active key exists. Every other endpoint requires a Bearer key.
      const bootstrap =
        method === "POST" && pathname === "/v1/api-keys" && !keyStore.hasActiveKeys();
      if (!bootstrap && !keyRecord) {
        sendJson(res, 401, { error: "UNAUTHORIZED" });
        return;
      }

      if (pathname === "/v1/api-keys") {
        if (method === "POST") {
          try {
            await readJsonObject(req);
          } catch (error) {
            if (handleBodyError(res, error)) return;
            throw error;
          }
          const issued = keyStore.issue();
          sendJson(res, 201, {
            id: issued.record.id,
            prefix: issued.record.prefix,
            masked: `${issued.record.prefix}****`,
            plainKey: issued.plainKey,
          });
          return;
        }
        if (method === "GET") {
          sendJson(res, 200, { items: keyStore.listMasked() });
          return;
        }
      }

      if (method === "DELETE" && pathname.startsWith("/v1/api-keys/")) {
        const id = decodeURIComponent(pathname.slice("/v1/api-keys/".length));
        if (!id || !keyStore.revokeById(id)) {
          sendJson(res, 404, { error: "NOT_FOUND" });
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === "GET" && pathname === "/v1/accounts/metrics") {
        const platformsParam = url.searchParams.get("platforms");
        const filter = platformsParam ? new Set(platformsParam.split(",").map((s) => s.trim())) : null;
        const snapshots = await deps.getSnapshots();
        const filtered = filter ? snapshots.filter((item) => filter.has(item.platform)) : snapshots;
        sendJson(res, 200, { items: filtered, keyPrefix: keyRecord?.prefix ?? "" });
        return;
      }

      if (method === "POST" && pathname === "/v1/briefings/daily") {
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

      if (method === "POST" && pathname === "/v1/sync") {
        const syncPlatforms = deps.syncPlatforms;
        if (!syncPlatforms) {
          sendJson(res, 503, { error: "SYNC_NOT_CONFIGURED" });
          return;
        }

        let body: Record<string, unknown>;
        try {
          body = await readJsonObject(req);
        } catch (error) {
          if (handleBodyError(res, error)) return;
          throw error;
        }

        const parsedPlatforms = parsePlatforms(body.platforms);
        if (!parsedPlatforms.ok) {
          sendJson(res, 400, { error: parsedPlatforms.error });
          return;
        }

        const requestId = resolveRequestId(req.headers["x-request-id"], body.requestId);
        if (!requestId.ok) {
          sendJson(res, 400, { error: "INVALID_REQUEST_ID" });
          return;
        }

        if (deps.ledger.getReservationState(requestId.value) === "rolled_back") {
          sendJson(res, 409, { error: "REQUEST_CONFLICT" });
          return;
        }

        try {
          deps.ledger.reserve(requestId.value, parsedPlatforms.platforms.length);
        } catch (error) {
          if (error instanceof QuotaExceededError) {
            sendJson(res, 402, { error: error.code });
            return;
          }
          sendJson(res, 409, { error: "REQUEST_CONFLICT" });
          return;
        }

        try {
          await syncPlatforms(parsedPlatforms.platforms);
          deps.ledger.commit(requestId.value);
          sendJson(res, 200, {
            synced: parsedPlatforms.platforms.length,
            remainingQuota: deps.ledger.remaining,
          });
        } catch {
          deps.ledger.rollback(requestId.value);
          sendJson(res, 502, {
            error: "SYNC_UPSTREAM_FAILED",
            remainingQuota: deps.ledger.remaining,
          });
        }
        return;
      }

      if (pathname === "/mcp") {
        if (method !== "POST") {
          sendJson(res, 405, { error: "METHOD_NOT_ALLOWED" });
          return;
        }
        let raw: string;
        try {
          raw = await readRawBody(req);
        } catch (error) {
          if (handleBodyError(res, error)) return;
          throw error;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(raw);
        } catch {
          rpcError(res, null, -32700, "Parse error", "PARSE_ERROR");
          return;
        }
        await handleRpc(parsed, req, res, deps);
        return;
      }

      sendJson(res, 404, { error: "NOT_FOUND" });
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: "INTERNAL_ERROR" });
    }
  });
}
