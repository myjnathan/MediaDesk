import type http from "node:http";
import type { PlatformDescriptor } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import { LlmNotConfiguredError } from "./api-types.ts";
import type { LocalApiDependencies } from "./api-types.ts";
import {
  PLATFORM_IDS,
  isRecord,
  parseRpcRequest,
  rpcError,
  rpcResult,
} from "./http-utils.ts";

export async function handleRpc(
  parsed: unknown,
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
      try {
        const summary = await deps.generateBriefing();
        rpcResult(res, id, { summary, remainingQuota: deps.ledger.remaining });
      } catch (error) {
        if (error instanceof LlmNotConfiguredError) {
          rpcError(res, id, -32004, "LLM not configured", "LLM_NOT_CONFIGURED");
          return;
        }
        rpcError(res, id, -32003, "Briefing upstream failed", "BRIEFING_UPSTREAM_FAILED");
      }
      return;
    }
    default:
      rpcError(res, id, -32601, "Method not found", "METHOD_NOT_FOUND");
  }
}
