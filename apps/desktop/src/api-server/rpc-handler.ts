import type http from "node:http";
import type { PlatformDescriptor } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import { QuotaExceededError } from "../billing/quota-ledger.ts";
import type { LocalApiDependencies } from "./api-types.ts";
import {
  PLATFORM_IDS,
  isRecord,
  parseRpcRequest,
  resolveRequestId,
  rpcError,
  rpcResult,
} from "./http-utils.ts";

export async function handleRpc(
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
    rpcError(
      res,
      isRecord(parsed) ? (parsed.id ?? null) : null,
      -32600,
      "Invalid Request",
      "INVALID_REQUEST",
    );
    return;
  }
  const { id, method, params } = request;

  switch (method) {
    case "list_platforms": {
      const result: { platforms: readonly PlatformDescriptor[] } = {
        platforms: SUPPORTED_PLATFORMS,
      };
      rpcResult(res, id, result);
      return;
    }
    case "get_account_metrics": {
      const requested = params.platforms;
      let filter: Set<string> | null = null;
      if (requested !== undefined) {
        if (
          !Array.isArray(requested) ||
          requested.some((p) => typeof p !== "string" || !PLATFORM_IDS.has(p))
        ) {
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
