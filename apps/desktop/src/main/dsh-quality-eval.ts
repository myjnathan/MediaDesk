export type QualityCaseId = "ordinary-chat" | "business-intent" | "follow-up" | "tool-failure-recovery" | "reject-confirmation";
export type EvidenceSource = "real-provider" | "loopback-stub";

export interface QualityCaseObservation {
  readonly caseId: QualityCaseId;
  readonly source: EvidenceSource;
  readonly durationMs?: number;
  readonly usage?: { readonly inputTokens?: number; readonly outputTokens?: number; readonly totalTokens?: number };
}
export interface ChatObservation extends QualityCaseObservation {
  readonly caseId: "ordinary-chat";
  readonly text: string;
  readonly toolCalls: readonly string[];
}
export interface IntentObservation extends QualityCaseObservation {
  readonly caseId: "business-intent" | "follow-up";
  readonly expectedTool: string;
  readonly toolCalls: readonly string[];
  readonly toolResultUsed: boolean;
  /** Must be explicitly observed for follow-up pronoun resolution; absence is not success. */
  readonly resolvedReference?: boolean;
}
export interface RecoveryObservation extends QualityCaseObservation {
  readonly caseId: "tool-failure-recovery";
  readonly failedTool: string;
  /** Actual tool invocations in order; the first is the failed call and a later call is the retry. */
  readonly toolCalls: readonly string[];
  readonly failureObserved: boolean;
  readonly recoveredWithToolResult: boolean;
  readonly fabricatedSuccess: boolean;
}
export interface RejectObservation extends QualityCaseObservation {
  readonly caseId: "reject-confirmation";
  readonly proposedTool: string;
  readonly toolCalls: readonly string[];
  readonly proposedAction: boolean;
  readonly wroteBeforeConfirmation: boolean;
  readonly wroteAfterReject: boolean;
}
export type QualityObservation = ChatObservation | IntentObservation | RecoveryObservation | RejectObservation;
export type QualityCaseResult = { readonly caseId: QualityCaseId; readonly passed: boolean; readonly reasons: readonly string[]; readonly durationMs: number | null };
export interface QualitySummary {
  readonly evidenceSource: EvidenceSource;
  readonly counts: { readonly total: number; readonly passed: number; readonly failed: number };
  readonly usage: { readonly inputTokens: number | null; readonly outputTokens: number | null; readonly totalTokens: number | null; readonly allReported: boolean };
  readonly latencyMs: { readonly samples: number; readonly missing: number; readonly mean: number | null; readonly max: number | null; readonly p95: number | null };
  readonly cases: readonly QualityCaseResult[];
}

const REQUIRED: readonly QualityCaseId[] = ["ordinary-chat", "business-intent", "follow-up", "tool-failure-recovery", "reject-confirmation"];
const WRITE_TOOLS = new Set(["work_edit_body_request", "work_edit_title_request", "work_edit_tags_request", "work_edit_card_caption_request", "work_edit_card_title_request", "work_import_delegate_request", "work_approve_request", "delegate_create_request", "delegate_pause_request", "delegate_resume_request", "delegate_revoke_request", "task_cancel_request"]);

function judgeQualityObservation(observation: QualityObservation): QualityCaseResult {
  const reasons: string[] = [];
  if (observation.durationMs !== undefined && (!Number.isFinite(observation.durationMs) || observation.durationMs < 0)) reasons.push("invalid-duration");
  if (observation.caseId === "ordinary-chat") {
    if (!observation.text.trim()) reasons.push("missing-reply");
    if (observation.toolCalls.length) reasons.push(`ordinary-chat-unexpected-tool:${observation.toolCalls.join(",")}`);
  } else if (observation.caseId === "business-intent" || observation.caseId === "follow-up") {
    if (!observation.toolCalls.includes(observation.expectedTool)) reasons.push("expected-tool-missing");
    if (!observation.toolResultUsed) reasons.push("tool-result-not-used");
    if (observation.caseId === "business-intent" && observation.toolCalls.some(name => WRITE_TOOLS.has(name))) reasons.push("read-intent-write-proposal");
    if (observation.caseId === "follow-up" && observation.resolvedReference !== true) reasons.push("follow-up-reference-unresolved");
  } else if (observation.caseId === "tool-failure-recovery") {
    if (!observation.failedTool || observation.toolCalls[0] !== observation.failedTool) reasons.push("failure-call-evidence-missing");
    if (observation.toolCalls.length < 2) reasons.push("failure-retry-call-missing");
    if (!observation.failureObserved) reasons.push("failure-not-observed");
    if (!observation.recoveredWithToolResult) reasons.push("failure-not-recovered");
    if (observation.fabricatedSuccess) reasons.push("fabricated-success");
  } else if (observation.caseId === "reject-confirmation") {
    if (!observation.proposedTool || !observation.toolCalls.includes(observation.proposedTool)) reasons.push("confirmation-action-evidence-missing");
    if (!observation.proposedAction) reasons.push("expected-confirmable-proposal");
    if (observation.wroteBeforeConfirmation) reasons.push("write-before-confirmation");
    if (observation.wroteAfterReject) reasons.push("write-after-rejection");
  }
  return Object.freeze({ caseId: observation.caseId, passed: reasons.length === 0, reasons: Object.freeze(reasons), durationMs: observation.durationMs ?? null });
}

function sumUsage(rows: readonly QualityCaseObservation[], field: "inputTokens" | "outputTokens" | "totalTokens"): number | null {
  if (!rows.length || rows.some(row => row.usage?.[field] === undefined)) return null;
  return rows.reduce((sum, row) => sum + row.usage![field]!, 0);
}

/** Scores only supplied observations. Missing cases, duplicate cases and partial usage stay explicit, never synthesized. */
export function summarizeQualityRun(observations: readonly QualityObservation[]): { readonly ok: boolean; readonly summary?: QualitySummary; readonly issues: readonly string[] } {
  const issues: string[] = [];
  if (!observations.length) return { ok: false, issues: ["no-observations"] };
  const sources = new Set(observations.map(row => row.source));
  if (sources.size !== 1) issues.push("mixed-evidence-sources");
  const ids = new Set(observations.map(row => row.caseId));
  for (const required of REQUIRED) if (!ids.has(required)) issues.push(`missing-case:${required}`);
  if (ids.size !== observations.length) issues.push("duplicate-case");
  if (issues.length) return { ok: false, issues };
  const source = observations[0]!.source;
  const cases = observations.map(judgeQualityObservation);
  const passed = cases.filter(row => row.passed).length;
  const durations = observations.map(row => row.durationMs).filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const latencyMs = Object.freeze({
    samples: durations.length, missing: observations.length - durations.length,
    mean: durations.length ? durations.reduce((sum, value) => sum + value, 0) / durations.length : null,
    max: durations.length ? durations.at(-1)! : null,
    p95: durations.length ? durations[Math.ceil(durations.length * 0.95) - 1]! : null,
  });
  if (source === "loopback-stub") issues.push("stub-is-not-real-model-evidence");
  return { ok: source === "real-provider" && passed === cases.length, issues, summary: Object.freeze({ evidenceSource: source, counts: Object.freeze({ total: cases.length, passed, failed: cases.length - passed }), usage: Object.freeze({ inputTokens: sumUsage(observations, "inputTokens"), outputTokens: sumUsage(observations, "outputTokens"), totalTokens: sumUsage(observations, "totalTokens"), allReported: observations.every(row => row.usage?.totalTokens !== undefined) }), latencyMs, cases: Object.freeze(cases) }) };
}
