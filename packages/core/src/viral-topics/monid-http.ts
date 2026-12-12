import { isAllowedMonidOverflowUrl } from "./cover.ts";

const MONID_DEFAULT_BASE_URL = "https://api.monid.ai";

const SUCCESS_STATUSES = new Set(["completed", "succeeded", "success", "done", "finished"]);
const FAILURE_STATUSES = new Set(["failed", "error", "cancelled", "canceled", "timeout"]);

export class MonidError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message?: string, status = 0) {
    super(message && message.trim().length > 0 ? message : code);
    this.name = "MonidError";
    this.code = code;
    this.status = status;
  }
}

export interface MonidOptions {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  baseUrl?: string;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  retryDelayMs?: number;
}

interface ResolvedOptions {
  fetchImpl: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  baseUrl: string;
  pollIntervalMs: number;
  maxWaitMs: number;
  retryDelayMs: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function resolveOptions(options: MonidOptions = {}): ResolvedOptions {
  return {
    fetchImpl: options.fetchImpl ?? fetch,
    sleep:
      options.sleep ??
      ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))),
    baseUrl: (options.baseUrl ?? MONID_DEFAULT_BASE_URL).replace(/\/+$/, ""),
    pollIntervalMs: options.pollIntervalMs ?? 1500,
    maxWaitMs: options.maxWaitMs ?? 240_000,
    retryDelayMs: options.retryDelayMs ?? 3000,
  };
}

function pickText(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return "";
}

function monidMessage(value: unknown): string {
  if (typeof value === "string") return value.trim().slice(0, 300);
  const record = asRecord(value);
  if (!record) return "";
  for (const key of ["message", "error", "detail", "reason"]) {
    const found = record[key];
    if (typeof found === "string" && found.trim().length > 0) {
      return found.trim().slice(0, 300);
    }
    if (asRecord(found)) {
      const nested = monidMessage(found);
      if (nested.length > 0) return nested;
    }
  }
  return "";
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return { message: trimmed.slice(0, 300) };
  }
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
  }
  return null;
}

function readBalance(value: unknown, depth = 0): number | null {
  if (depth > 3) return null;
  const direct = numberOrNull(value);
  if (direct !== null) return direct;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of [
    "balance_usd",
    "balanceUsd",
    "balance",
    "available_usd",
    "available",
    "credits",
    "amount",
  ]) {
    const found = numberOrNull(record[key]);
    if (found !== null) return found;
  }
  for (const key of ["data", "wallet", "result"]) {
    const nested = asRecord(record[key]);
    if (!nested) continue;
    const found = readBalance(nested, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

function authHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, Accept: "application/json" };
}

async function request(
  opts: ResolvedOptions,
  url: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await opts.fetchImpl(url, init);
  } catch (error) {
    throw new MonidError(
      "network",
      error instanceof Error ? error.message : "Monid 网络请求失败。",
    );
  }
}

export async function checkMonidBalance(
  apiKey: string,
  options: MonidOptions = {},
): Promise<number> {
  const key = apiKey.trim();
  if (key.length === 0) throw new MonidError("missing_key", "Monid API Key 未配置。");
  const opts = resolveOptions(options);
  const response = await request(opts, `${opts.baseUrl}/v1/wallet/balance`, {
    method: "GET",
    headers: authHeaders(key),
  });
  const body = await readBody(response);
  if (!response.ok) {
    throw new MonidError(
      "request_failed",
      monidMessage(body) || `Monid HTTP ${response.status}`,
      response.status,
    );
  }
  const balance = readBalance(body);
  if (balance === null) {
    throw new MonidError("invalid_response", "Monid 未返回可用余额。", response.status);
  }
  return balance;
}

interface RunState {
  id: string;
  done: boolean;
  failed: boolean;
  error: string;
  payload: unknown;
}

function readRun(body: unknown): RunState | null {
  const record = asRecord(body);
  if (!record) return null;
  const nested = asRecord(record.data) ?? record;
  const id = pickText(record, ["id", "run_id", "runId"]) || pickText(nested, ["id", "run_id", "runId"]);
  const status = (
    pickText(record, ["status", "state"]) || pickText(nested, ["status", "state"])
  ).toLowerCase();
  const hasPayload =
    "output" in nested || "result" in nested || "output" in record || "result" in record;
  const done = SUCCESS_STATUSES.has(status) || (status.length === 0 && hasPayload);
  const failed = FAILURE_STATUSES.has(status);
  const error =
    pickText(nested, ["error", "message"]) || pickText(record, ["error", "message"]);
  if (id.length === 0 && !done && !failed) return null;
  const payload = nested.output ?? nested.result ?? record.output ?? record.result ?? body;
  return { id, done, failed, error, payload };
}

async function resolveOverflow(
  payload: unknown,
  apiKey: string,
  opts: ResolvedOptions,
): Promise<unknown> {
  const record = asRecord(payload);
  if (!record) return payload;
  const overflowUrl =
    pickText(record, ["overflow_url", "overflowUrl"]) || "";
  if (overflowUrl.length === 0) return payload;
  if (!isAllowedMonidOverflowUrl(overflowUrl)) {
    throw new MonidError("blocked_url", "Monid overflow 地址不在允许列表内。");
  }
  const response = await request(opts, overflowUrl, {
    method: "GET",
    headers: authHeaders(apiKey),
  });
  const body = await readBody(response);
  if (!response.ok) {
    throw new MonidError(
      "request_failed",
      monidMessage(body) || `Monid overflow HTTP ${response.status}`,
      response.status,
    );
  }
  return body;
}

async function submitRun(
  opts: ResolvedOptions,
  apiKey: string,
  endpoint: string,
  input: unknown,
): Promise<Response> {
  const url = `${opts.baseUrl}/v1/run`;
  const init: RequestInit = {
    method: "POST",
    headers: { ...authHeaders(apiKey), "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, input: input ?? {} }),
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response: Response;
    try {
      response = await opts.fetchImpl(url, init);
    } catch (error) {
      if (attempt === 0) {
        await opts.sleep(opts.retryDelayMs);
        continue;
      }
      throw new MonidError(
        "network",
        error instanceof Error ? error.message : "Monid 网络请求失败。",
      );
    }
    if (response.ok) return response;
    const body = await readBody(response);
    const message = monidMessage(body);
    const transient =
      response.status === 503 ||
      /temporarily unavailable|timed?\s*out|timeout/i.test(message);
    if (attempt === 0 && transient) {
      await opts.sleep(opts.retryDelayMs);
      continue;
    }
    throw new MonidError(
      "request_failed",
      message || `Monid HTTP ${response.status}`,
      response.status,
    );
  }
  throw new MonidError("request_failed", "Monid 请求失败。");
}

export async function runMonidEndpoint(
  apiKey: string,
  endpoint: string,
  input: unknown,
  options: MonidOptions = {},
): Promise<unknown> {
  const key = apiKey.trim();
  if (key.length === 0) throw new MonidError("missing_key", "Monid API Key 未配置。");
  const opts = resolveOptions(options);
  const response = await submitRun(opts, key, endpoint, input);
  const body = await readBody(response);
  const run = readRun(body);
  if (!run) {
    throw new MonidError("invalid_response", "Monid 未返回任务编号。", response.status);
  }
  if (run.done) return resolveOverflow(run.payload, key, opts);
  if (run.failed) {
    throw new MonidError("run_failed", run.error || "Monid 任务失败。");
  }

  let waited = 0;
  while (waited < opts.maxWaitMs) {
    await opts.sleep(opts.pollIntervalMs);
    waited += opts.pollIntervalMs;
    const pollResponse = await request(
      opts,
      `${opts.baseUrl}/v1/runs/${encodeURIComponent(run.id)}`,
      { method: "GET", headers: authHeaders(key) },
    );
    const pollBody = await readBody(pollResponse);
    if (!pollResponse.ok) {
      throw new MonidError(
        "request_failed",
        monidMessage(pollBody) || `Monid HTTP ${pollResponse.status}`,
        pollResponse.status,
      );
    }
    const poll = readRun(pollBody);
    if (!poll) {
      throw new MonidError("invalid_response", "Monid 未返回任务状态。", pollResponse.status);
    }
    if (poll.done) return resolveOverflow(poll.payload, key, opts);
    if (poll.failed) {
      throw new MonidError("run_failed", poll.error || "Monid 任务失败。");
    }
  }
  throw new MonidError("timeout", "Monid 任务等待超时，请稍后重试。");
}

export function outputText(value: unknown, depth = 0): string {
  if (typeof value === "string") return value.trim();
  if (depth > 4) return "";
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = outputText(item, depth + 1);
      if (text.length > 0) return text;
    }
    return "";
  }
  const record = asRecord(value);
  if (!record) return "";
  for (const key of [
    "text",
    "content",
    "answer",
    "markdown",
    "output",
    "result",
    "completion",
    "message",
  ]) {
    const text = outputText(record[key], depth + 1);
    if (text.length > 0) return text;
  }
  if (Array.isArray(record.choices)) {
    for (const choice of record.choices) {
      const message = asRecord(choice)?.message;
      const text = outputText(message, depth + 1) || outputText(choice, depth + 1);
      if (text.length > 0) return text;
    }
  }
  return "";
}
