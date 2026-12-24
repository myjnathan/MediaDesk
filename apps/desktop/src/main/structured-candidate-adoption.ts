import { createHash } from "node:crypto";
import type { CandidateCardCopy, CandidateProvenance, StructuredCandidateEnvelope } from "./structured-candidate.ts";

export type CandidateAdoptionField = "title" | "body" | "tags" | "cards";
export type CandidateAdoptionSelection = Readonly<Partial<Record<CandidateAdoptionField, boolean>>>;
export type CandidateAdoptionIssueCode = "invalid_target" | "invalid_selection" | "selection_required" | "card_locked" | "no_changes";

export interface CandidateAdoptionIssue {
  readonly path: string;
  readonly code: CandidateAdoptionIssueCode;
  readonly message: string;
}

export interface CandidateAdoptionTargetCard extends CandidateCardCopy {
  readonly id: string;
  readonly locked: boolean;
}

export interface CandidateAdoptionTarget {
  readonly id: string;
  readonly revision: number;
  readonly approval: "approved" | "unapproved";
  readonly title: string;
  readonly body: string;
  readonly tags: readonly string[];
  readonly cards: readonly CandidateAdoptionTargetCard[];
}

export interface CandidateCardChange {
  readonly field: "cards";
  readonly before: readonly CandidateCardCopy[];
  readonly after: readonly (CandidateCardCopy & { readonly id: string })[];
}

export type CandidateFieldChange =
  | { readonly field: "title" | "body"; readonly before: string; readonly after: string }
  | { readonly field: "tags"; readonly before: readonly string[]; readonly after: readonly string[] }
  | CandidateCardChange;

export interface CandidateAdoptionPlan {
  readonly accountId: string;
  readonly provenance: CandidateProvenance;
  readonly candidateId: string;
  readonly sourceDigest: string;
  readonly workId: string;
  readonly expectedRevision: number;
  readonly nextRevision: number;
  readonly approvalAfter: "unapproved";
  readonly changes: readonly CandidateFieldChange[];
  readonly planDigest: string;
}

export type CandidateAdoptionPlanResult =
  | { readonly ok: true; readonly plan: CandidateAdoptionPlan }
  | { readonly ok: false; readonly issues: readonly CandidateAdoptionIssue[] };

const FIELDS: readonly CandidateAdoptionField[] = ["title", "body", "tags", "cards"];
const WORK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/** Includes every value that can affect the document or its provenance audit. */
function candidateAdoptionPlanDigest(plan: Omit<CandidateAdoptionPlan, "planDigest">): string {
  const digestInput = JSON.stringify({
    candidateId: plan.candidateId, sourceDigest: plan.sourceDigest, accountId: plan.accountId, provenance: plan.provenance,
    workId: plan.workId, expectedRevision: plan.expectedRevision, nextRevision: plan.nextRevision,
    approvalAfter: plan.approvalAfter, changes: plan.changes,
  });
  return createHash("sha256").update(`mediadesk-adoption/v1\n${digestInput}`, "utf8").digest("hex");
}

/** Appends a compact provenance receipt to the same saved document; refuses lossy truncation. */
export function appendCandidateAdoptionAudit(notice: string, plan: CandidateAdoptionPlan): string {
  if (typeof plan.accountId !== "string" || !plan.accountId || plan.provenance?.runtime !== "official-dsh"
    || typeof plan.provenance.modelAlias !== "string" || !plan.provenance.modelAlias.trim()
    || candidateAdoptionPlanDigest(plan) !== plan.planDigest) throw Error("采纳计划来源或摘要校验失败。");
  const usage = plan.provenance.usage;
  const usageText = usage
    ? `精确用量 输入 ${usage.inputTokens ?? "未报告"}（缓存命中 ${usage.cacheReadTokens ?? "未报告"}／缓存写入 ${usage.cacheWriteTokens ?? "未报告"}）／输出 ${usage.outputTokens ?? "未报告"}／总量 ${usage.totalTokens ?? "未报告"}`
    : "精确用量未报告（不估算）";
  const audit = `候选采纳 ${plan.candidateId}；账号 ${plan.accountId}；来源 official-dsh；模型 ${plan.provenance.modelAlias}；${usageText}；计划摘要 ${plan.planDigest}；原 r${plan.expectedRevision} → 新 r${plan.nextRevision}；未自动批准或发布。`;
  const next = notice ? `${notice}\n${audit}` : audit;
  if (next.length > 12000) throw Error("采纳后文档说明将超过长度上限，拒绝截断来源审计。");
  return next;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function issue(path: string, code: CandidateAdoptionIssueCode, message: string): CandidateAdoptionIssue {
  return { path, code, message };
}

function validTarget(value: unknown): value is CandidateAdoptionTarget {
  if (!record(value) || typeof value.id !== "string" || !WORK_ID.test(value.id)
    || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 1
    || (value.approval !== "approved" && value.approval !== "unapproved")
    || typeof value.title !== "string" || typeof value.body !== "string"
    || !Array.isArray(value.tags) || value.tags.some(tag => typeof tag !== "string")
    || !Array.isArray(value.cards) || value.cards.length !== 4) return false;
  const ids = new Set<string>();
  for (const card of value.cards) {
    if (!record(card) || typeof card.id !== "string" || !card.id || ids.has(card.id) || typeof card.title !== "string"
      || typeof card.caption !== "string" || typeof card.locked !== "boolean") return false;
    ids.add(card.id);
  }
  return true;
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Pure projected diff; no store, ledger, approval or publishing side effects. */
export function planCandidateAdoption(
  envelope: StructuredCandidateEnvelope,
  target: CandidateAdoptionTarget,
  selection: CandidateAdoptionSelection,
): CandidateAdoptionPlanResult {
  if (!validTarget(target)) return { ok: false, issues: [issue("target", "invalid_target", "采纳目标须为具有修订号和四张唯一卡片的工作区快照。")] };
  if (!record(selection) || Object.keys(selection).some(key => !(FIELDS as readonly string[]).includes(key))
    || Object.values(selection).some(value => typeof value !== "boolean")) {
    return { ok: false, issues: [issue("selection", "invalid_selection", "采纳选择只能包含已知字段的布尔值。")] };
  }
  const selected = FIELDS.filter(field => selection[field] === true);
  if (selected.length === 0) return { ok: false, issues: [issue("selection", "selection_required", "至少选择一个要采纳的字段。")] };
  const payload = envelope.payload;
  const changes: CandidateFieldChange[] = [];
  const locked: CandidateAdoptionIssue[] = [];
  if (selected.includes("title") && target.title !== payload.title) changes.push({ field: "title", before: target.title, after: payload.title });
  if (selected.includes("body") && target.body !== payload.body) changes.push({ field: "body", before: target.body, after: payload.body });
  if (selected.includes("tags") && !sameStrings(target.tags, payload.tags)) changes.push({ field: "tags", before: target.tags, after: payload.tags });
  if (selected.includes("cards")) {
    const before = target.cards.map((card, index) => {
      const proposed = payload.cards[index]!;
      if (card.locked && (card.title !== proposed.title || card.caption !== proposed.caption)) {
        locked.push(issue(`cards[${index}]`, "card_locked", "锁定卡片的标题或文案将被批量覆盖，请先显式解锁或取消选择卡片。"));
      }
      return { id: card.id, title: card.title, caption: card.caption };
    });
    const changed = before.some((card, index) => card.title !== payload.cards[index]!.title || card.caption !== payload.cards[index]!.caption);
    if (changed) {
      const after = payload.cards.map((card, index) => ({ id: target.cards[index]!.id, title: card.title, caption: card.caption }));
      for (const card of before) Object.freeze(card);
      for (const card of after) Object.freeze(card);
      changes.push({ field: "cards", before: Object.freeze(before), after: Object.freeze(after) });
    }
  }
  if (locked.length > 0) return { ok: false, issues: locked };
  if (changes.length === 0) return { ok: false, issues: [issue("selection", "no_changes", "所选字段与当前作品相同，不需要采纳或确认。")] };
  for (const change of changes) {
    if (change.field === "tags") Object.freeze(change.after);
    Object.freeze(change);
  }
  Object.freeze(changes);
  const nextRevision = target.revision + 1;
  const unsigned: Omit<CandidateAdoptionPlan, "planDigest"> = {
    accountId: envelope.accountId, provenance: envelope.provenance,
    candidateId: envelope.candidateId, sourceDigest: envelope.sourceDigest, workId: target.id,
    expectedRevision: target.revision, nextRevision, approvalAfter: "unapproved", changes,
  };
  const plan: CandidateAdoptionPlan = Object.freeze({ ...unsigned, planDigest: candidateAdoptionPlanDigest(unsigned) });
  return { ok: true, plan };
}
