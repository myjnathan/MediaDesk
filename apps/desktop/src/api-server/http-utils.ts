import crypto from "node:crypto";
import type http from "node:http";
import type { PlatformId } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";

export const MAX_BODY_BYTES = 64 * 1024;
export const PLATFORM_IDS: ReadonlySet<string> = new Set(SUPPORTED_PLATFORMS.map((p) => p.id));

class BodyError extends Error {
  readonly code: "INVALID_BODY" | "BODY_TOO_LARGE";

  constructor(code: "INVALID_BODY" | "BODY_TOO_LARGE") {
    super(code);
    this.name = "BodyError";
    this.code = code;
  }
}

export function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function readRawBody(req: http.IncomingMessage): Promise<string> {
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

export async function readJsonObject(req: http.IncomingMessage): Promise<Record<string, unknown>> {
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

export function bearerToken(req: http.IncomingMessage): string {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export type ParsedPlatforms =
  | { ok: true; platforms: PlatformId[] }
  | { ok: false; error: "INVALID_BODY" | "INVALID_PLATFORM" };

export function parsePlatforms(value: unknown): ParsedPlatforms {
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

export type RequestIdResult = { ok: true; value: string } | { ok: false };

export function resolveRequestId(
  header: string | string[] | undefined,
  bodyValue: unknown,
): RequestIdResult {
  let candidate: unknown = Array.isArray(header) ? header[0] : header;
  if (candidate === undefined || candidate === "") candidate = bodyValue;
  if (candidate === undefined) return { ok: true, value: crypto.randomUUID() };
  if (typeof candidate !== "string" || candidate.length < 1 || candidate.length > 128) {
    return { ok: false };
  }
  return { ok: true, value: candidate };
}

export function rpcResult(res: http.ServerResponse, id: unknown, result: unknown): void {
  sendJson(res, 200, { jsonrpc: "2.0", id, result });
}

export function rpcError(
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

export interface RpcRequest {
  id: string | number | null;
  method: string;
  params: Record<string, unknown>;
}

export function parseRpcRequest(parsed: unknown): RpcRequest | null {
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

export function handleBodyError(res: http.ServerResponse, error: unknown): boolean {
  if (!(error instanceof BodyError)) return false;
  sendJson(res, error.code === "BODY_TOO_LARGE" ? 413 : 400, { error: error.code });
  return true;
}
