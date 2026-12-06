import crypto from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemoteSubagent,
} from "../../core/src/contracts/remote-api.ts";

export const PAIR_TOKEN_HEADER = "X-MediaDesk-Pair-Token";

export interface PairingOptions {
  enabled?: boolean;
  token?: string;
  tokenSha256?: string;
}

export interface MediaDeskServerRuntime {
  listBriefings(): Promise<RemoteBriefing[]>;
  latestBriefing(): Promise<RemoteBriefing | null>;
  listDrafts(): Promise<RemoteDraft[]>;
  pushDraft(id: string): Promise<RemoteDraft>;
  listSubagents(): Promise<RemoteSubagent[]>;
  startSubagent(type: string, input: unknown): Promise<RemoteSubagent>;
  syncPlatforms(platforms?: string[]): Promise<Array<{ platform: string }>>;
}

export interface MediaDeskServerOptions {
  runtime: MediaDeskServerRuntime;
  host?: string;
  pairing?: PairingOptions;
}

export function hashPairToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function isLoopbackHost(host: string): boolean {
  return (
    host === "localhost" ||
    host === "::1" ||
    host === "[::1]" ||
    host === "127.0.0.1" ||
    host.startsWith("127.")
  );
}

function hasPairingSecret(pairing: PairingOptions): boolean {
  return (
    (typeof pairing.token === "string" && pairing.token.length > 0) ||
    (typeof pairing.tokenSha256 === "string" && pairing.tokenSha256.length > 0)
  );
}

export function assertSafeBinding(host: string, pairing: PairingOptions = {}): void {
  const enabled = pairing.enabled === true;
  if (enabled && !hasPairingSecret(pairing)) {
    throw new Error("pairing mode requires a token or token hash");
  }
  if (!isLoopbackHost(host) && !enabled) {
    throw new Error("binding a non-loopback host requires pairing mode");
  }
}

function expectedTokenHash(pairing: PairingOptions): string | null {
  if (pairing.enabled !== true) return null;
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

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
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

export function createMediaDeskServer(options: MediaDeskServerOptions): http.Server {
  const host = options.host ?? "127.0.0.1";
  const pairing = options.pairing ?? {};
  assertSafeBinding(host, pairing);
  const expectedHash = expectedTokenHash(pairing);
  const runtime = options.runtime;

  const authorized = (req: IncomingMessage): boolean => {
    if (expectedHash === null) return true;
    const provided = headerValue(req.headers[PAIR_TOKEN_HEADER.toLowerCase()]);
    return tokenMatches(provided, expectedHash);
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (path === "/health" && method === "GET") {
      sendJson(res, 200, { ok: true, mode: expectedHash === null ? "local" : "paired" });
      return;
    }

    if (!authorized(req)) {
      sendJson(res, 401, { error: "unauthorized" });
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
