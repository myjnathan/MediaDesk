import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { assertCompanionHostAllowed, isLoopbackHost } from "./bind.ts";
import type { PairingService } from "./pairing.ts";

export const PAIR_TOKEN_HEADER = "X-MediaDesk-Pair-Token";

export interface PairingOptions {
  enabled?: boolean;
  token?: string;
  tokenSha256?: string;
  service?: PairingService;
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

export function expectedTokenHash(pairing: PairingOptions): string | null {
  if (!pairingEnabled(pairing)) return null;
  if (typeof pairing.tokenSha256 === "string" && pairing.tokenSha256.length > 0) {
    return pairing.tokenSha256.toLowerCase();
  }
  if (typeof pairing.token === "string" && pairing.token.length > 0) {
    return hashPairToken(pairing.token);
  }
  return null;
}

export function tokenMatches(provided: string | undefined, expectedHex: string): boolean {
  if (typeof provided !== "string" || provided.length === 0) return false;
  const digest = crypto.createHash("sha256").update(provided).digest();
  const expected = Buffer.from(expectedHex, "hex");
  if (expected.length !== digest.length) return false;
  return crypto.timingSafeEqual(digest, expected);
}

export function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function bearerToken(req: IncomingMessage): string | undefined {
  const header = headerValue(req.headers.authorization);
  if (typeof header !== "string") return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1];
}

export function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

export function sendUnauthorized(res: ServerResponse): void {
  sendJson(res, 401, { error: "unauthorized" }, { "WWW-Authenticate": "Bearer" });
}

export async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim().length === 0) return {};
  return JSON.parse(text);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parsePlatforms(value: unknown): string[] | undefined {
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

export function handlePairingExchange(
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
