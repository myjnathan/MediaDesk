import http, { type IncomingMessage, type ServerResponse } from "node:http";
import {
  PAIR_TOKEN_HEADER,
  assertSafeBinding,
  bearerToken,
  expectedTokenHash,
  handlePairingExchange,
  headerValue,
  isRecord,
  parsePlatforms,
  readJsonBody,
  sendJson,
  sendUnauthorized,
  tokenMatches,
} from "./http.ts";
import type { PairingOptions } from "./http.ts";
import {
  defaultPwaDir,
  resolveStaticFile,
  serveStaticFile,
} from "./static.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemoteSubagent,
} from "../../core/src/contracts/remote-api.ts";

export {
  COMPANION_MODES,
  CompanionBindError,
  assertCompanionHostAllowed,
  detectLanHost,
  detectTailscaleHost,
  isCompanionMode,
  isLoopbackHost,
  isPrivateLanHost,
  isTailscaleHost,
  resolveCompanionHost,
} from "./bind.ts";
export type { CompanionMode, NetworkAddressInfo, NetworkInterfaceMap } from "./bind.ts";
export {
  DEVICE_TOKEN_TTL_MS,
  PAIRING_CODE_LENGTH,
  PAIRING_TTL_MS,
  PairingServiceError,
  PairingService,
} from "./pairing.ts";
export type {
  CompanionDeviceView,
  PairingDeviceRecord,
  PairingExchangeInput,
  PairingExchangeResult,
  PairingOfferView,
  PairingServiceErrorCode,
  PairingServiceOptions,
} from "./pairing.ts";
export { QrCapacityError, encodeQr } from "./qr.ts";
export type { QrMatrix } from "./qr.ts";
export { PAIR_TOKEN_HEADER, assertSafeBinding, hashPairToken } from "./http.ts";
export type { PairingOptions } from "./http.ts";

export interface RemoteDraftRewrite {
  item: RemoteDraft;
  previousMarkdown: string;
}

export interface MediaDeskServerRuntime {
  listBriefings(): Promise<RemoteBriefing[]>;
  latestBriefing(): Promise<RemoteBriefing | null>;
  listDrafts(): Promise<RemoteDraft[]>;
  pushDraft(id: string, options?: { platform?: string }): Promise<RemoteDraft>;
  rewriteDraft(id: string, instruction: string): Promise<RemoteDraftRewrite>;
  listSubagents(): Promise<RemoteSubagent[]>;
  startSubagent(type: string, input: unknown): Promise<RemoteSubagent>;
  syncPlatforms(platforms?: string[]): Promise<Array<{ platform: string }>>;
  importMcpDraft?(input: { serverId: string; documentId: string }): Promise<RemoteDraft>;
  generateBriefing?(): Promise<RemoteBriefing>;
}

export interface MediaDeskServerOptions {
  runtime: MediaDeskServerRuntime;
  host?: string;
  pairing?: PairingOptions;
  pwaDir?: string | null;
}

export function createMediaDeskServer(options: MediaDeskServerOptions): http.Server {
  const host = options.host ?? "127.0.0.1";
  const pairing = options.pairing ?? {};
  assertSafeBinding(host, pairing);
  const expectedHash = expectedTokenHash(pairing);
  const service = pairing.service;
  const requireAuth = expectedHash !== null || service !== undefined;
  const runtime = options.runtime;
  const pwaDir = options.pwaDir === undefined ? defaultPwaDir() : options.pwaDir;

  const authorized = (req: IncomingMessage): boolean => {
    if (!requireAuth) return true;
    const bearer = bearerToken(req);
    if (service && service.authenticate(bearer)) return true;
    if (expectedHash !== null) {
      const provided =
        headerValue(req.headers[PAIR_TOKEN_HEADER.toLowerCase()]) ?? bearer;
      if (tokenMatches(provided, expectedHash)) return true;
    }
    return false;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (path === "/health" && method === "GET") {
      sendJson(res, 200, { ok: true, mode: requireAuth ? "paired" : "local" });
      return;
    }

    if (path === "/v1/pairing/exchange") {
      if (!service) {
        sendJson(res, 404, { error: "not_found" });
        return;
      }
      if (method !== "POST") {
        sendJson(res, 405, { error: "method_not_allowed" });
        return;
      }
      await handlePairingExchange(req, res, service);
      return;
    }

    if (pwaDir !== null && (method === "GET" || method === "HEAD")) {
      const file = resolveStaticFile(pwaDir, path);
      if (file !== null && serveStaticFile(req, res, file)) return;
      if (!path.startsWith("/v1/")) {
        sendJson(res, 404, { error: "not_found" });
        return;
      }
    }

    if (!authorized(req)) {
      sendUnauthorized(res);
      return;
    }

    const rewriteMatch = /^\/v1\/drafts\/([^/]+)\/rewrite$/.exec(path);
    if (rewriteMatch && method === "POST") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: "invalid_json" });
        return;
      }
      const instruction =
        isRecord(body) && typeof body.instruction === "string"
          ? body.instruction.trim()
          : "";
      if (instruction.length === 0 || instruction.length > 4000) {
        sendJson(res, 400, { error: "invalid_request" });
        return;
      }
      const draftId = decodeURIComponent(rewriteMatch[1]);
      try {
        const result = await runtime.rewriteDraft(draftId, instruction);
        sendJson(res, 200, result);
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code === "draft_not_found") {
          sendJson(res, 404, { error: code });
        } else if (code === "rewrite_not_configured") {
          sendJson(res, 501, { error: code });
        } else if (code === "rewrite_failed" || code === "invalid_instruction") {
          sendJson(res, 502, { error: code });
        } else {
          sendJson(res, 500, { error: "internal_error" });
        }
      }
      return;
    }

    const pushMatch = /^\/v1\/drafts\/([^/]+)\/push$/.exec(path);
    if (pushMatch && method === "POST") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: "invalid_json" });
        return;
      }
      const platform =
        isRecord(body) && typeof body.platform === "string" && body.platform.trim().length > 0
          ? body.platform.trim()
          : undefined;
      const draftId = decodeURIComponent(pushMatch[1]);
      try {
        const item = await runtime.pushDraft(draftId, platform ? { platform } : undefined);
        sendJson(res, 200, { item });
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        if (code === "draft_not_found") {
          sendJson(res, 404, { error: code });
        } else if (code === "push_not_configured") {
          sendJson(res, 501, { error: code });
        } else if (code === "unsupported_platform" || code === "copy_required") {
          sendJson(res, 400, { error: code });
        } else {
          sendJson(res, 500, { error: "internal_error" });
        }
      }
      return;
    }

    if (path === "/v1/briefings" && method === "GET") {
      sendJson(res, 200, { items: await runtime.listBriefings() });
      return;
    }
    if (path === "/v1/briefings/latest" && method === "GET") {
      sendJson(res, 200, { item: await runtime.latestBriefing() });
      return;
    }
    if (path === "/v1/briefings/generate" && method === "POST") {
      if (!runtime.generateBriefing) {
        sendJson(res, 501, { error: "briefing_not_configured" });
        return;
      }
      sendJson(res, 200, { item: await runtime.generateBriefing() });
      return;
    }
    if (path === "/v1/mcp/import" && method === "POST") {
      if (!runtime.importMcpDraft) {
        sendJson(res, 501, { error: "import_not_configured" });
        return;
      }
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: "invalid_json" });
        return;
      }
      if (
        !isRecord(body) ||
        typeof body.serverId !== "string" ||
        body.serverId.trim().length === 0 ||
        typeof body.documentId !== "string" ||
        body.documentId.trim().length === 0
      ) {
        sendJson(res, 400, { error: "invalid_request" });
        return;
      }
      sendJson(res, 200, {
        item: await runtime.importMcpDraft({
          serverId: body.serverId,
          documentId: body.documentId,
        }),
      });
      return;
    }
    if (path === "/v1/drafts" && method === "GET") {
      sendJson(res, 200, { items: await runtime.listDrafts() });
      return;
    }
    if (path === "/v1/subagents" && method === "GET") {
      sendJson(res, 200, { items: await runtime.listSubagents() });
      return;
    }
    if (path === "/v1/subagents" && method === "POST") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: "invalid_json" });
        return;
      }
      if (!isRecord(body) || typeof body.type !== "string" || body.type.trim().length === 0) {
        sendJson(res, 400, { error: "invalid_request" });
        return;
      }
      sendJson(res, 202, {
        item: await runtime.startSubagent(body.type, body.input),
      });
      return;
    }
    if (path === "/v1/sync" && method === "POST") {
      let body: unknown;
      try {
        body = await readJsonBody(req);
      } catch {
        sendJson(res, 400, { error: "invalid_json" });
        return;
      }
      let platforms: string[] | undefined;
      try {
        platforms = parsePlatforms(isRecord(body) ? body.platforms : undefined);
      } catch {
        sendJson(res, 400, { error: "invalid_request" });
        return;
      }
      sendJson(res, 200, { items: await runtime.syncPlatforms(platforms) });
      return;
    }

    sendJson(res, 404, { error: "not_found" });
  };

  return http.createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: "internal_error" });
      } else {
        res.end();
      }
    });
  });
}
