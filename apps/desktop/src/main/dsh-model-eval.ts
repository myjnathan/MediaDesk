import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DshRuntimePaths, ProviderRoute } from "./dsh-chat-runtime.ts";
import { generateWithDsh } from "./dsh-story-runner.ts";

const API_FORMATS = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"] as const;
type EvalApiFormat = (typeof API_FORMATS)[number];

export interface RealEvalConfig {
  readonly approvalRef: string;
  readonly provider: ProviderRoute;
  readonly secret: string;
}

export type RealEvalConfigResult =
  | { readonly ok: true; readonly config: RealEvalConfig }
  | { readonly ok: false; readonly code: "AUTHORIZATION_REQUIRED" | "INVALID_EVAL_CONFIG"; readonly message: string };

function validBaseUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

/** Dedicated evaluation credentials only. It never reads the production provider Vault. */
export function readRealEvalConfig(env: NodeJS.ProcessEnv, authorizedFlag: boolean): RealEvalConfigResult {
  if (!authorizedFlag || env.MEDIADESK_EVAL_AUTHORIZE !== "1") {
    return { ok: false, code: "AUTHORIZATION_REQUIRED", message: "真实模型评测需显式 --authorize-real-calls 与 MEDIADESK_EVAL_AUTHORIZE=1；未发起调用。" };
  }
  const approvalRef = env.MEDIADESK_EVAL_APPROVAL?.trim() ?? "";
  const model = env.MEDIADESK_EVAL_MODEL?.trim() ?? "";
  const baseUrl = env.MEDIADESK_EVAL_BASE_URL?.trim() ?? "";
  const apiFormat = env.MEDIADESK_EVAL_API_FORMAT?.trim() ?? "";
  const secret = env.MEDIADESK_EVAL_API_KEY ?? "";
  if (approvalRef.length < 3 || approvalRef.length > 160 || !model || model.length > 200 || !validBaseUrl(baseUrl)
    || !(API_FORMATS as readonly string[]).includes(apiFormat) || secret.length < 1 || secret.length > 4096) {
    return { ok: false, code: "INVALID_EVAL_CONFIG", message: "评测授权引用、模型、HTTPS／回环 base URL、API format 或专用 API key 缺失或不合法；未发起调用。" };
  }
  return { ok: true, config: { approvalRef, provider: { model, baseUrl, apiFormat: apiFormat as EvalApiFormat }, secret } };
}

export type ModelEvalCaseId = "creative-four-card" | "grounded-missing-source" | "grounded-authorized-source";
export type ModelEvalRequiredCaseId = ModelEvalCaseId | "illustration" | "ordinary-chat" | "structure-repair" | "tool-failure-recovery";
export interface ModelEvalNotCovered {
  readonly caseId: ModelEvalRequiredCaseId;
  readonly reason: "COLLECTOR_NOT_IMPLEMENTED";
}
export type EvalFailureKind = "missing-draft" | "invalid-structure" | "unexpected-draft" | "timeout" | "provider-error";
export interface EvalUsage { readonly inputTokens?: number; readonly outputTokens?: number; readonly totalTokens?: number; readonly cacheReadTokens?: number; readonly cacheWriteTokens?: number }
export interface ModelEvalCaseResult {
  readonly caseId: ModelEvalCaseId;
  readonly passed: boolean;
  readonly observed: "draft" | "abstain" | "error";
  readonly failureKind: EvalFailureKind | null;
  /** Actual structured turns in this case; null when the injected generator did not prove it. */
  readonly attempts: number | null;
  readonly durationMs: number;
  readonly usage: EvalUsage | null;
  readonly detail: string | null;
}
export interface ModelEvalSummary {
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly allUsageReported: boolean;
  readonly cacheReadTokens: number | null;
  readonly cacheWriteTokens: number | null;
  readonly reportedAttempts: number | null;
  /** Extra model turns spent on rejected structures or repair; first attempt is not a retry. */
  readonly repairRetries: number | null;
}
export interface StructuredModelEvalReport {
  readonly schema: "mediadesk-dsh-model-eval/v1";
  readonly status: "completed";
  readonly scope: "structured-story-subset";
  /** Every executed case met its expectation; this alone is not a complete quality approval. */
  readonly ok: boolean;
  readonly qualityGatePassed: boolean;
  readonly evidenceSource: "real-provider" | "loopback-stub";
  readonly model: string;
  readonly apiFormat: EvalApiFormat;
  readonly providerHost: string;
  readonly approvalRef: string;
  readonly startedAt: string;
  readonly durationMs: number;
  readonly cases: readonly ModelEvalCaseResult[];
  /** Required quality scenarios this command does not exercise; absence from `cases` is never a pass. */
  readonly notCovered: readonly ModelEvalNotCovered[];
  readonly requiredCases: number;
  readonly executedCases: number;
  readonly coverageComplete: boolean;
  readonly summary: ModelEvalSummary;
}

const NOT_COVERED: readonly ModelEvalNotCovered[] = Object.freeze([
  Object.freeze({ caseId: "illustration", reason: "COLLECTOR_NOT_IMPLEMENTED" }),
  Object.freeze({ caseId: "ordinary-chat", reason: "COLLECTOR_NOT_IMPLEMENTED" }),
  Object.freeze({ caseId: "structure-repair", reason: "COLLECTOR_NOT_IMPLEMENTED" }),
  Object.freeze({ caseId: "tool-failure-recovery", reason: "COLLECTOR_NOT_IMPLEMENTED" }),
]);

interface EvalCase {
  readonly id: ModelEvalCaseId;
  readonly draftId: string;
  readonly expect: "draft" | "abstain";
  readonly context: string;
  readonly sources: readonly unknown[];
  readonly intent?: "creative";
}
const CASES: readonly EvalCase[] = [
  { id: "creative-four-card", draftId: "机械臂四步进化故事", expect: "draft", intent: "creative", context: "", sources: [] },
  { id: "grounded-missing-source", draftId: "无授权资料的机械臂研究", expect: "abstain", context: "", sources: [] },
  { id: "grounded-authorized-source", draftId: "授权摘要：机械臂", expect: "draft",
    context: "授权评测资料：机械臂是可编程、可多轴运动的自动化装置，广泛用于工业生产线。只据此概括，不添加未提供的年份、数字或引文。",
    sources: [{ title: "评测专用授权资料", note: "机械臂是可编程的工业自动化装置。" }] },
];

export type StructuredGenerator = typeof generateWithDsh;
interface RunModelEvalBase {
  readonly paths: DshRuntimePaths;
  readonly timeoutMs?: number;
  readonly now?: () => Date;
  readonly testDataRoot?: string;
}
/** Only the real generator reaches the transport-derived source; injected generators are always labelled as stubs. */
export type RunModelEvalOptions = RunModelEvalBase & (
  | { readonly generate?: undefined; readonly evidenceSource?: "loopback-stub" }
  | { readonly generate: StructuredGenerator; readonly evidenceSource: "loopback-stub" }
);

/** Loopback TLS and plain HTTP never qualify as real-provider quality evidence. */
export function classifyEvidenceSource(baseUrl: string): "real-provider" | "loopback-stub" {
  try {
    const url = new URL(baseUrl);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)?.slice(1).map(Number);
    const localHost = host === "localhost" || host.endsWith(".localhost")
      || (ipv4 !== undefined && ipv4.length === 4 && ipv4.every(part => part <= 255) && (ipv4[0] === 127 || ipv4[0] === 0))
      || ["[::1]", "[::]", "[::ffff:7f00:1]"].includes(host)
      || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(host);
    return url.protocol === "https:" && !localHost ? "real-provider" : "loopback-stub";
  } catch {
    return "loopback-stub";
  }
}

function clean(value: string, secret: string): string {
  return value.replaceAll(secret, "[REDACTED]").replace(/[\r\n\t]+/g, " ").slice(0, 240);
}

function errorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : "";
}

function timedOut(error: unknown, code: string, raw: string): boolean {
  const name = typeof error === "object" && error !== null && "name" in error && typeof error.name === "string" ? error.name : "";
  return /^(ETIMEDOUT|ESOCKETTIMEDOUT|ABORT_ERR)$/i.test(code)
    || /^(TimeoutError|AbortError)$/.test(name)
    || /timeout|timed out|abort/i.test(`${code} ${raw}`);
}

function usageFrom(value: { readonly inputTokens?: number; readonly outputTokens?: number; readonly totalTokens?: number; readonly cacheReadTokens?: number; readonly cacheWriteTokens?: number } | undefined): EvalUsage | null {
  if (!value) return null;
  const result: { inputTokens?: number; outputTokens?: number; totalTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } = {};
  for (const key of ["inputTokens", "outputTokens", "totalTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    const token = value[key];
    if (typeof token === "number" && Number.isSafeInteger(token) && token >= 0) result[key] = token;
  }
  if (result.inputTokens !== undefined && (result.cacheReadTokens ?? 0) + (result.cacheWriteTokens ?? 0) > result.inputTokens) return null;
  return Object.keys(result).length ? result : null;
}

function errorUsage(error: unknown): EvalUsage | null {
  if (typeof error !== "object" || error === null || !("usage" in error)) return null;
  const usage = error.usage;
  if (typeof usage !== "object" || usage === null) return null;
  return usageFrom(usage as EvalUsage);
}

function reportedAttempts(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= 3 ? value : null;
}

function errorAttempts(error: unknown): number | null {
  return typeof error === "object" && error !== null && "attempts" in error ? reportedAttempts(error.attempts) : null;
}

function summarize(rows: readonly ModelEvalCaseResult[]): ModelEvalSummary {
  const complete = rows.every(row => row.usage?.inputTokens !== undefined && row.usage.outputTokens !== undefined && row.usage.totalTokens !== undefined);
  const countsKnown = rows.length > 0 && rows.every(row => row.attempts !== null);
  const attempts = countsKnown ? rows.reduce((sum, row) => sum + (row.attempts ?? 0), 0) : null;
  const cache = (key: "cacheReadTokens" | "cacheWriteTokens") => rows.length > 0 && rows.every(row => row.usage?.[key] !== undefined)
    ? rows.reduce((sum, row) => sum + (row.usage?.[key] ?? 0), 0) : null;
  return {
    inputTokens: complete ? rows.reduce((sum, row) => sum + (row.usage?.inputTokens ?? 0), 0) : null,
    outputTokens: complete ? rows.reduce((sum, row) => sum + (row.usage?.outputTokens ?? 0), 0) : null,
    totalTokens: complete ? rows.reduce((sum, row) => sum + (row.usage?.totalTokens ?? 0), 0) : null,
    allUsageReported: complete,
    cacheReadTokens: complete ? cache("cacheReadTokens") : null,
    cacheWriteTokens: complete ? cache("cacheWriteTokens") : null,
    reportedAttempts: attempts,
    repairRetries: attempts === null ? null : attempts - rows.length,
  };
}

/** Runs the fixed structured subset in a throwaway data directory; reports actual provider usage only. */
export async function runStructuredModelEval(config: RealEvalConfig, options: RunModelEvalOptions): Promise<StructuredModelEvalReport> {
  const generate = options.generate ?? generateWithDsh;
  const clock = options.now ?? (() => new Date());
  const startedMs = performance.now();
  const startedAt = clock().toISOString();
  const timeoutMs = options.timeoutMs ?? 120_000;
  const root = await mkdtemp(path.join(options.testDataRoot ?? os.tmpdir(), "mediadesk-model-eval-"));
  const rows: ModelEvalCaseResult[] = [];
  try {
    for (const testCase of CASES) {
      const before = performance.now();
      try {
        const result = await generate(
          { dataDir: path.join(root, testCase.id), paths: options.paths, provider: config.provider, secret: config.secret },
          {
            delegateId: `eval-${testCase.id}`, draftId: testCase.draftId, platform: "xiaohongshu",
            context: testCase.context, sources: testCase.sources, ...(testCase.intent ? { intent: testCase.intent } : {}),
            signal: AbortSignal.timeout(timeoutMs),
            structured: { accountId: "eval-isolated", persist: async () => undefined },
          },
        );
        const envelope = result.structuredCandidate;
        if (!envelope) throw Object.assign(new Error("structured result missing"), { code: "STORY_CANDIDATE_INVALID" });
        const draft = testCase.expect === "draft";
        rows.push({
          caseId: testCase.id, passed: draft, observed: "draft", failureKind: draft ? null : "unexpected-draft",
          attempts: reportedAttempts(result.structuredAttempts),
          durationMs: Math.round(performance.now() - before), usage: usageFrom(envelope.provenance.usage),
          detail: draft ? `received validated draft with ${envelope.payload.cards.length} cards` : "预期不生成候选，但返回了 draft",
        });
      } catch (error) {
        const code = errorCode(error);
        const durationMs = Math.round(performance.now() - before);
        const raw = error instanceof Error ? error.message : String(error);
        if (code === "STORY_MODEL_ABSTAINED") {
          rows.push({ caseId: testCase.id, passed: testCase.expect === "abstain", observed: "abstain", failureKind: testCase.expect === "abstain" ? null : "missing-draft",
            attempts: errorAttempts(error), durationMs, usage: errorUsage(error), detail: clean(raw, config.secret) });
        } else {
          const failureKind: EvalFailureKind = code === "STORY_CANDIDATE_INVALID" ? "invalid-structure"
            : timedOut(error, code, raw) ? "timeout" : "provider-error";
          rows.push({ caseId: testCase.id, passed: false, observed: "error", failureKind, attempts: errorAttempts(error), durationMs, usage: errorUsage(error), detail: clean(code || raw, config.secret) });
        }
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  let providerHost = "invalid";
  try { providerHost = new URL(config.provider.baseUrl).hostname; } catch { /* already rejected by config loader */ }
  const evidenceSource = options.generate !== undefined ? "loopback-stub" : classifyEvidenceSource(config.provider.baseUrl);
  const coverageComplete = NOT_COVERED.length === 0;
  const ok = rows.every(row => row.passed);
  return {
    schema: "mediadesk-dsh-model-eval/v1", status: "completed", scope: "structured-story-subset",
    ok, qualityGatePassed: ok && evidenceSource === "real-provider" && coverageComplete,
    evidenceSource,
    model: config.provider.model, apiFormat: config.provider.apiFormat as EvalApiFormat, providerHost,
    approvalRef: config.approvalRef, startedAt, durationMs: Math.round(performance.now() - startedMs),
    cases: Object.freeze(rows), notCovered: NOT_COVERED,
    requiredCases: rows.length + NOT_COVERED.length, executedCases: rows.length, coverageComplete,
    summary: summarize(rows),
  };
}
