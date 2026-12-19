import type { PlatformId } from "./platforms.ts";
import type { SessionContext } from "./session-protocol.ts";

export const DEFAULT_SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export type SessionPreflightStatus =
  | "ready"
  | "missing"
  | "stale"
  | "empty_cookie"
  | "copy_only";

export interface SessionPreflightReport {
  platform: PlatformId;
  ok: boolean;
  status: SessionPreflightStatus;
  ageMs: number | null;
  cookieCount: number;
  message: string;
}

export interface SessionPreflightOptions {
  now?: () => Date;
  maxAgeMs?: number; // default DEFAULT_SESSION_MAX_AGE_MS
}

function countCookies(cookieHeader: string): number {
  let count = 0;
  for (const segment of cookieHeader.split(";")) {
    const eq = segment.indexOf("=");
    if (eq <= 0) continue;
    const name = segment.slice(0, eq).trim();
    const value = segment.slice(eq + 1).trim();
    if (name.length > 0 && value.length > 0) count += 1;
  }
  return count;
}

export function runSessionPreflight(
  platform: PlatformId,
  context: SessionContext | null | undefined,
  options?: SessionPreflightOptions,
): SessionPreflightReport {
  if (platform === "x") {
    return {
      platform,
      ok: true,
      status: "copy_only",
      ageMs: null,
      cookieCount: 0,
      message: "X 平台仅需本地复制发文，无需草稿箱登录态。",
    };
  }
  if (!context) {
    return {
      platform,
      ok: false,
      status: "missing",
      ageMs: null,
      cookieCount: 0,
      message: "未检测到已保存的平台登录会话。",
    };
  }
  const cookieCount = countCookies(context.cookieHeader ?? "");
  if (cookieCount === 0) {
    return {
      platform,
      ok: false,
      status: "empty_cookie",
      ageMs: null,
      cookieCount,
      message: "登录 Cookie 已失效或为空，请重新登录。",
    };
  }
  const maxAgeMs = options?.maxAgeMs ?? DEFAULT_SESSION_MAX_AGE_MS;
  const captured = Date.parse(context.capturedAt);
  const ageMs = Number.isFinite(captured)
    ? (options?.now?.() ?? new Date()).getTime() - captured
    : null;
  if (ageMs !== null && ageMs > maxAgeMs) {
    return {
      platform,
      ok: false,
      status: "stale",
      ageMs,
      cookieCount,
      message: "登录会话已超过有效期，建议重新扫码登录。",
    };
  }
  return {
    platform,
    ok: true,
    status: "ready",
    ageMs,
    cookieCount,
    message: "会话状态正常。",
  };
}

export function runBatchSessionPreflight(
  platforms: readonly PlatformId[],
  resolveContext: (platform: PlatformId) => SessionContext | null | undefined,
  options?: SessionPreflightOptions,
): SessionPreflightReport[] {
  return platforms.map((platform) => runSessionPreflight(platform, resolveContext(platform), options));
}
