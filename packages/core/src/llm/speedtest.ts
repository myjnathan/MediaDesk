import type { EndpointLatency, EndpointLatencyTier } from "./provider-types.ts";

const DEFAULT_TIMEOUT_MS = 8_000;
const MIN_TIMEOUT_MS = 2_000;
const MAX_TIMEOUT_MS = 30_000;

export interface SpeedtestOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function sanitizeSpeedtestTimeoutMs(timeoutMs?: number): number {
  if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs)) {
    return DEFAULT_TIMEOUT_MS;
  }
  return Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, Math.round(timeoutMs)));
}

export function classifyLatencyTier(latencyMs: number | null): EndpointLatencyTier {
  if (latencyMs === null || !Number.isFinite(latencyMs)) return "error";
  if (latencyMs < 500) return "fast";
  if (latencyMs < 1_000) return "medium";
  return "slow";
}

function describeFetchError(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "AbortError" || error.name === "TimeoutError") return "请求超时";
    const text = error.message || "";
    if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|fetch failed/i.test(text)) return "连接失败";
    return text.slice(0, 120) || "网络请求失败";
  }
  return "连接失败";
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      method: "GET",
      headers: { "User-Agent": "MediaDesk/1.0" },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ported from CC Switch `SpeedtestService::test_endpoints`:
 * - Runs all candidate endpoints concurrently.
 * - Executes a warmup request first to establish TCP/TLS and avoid cold-start skew.
 * - Times the second request for accurate RTT latency.
 */
export async function testEndpoints(
  urls: readonly string[],
  options: SpeedtestOptions = {},
): Promise<EndpointLatency[]> {
  if (urls.length === 0) return [];
  const timeoutMs = sanitizeSpeedtestTimeoutMs(options.timeoutMs);
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());

  const tasks = urls.map(async (raw): Promise<EndpointLatency> => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { url: raw, latencyMs: null, status: null, tier: "error", error: "URL 不能为空" };
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return {
          url: trimmed,
          latencyMs: null,
          status: null,
          tier: "error",
          error: "仅支持 http:// 或 https:// 地址",
        };
      }
    } catch {
      return { url: trimmed, latencyMs: null, status: null, tier: "error", error: "URL 无效" };
    }

    // Warmup request: ignore result, primes DNS/TLS/keep-alive.
    try {
      const warmup = await fetchWithTimeout(parsed.toString(), timeoutMs, fetchImpl);
      void warmup.body?.cancel?.();
    } catch {
      // Warmup errors are intentionally ignored; the timed probe below reports failure.
    }

    const startedAt = now();
    try {
      const response = await fetchWithTimeout(parsed.toString(), timeoutMs, fetchImpl);
      void response.body?.cancel?.();
      const latencyMs = Math.max(0, Math.round(now() - startedAt));
      return {
        url: trimmed,
        latencyMs,
        status: response.status,
        tier: classifyLatencyTier(latencyMs),
        error: null,
      };
    } catch (error) {
      return {
        url: trimmed,
        latencyMs: null,
        status: null,
        tier: "error",
        error: describeFetchError(error),
      };
    }
  });

  return Promise.all(tasks);
}

export function pickFastestEndpoint(results: readonly EndpointLatency[]): EndpointLatency | null {
  let fastest: EndpointLatency | null = null;
  for (const entry of results) {
    if (entry.latencyMs === null) continue;
    if (!fastest || (fastest.latencyMs !== null && entry.latencyMs < fastest.latencyMs)) {
      fastest = entry;
    }
  }
  return fastest;
}
