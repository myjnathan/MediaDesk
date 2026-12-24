import { parseStructuredCandidate, type CandidateDraftPayload, type CandidateIssue } from "./structured-candidate.ts";

const MAX_SOURCE_LENGTH = 32_768;
const CANDIDATE_ABSTAIN_REASONS = ["missing_authorized_sources", "unsafe_request", "cannot_comply"] as const;
export type CandidateAbstainReason = (typeof CANDIDATE_ABSTAIN_REASONS)[number];

export interface CandidateGenerationIssue {
  readonly path: string;
  readonly code: CandidateIssue["code"] | "invalid_result_json" | "invalid_generation_status" | "unexpected_generation_field" | "invalid_abstain_result" | "placeholder_draft";
  readonly message: string;
}

export type CandidateGenerationParseResult =
  | { readonly ok: true; readonly kind: "draft"; readonly payload: CandidateDraftPayload; readonly sourceDigest: string }
  | { readonly ok: true; readonly kind: "abstain"; readonly reasonCode: CandidateAbstainReason; readonly message: string }
  | { readonly ok: false; readonly issues: readonly CandidateGenerationIssue[] };

const DRAFT_FIELDS = new Set(["status", "title", "body", "tags", "cards"]);
const ABSTAIN_FIELDS = new Set(["status", "reasonCode", "message"]);
const PLACEHOLDER = /资料未到位|资料待补|暂无法生成(?:候选|正式)?|无法生成候选|缺少.{0,8}授权(?:资料|来源)|不能(?:据此)?(?:编造|作为成品)/;

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Strict top-level generation outcome. A valid draft is sealed by the existing
 * candidate domain rules; an abstain is data, never a candidate or save success.
 */
export function parseCandidateGenerationResult(raw: string): CandidateGenerationParseResult {
  if (typeof raw !== "string" || raw.length > MAX_SOURCE_LENGTH) {
    return { ok: false, issues: [{ path: "$", code: "too_large", message: "结构化生成结果超过原文上限。" }] };
  }
  let parsed: unknown;
  try { parsed = JSON.parse(raw.trim()); }
  catch { return { ok: false, issues: [{ path: "$", code: "invalid_result_json", message: "必须是单一合法 JSON 对象，不能带说明或代码栅栏。" }] }; }
  if (!object(parsed)) return { ok: false, issues: [{ path: "$", code: "invalid_root", message: "结构化生成结果根必须是对象。" }] };
  const issues: CandidateGenerationIssue[] = [];
  const status = parsed.status;
  if (status === "abstain") {
    for (const key of Object.keys(parsed)) {
      if (!ABSTAIN_FIELDS.has(key)) issues.push({ path: key, code: "unexpected_generation_field", message: "abstain 结果包含契约外字段。" });
    }
    const reason = parsed.reasonCode;
    if (typeof reason !== "string" || !(CANDIDATE_ABSTAIN_REASONS as readonly string[]).includes(reason)) {
      issues.push({ path: "reasonCode", code: "invalid_abstain_result", message: "abstain 必须说明受支持的未生成原因。" });
    }
    const message = parsed.message;
    if (typeof message !== "string" || !message || message !== message.trim() || Array.from(message).length > 160
      || Array.from(message).some(char => { const code = char.codePointAt(0)!; return code < 32 || code === 127 || code === 8232 || code === 8233; })) {
      issues.push({ path: "message", code: "invalid_abstain_result", message: "未生成原因须为无首尾空白的非空单行文本，最多160字。" });
    }
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, kind: "abstain", reasonCode: reason as CandidateAbstainReason, message: message as string };
  }
  if (status !== "draft") {
    return { ok: false, issues: [{ path: "status", code: "invalid_generation_status", message: "status 只能是 draft 或 abstain。" }] };
  }
  for (const key of Object.keys(parsed)) {
    if (!DRAFT_FIELDS.has(key)) issues.push({ path: key, code: "unexpected_generation_field", message: "draft 结果包含契约外字段。" });
  }
  if (issues.length > 0) return { ok: false, issues };
  const domain = parseStructuredCandidate(JSON.stringify({ title: parsed.title, body: parsed.body, tags: parsed.tags, cards: parsed.cards }));
  if (!domain.ok) return domain;
  const visible = JSON.stringify(domain.payload);
  if (PLACEHOLDER.test(visible)) {
    return { ok: false, issues: [{ path: "$", code: "placeholder_draft", message: "拒写说明或资料待补占位不能作为可保存的故事草稿。" }] };
  }
  return { ok: true, kind: "draft", payload: domain.payload, sourceDigest: domain.sourceDigest };
}
