import crypto from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { assertCompanionHostAllowed, isLoopbackHost } from "./bind.ts";
import type { PairingService } from "./pairing.ts";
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

export const PAIR_TOKEN_HEADER = "X-MediaDesk-Pair-Token";

export interface PairingOptions {
  enabled?: boolean;
  token?: string;
  tokenSha256?: string;
  service?: PairingService;
}

export interface RemoteDraftRewrite {
  item: RemoteDraft;
  previousMarkdown: string;
}

export interface MediaDeskServerRuntime {
  listBriefings(): Promise<RemoteBriefing[]>;
  latestBriefing(): Promise<RemoteBriefing | null>;
  listDrafts(): Promise<RemoteDraft[]>;
  pushDraft(id: string): Promise<RemoteDraft>;
  rewriteDraft(id: string, instruction: string): Promise<RemoteDraftRewrite>;
  listSubagents(): Promise<RemoteSubagent[]>;
  startSubagent(type: string, input: unknown): Promise<RemoteSubagent>;
  syncPlatforms(platforms?: string[]): Promise<Array<{ platform: string }>>;
}

export interface MediaDeskServerOptions {
  runtime: MediaDeskServerRuntime;
  host?: string;
  pairing?: PairingOptions;
  pwaDir?: string | null;
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = (error as { code: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export function hashPairToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function pairingEnabled(pairing: PairingOptions): boolean {
  return pairing.enabled === true || pairing.service !== undefined;
}

function hasPairingSecret(pairing: PairingOptions): boolean {
  return (
    (typeof pairing.token === "string" && pairing.token.length > 0) ||
    (typeof pairing.tokenSha256 === "string" && pairing.tokenSha256.length > 0)
  );
}

export function assertSafeBinding(host: string, pairing: PairingOptions = {}): void {
  assertCompanionHostAllowed(host);
  const enabled = pairingEnabled(pairing);
  if (enabled && !hasPairingSecret(pairing) && pairing.service === undefined) {
    throw new Error("pairing mode requires a token, token hash, or pairing service");
  }
  if (!isLoopbackHost(host) && !enabled) {
    throw new Error("binding a non-loopback host requires pairing mode");
  }
}

function expectedTokenHash(pairing: PairingOptions): string | null {
  if (!pairingEnabled(pairing)) return null;
  if (typeof pairing.tokenSha256 === "string" && pairing.tokenSha256.length > 0) {
    return pairing.tokenSha256.toLowerCase();
  }
  if (typeof pairing.token === "string" && pairing.token.length > 0) {
    return hashPairToken(pairing.token);
  }
  return null;
}

function tokenMatches(provided: string | undefined, expectedHex: string): boolean {
  if (typeof provided !== "string" || provided.length === 0) return false;
  const digest = crypto.createHash("sha256").update(provided).digest();
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== digest.length) return false;
  return crypto.timingSafeEqual(digest, expected);
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function bearerToken(req: IncomingMessage): string | undefined {
  const header = headerValue(req.headers.authorization);
  if (typeof header !== "string") return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1];
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

function sendUnauthorized(res: ServerResponse): void {
  sendJson(res, 401, { error: "unauthorized" }, { "WWW-Authenticate": "Bearer" });
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim().length === 0) return {};
  return JSON.parse(text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePlatforms(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw new Error("platforms must be an array of strings");
  }
  const platforms: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || item.trim().length === 0) {
      throw new Error("platforms must be an array of strings");
    }
    platforms.push(item);
  }
  return platforms;
}

function handlePairingExchange(
  req: IncomingMessage,
  res: ServerResponse,
  service: PairingService,
): Promise<void> {
  return (async () => {
    let body: unknown;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { error: "invalid_json" });
      return;
    }
    if (
      !isRecord(body) ||
      typeof body.token !== "string" ||
      body.token.length === 0 ||
      typeof body.code !== "string" ||
      body.code.length === 0 ||
      (body.deviceName !== undefined && typeof body.deviceName !== "string")
    ) {
      sendJson(res, 400, { error: "invalid_request" });
      return;
    }
    try {
      const issued = service.exchange({
        token: body.token,
        code: body.code,
        deviceName: typeof body.deviceName === "string" ? body.deviceName : undefined,
      });
      sendJson(res, 201, {
        device: issued.device,
        token: issued.token,
        expiresAt: issued.expiresAt,
      });
    } catch {
      sendUnauthorized(res);
    }
  })();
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
        const code = errorCode(error);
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
      const draftId = decodeURIComponent(pushMatch[1]);
      sendJson(res, 200, { item: await runtime.pushDraft(draftId) });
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
