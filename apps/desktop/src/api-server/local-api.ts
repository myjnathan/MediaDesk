import crypto from "node:crypto";
import http from "node:http";
import { QuotaExceededError } from "../billing/quota-ledger.ts";
import { ApiKeyStore } from "./api-key-store.ts";
import type { LocalApiDependencies } from "./api-types.ts";
import {
  bearerToken,
  handleBodyError,
  parsePlatforms,
  readJsonObject,
  readRawBody,
  resolveRequestId,
  rpcError,
  sendJson,
} from "./http-utils.ts";
import { handleRpc } from "./rpc-handler.ts";

export { ApiKeyStore } from "./api-key-store.ts";
export type { ApiKeyRecord, MaskedApiKey } from "./api-key-store.ts";
export type { LocalApiDependencies } from "./api-types.ts";

export function createLocalApiServer(
  deps: LocalApiDependencies,
  keyStore: ApiKeyStore,
): http.Server {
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
