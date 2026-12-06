import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import type { PlatformId } from "../adapters/platforms.ts";
import { getPlatformAdapter } from "../adapters/index.ts";
import { QuotaExceededError } from "../billing/quota-ledger.ts";
import { runSerial } from "../../../../packages/core/src/sync/serial-queue.ts";
import type {
  IpcErrorCode,
  PlatformsSyncBatchResponse,
  PlatformsSyncBatchResult,
  PlatformsSyncResponse,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import {
  PLATFORM_IDS,
  MissingCookieError,
  fail,
  ok,
  parsePlatforms,
  readOptionalRecord,
  resolveRequestId,
} from "./ipc-result.ts";
import {
  batchSyncStatus,
  mapSessionError,
  precheckSessions,
  readSessionPlatform,
} from "./ipc-session-helpers.ts";
import { runDefaultSync } from "./sync-service.ts";

export function createPlatformHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "platforms:list": async () => ok([...SUPPORTED_PLATFORMS]),

    "platforms:qr-login": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platform = record.platform;
      if (typeof platform !== "string" || !PLATFORM_IDS.has(platform)) {
        return fail("INVALID_PAYLOAD");
      }
      try {
        return ok(getPlatformAdapter(platform as PlatformId).getLoginWindowMetadata());
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "platforms:session-start": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      try {
        return ok(await deps.sessions.start(platform, { force: true }));
      } catch (error) {
        return fail(mapSessionError(error) ?? "SESSION_NOT_READY");
      }
    },

    "platforms:session-status": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      return ok(deps.sessions.status(platform));
    },

    "platforms:session-close": async (payload) => {
      const platform = readSessionPlatform(payload);
      if (!platform) return fail("INVALID_PAYLOAD");
      if (!deps.sessions) return fail("SESSION_NOT_READY");
      await deps.sessions.close(platform);
      return ok({ platform, state: "closed" as const });
    },

    "platforms:sync": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platforms = parsePlatforms(record.platforms);
      if (!platforms) return fail("INVALID_PAYLOAD");
      const requestId = resolveRequestId(record.requestId);
      if (!requestId) return fail("INVALID_PAYLOAD");

      if (deps.ledger.getReservationState(requestId) === "rolled_back") {
        return fail("REQUEST_CONFLICT");
      }
      const sessionCode = precheckSessions(deps, platforms);
      if (sessionCode) return fail(sessionCode);
      try {
        deps.ledger.reserve(requestId, platforms.length);
      } catch (error) {
        return fail(error instanceof QuotaExceededError ? "QUOTA_EXCEEDED" : "REQUEST_CONFLICT");
      }

      try {
        const snapshots = deps.syncPlatforms
          ? await deps.syncPlatforms(platforms)
          : await runDefaultSync(deps, platforms);
        deps.ledger.commit(requestId);
        return ok<PlatformsSyncResponse>({ snapshots, remainingQuota: deps.ledger.remaining });
      } catch (error) {
        deps.ledger.rollback(requestId);
        const mapped = mapSessionError(error);
        if (mapped) return fail(mapped);
        if (error instanceof MissingCookieError) return fail("VAULT_MISSING_COOKIE");
        return fail("SYNC_FAILED");
      }
    },

    "platforms:sync-batch": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const platforms = parsePlatforms(record.platforms);
      if (!platforms) return fail("INVALID_PAYLOAD");
      const requestId = resolveRequestId(record.requestId);
      if (!requestId) return fail("INVALID_PAYLOAD");

      const run = await runSerial(
        platforms,
        async (platform): Promise<PlatformsSyncBatchResult> => {
          const platformRequestId = `${requestId}:${platform}`;
          const sessionCode = precheckSessions(deps, [platform]);
          if (sessionCode) {
            return { platform, status: batchSyncStatus(sessionCode), errorCode: sessionCode };
          }
          try {
            deps.ledger.reserve(platformRequestId, 1);
          } catch (error) {
            const code: IpcErrorCode =
              error instanceof QuotaExceededError ? "QUOTA_EXCEEDED" : "REQUEST_CONFLICT";
            return { platform, status: "failed", errorCode: code };
          }
          try {
            const snapshots = deps.syncPlatforms
              ? await deps.syncPlatforms([platform])
              : await runDefaultSync(deps, [platform]);
            const snapshot = snapshots[0];
            if (!snapshot) throw new Error("sync returned no snapshot");
            if (deps.syncPlatforms) await deps.snapshotStore.save(snapshot);
            deps.ledger.commit(platformRequestId);
            return { platform, status: "succeeded", snapshot };
          } catch (error) {
            deps.ledger.rollback(platformRequestId);
            const mapped = mapSessionError(error);
            if (mapped) {
              return { platform, status: batchSyncStatus(mapped), errorCode: mapped };
            }
            if (error instanceof MissingCookieError) {
              return { platform, status: "missing_cookie", errorCode: "VAULT_MISSING_COOKIE" };
            }
            return { platform, status: "failed", errorCode: "SYNC_FAILED" };
          }
        },
        { sleep: deps.sleep, random: deps.random },
      );

      const results = run.results.map((entry) => entry.result.value!);
      return ok<PlatformsSyncBatchResponse>({
        results,
        remainingQuota: deps.ledger.remaining,
      });
    },
  };
}
