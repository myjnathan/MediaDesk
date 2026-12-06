import type { PlatformId } from "../adapters/platforms.ts";
import { ScheduleError } from "../../../../packages/core/src/schedule/schedule-store.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
  type SessionContext,
} from "../adapters/session-protocol.ts";
import type { IpcErrorCode, SyncBatchStatus } from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { PLATFORM_IDS, readOptionalRecord } from "./ipc-result.ts";

export function readSessionPlatform(payload: unknown): PlatformId | null {
  const record = readOptionalRecord(payload);
  if (!record) return null;
  const platform = record.platform;
  if (typeof platform !== "string" || !PLATFORM_IDS.has(platform)) return null;
  return platform as PlatformId;
}

export function mapSessionError(error: unknown): IpcErrorCode | null {
  if (error instanceof HumanActionRequiredError) return "HUMAN_ACTION_REQUIRED";
  if (error instanceof SessionExpiredError) return "SESSION_EXPIRED";
  if (error instanceof SessionNotReadyError) return "SESSION_NOT_READY";
  return null;
}

export function batchSyncStatus(code: IpcErrorCode): SyncBatchStatus {
  switch (code) {
    case "SESSION_EXPIRED":
      return "session_expired";
    case "HUMAN_ACTION_REQUIRED":
      return "human_action_required";
    case "SESSION_NOT_READY":
      return "session_not_ready";
    case "VAULT_MISSING_COOKIE":
      return "missing_cookie";
    default:
      return "failed";
  }
}

export function mapScheduleError(error: unknown): IpcErrorCode {
  return error instanceof ScheduleError && error.code === "not_found"
    ? "SCHEDULE_NOT_FOUND"
    : "SCHEDULE_INVALID";
}

export function sessionHeaders(
  platform: PlatformId,
  context: SessionContext,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (platform === "x") {
    if (context.csrfToken) headers["X-CSRF-Token"] = context.csrfToken;
    if (context.bearerToken) headers.Authorization = `Bearer ${context.bearerToken}`;
  }
  return headers;
}

export async function sessionContextOrNull(
  deps: DesktopIpcDependencies,
  platform: PlatformId,
): Promise<SessionContext | null> {
  if (!deps.sessions) return null;
  if (deps.sessions.status(platform).state !== "authenticated") return null;
  return deps.sessions.getContext(platform);
}

// A session that exists but is not authenticated blocks sync without reserving quota;
// an idle/closed/absent session falls back to the vault path.
export function precheckSessions(
  deps: DesktopIpcDependencies,
  platforms: PlatformId[],
): IpcErrorCode | null {
  if (!deps.sessions) return null;
  for (const platform of platforms) {
    const view = deps.sessions.status(platform);
    if (view.state === "human_action_required") return "HUMAN_ACTION_REQUIRED";
    if (view.state === "expired") return "SESSION_EXPIRED";
    if (view.state === "opening" || view.state === "awaiting_user" || view.state === "error") {
      return "SESSION_NOT_READY";
    }
  }
  return null;
}
