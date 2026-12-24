import { loadBilingualDocument, saveBilingualDocument, withBilingualDocLock } from "./bilingual-store.ts";
import { applyCandidateAdoptionPlan } from "./bilingual-editions.ts";
import { planCandidateAdoption, type CandidateAdoptionIssue, type CandidateAdoptionPlan, type CandidateAdoptionSelection, type CandidateAdoptionTarget } from "./structured-candidate-adoption.ts";
import type { StructuredCandidateEnvelope } from "./structured-candidate.ts";
import type { StructuredCandidateStore } from "./structured-candidate-store.ts";
import type { StructuredCandidateAuditStore } from "./structured-candidate-audit-store.ts";
import type { BilingualDocument } from "../shared/bilingual.ts";
import type { HostGrantLedger } from "../../../../packages/core/src/agent-host/grant-ledger.ts";

export interface StructuredAdoptionServiceOptions {
  readonly dataDir: string;
  readonly candidates: Pick<StructuredCandidateStore, "get">;
  readonly audit?: StructuredCandidateAuditStore;
  readonly accountId: () => Promise<string | null>;
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly ttlMs?: number;
  /** Trusted-host one-time authority for production confirmation; omitted only for the service's isolated token mode. */
  readonly ledger?: HostGrantLedger;
  /** Injectable persistence seam for fault tests; normal wiring uses the real document store. */
  readonly saveDocument?: (dataDir: string, doc: BilingualDocument, accountId: string | null) => Promise<void>;
}

export interface AdoptionConfirmation {
  readonly actionId: string;
  readonly kind: "candidate.adopt";
  readonly expiresAt: string;
  readonly plan: CandidateAdoptionPlan;
}

export type AdoptionPrepareResult =
  | { readonly status: "confirmation_required"; readonly confirmation: AdoptionConfirmation }
  | { readonly status: "invalid"; readonly issues: readonly CandidateAdoptionIssue[] }
  | { readonly status: "not_found" | "unavailable" };

export type AdoptionConfirmResult =
  | { readonly status: "adopted"; readonly workId: string; readonly candidateId: string; readonly revision: number; readonly approval: "unapproved"; readonly planDigest: string }
  | { readonly status: "conflict" }
  | { readonly status: "unavailable" }
  | { readonly status: "indeterminate"; readonly message: string };

interface PendingAdoption {
  readonly accountId: string;
  readonly candidateId: string;
  readonly selection: CandidateAdoptionSelection;
  readonly expiresAtMs: number;
  readonly plan: CandidateAdoptionPlan;
}

function targetOf(doc: BilingualDocument): CandidateAdoptionTarget {
  return {
    id: doc.id, revision: doc.xhs.revision, approval: doc.xhs.approval, title: doc.xhs.title, body: doc.xhs.body, tags: doc.xhs.tags,
    cards: doc.xhs.cards.map(card => ({ id: card.id, title: card.title, caption: card.caption, locked: card.locked === true })),
  };
}

function selectionOf(plan: CandidateAdoptionPlan): CandidateAdoptionSelection {
  return Object.freeze(Object.fromEntries(plan.changes.map(change => [change.field, true])));
}

/** Trusted-host adoption coordinator. Tokens are deliberately ephemeral and never accepted from model output. */
export class StructuredCandidateAdoptionService {
  readonly #options: StructuredAdoptionServiceOptions;
  readonly #pending = new Map<string, PendingAdoption>();

  constructor(options: StructuredAdoptionServiceOptions) {
    this.#options = options;
  }

  async prepare(input: { candidateId: string; workId: string; selection: CandidateAdoptionSelection }): Promise<AdoptionPrepareResult> {
    const now = (this.#options.now ?? Date.now)();
    const ttl = this.#options.ttlMs ?? 5 * 60_000;
    if (!Number.isFinite(now) || !Number.isFinite(ttl) || ttl <= 0) return { status: "unavailable" };
    const accountId = await this.#options.accountId();
    if (!accountId) return { status: "unavailable" };
    const candidate = await this.#loadCandidate(accountId, input.candidateId);
    if (!candidate) return { status: "not_found" };
    const doc = await loadBilingualDocument(this.#options.dataDir, input.workId, accountId);
    if (!doc) return { status: "invalid", issues: [{ path: "target", code: "invalid_target", message: "当前账号下找不到要采纳的作品。" }] };
    const planned = planCandidateAdoption(candidate, targetOf(doc), input.selection);
    if (!planned.ok) return { status: "invalid", issues: planned.issues };
    let expiresAtMs = now + ttl;
    let actionId = (this.#options.idFactory ?? (() => crypto.randomUUID()))();
    if (this.#options.ledger) {
      try {
        const grant = this.#options.ledger.issue({
          accountId, turnId: candidate.candidateId, action: "work.adopt_candidate", targetId: planned.plan.workId,
          parameterDigest: planned.plan.planDigest, expiresAt: expiresAtMs,
        });
        actionId = grant.grantId;
        expiresAtMs = grant.expiresAt;
      } catch {
        return { status: "unavailable" };
      }
    }
    if (typeof actionId !== "string" || !actionId || actionId.length > 128 || this.#pending.has(actionId)) return { status: "unavailable" };
    this.#pending.set(actionId, Object.freeze({
      accountId, candidateId: candidate.candidateId, selection: selectionOf(planned.plan), expiresAtMs, plan: planned.plan,
    }));
    return {
      status: "confirmation_required",
      confirmation: Object.freeze({ actionId, kind: "candidate.adopt", expiresAt: new Date(expiresAtMs).toISOString(), plan: planned.plan }),
    };
  }

  async confirm(actionId: string): Promise<AdoptionConfirmResult> {
    const pending = this.#pending.get(actionId);
    if (!pending) return { status: "conflict" };
    const now = (this.#options.now ?? Date.now)();
    if (!Number.isFinite(now) || now > pending.expiresAtMs) {
      this.#pending.delete(actionId);
      return { status: "conflict" };
    }
    const accountId = await this.#options.accountId();
    if (!accountId) return { status: "unavailable" };
    if (accountId !== pending.accountId) return { status: "conflict" };
    if (this.#options.ledger) {
      const decision = this.#options.ledger.consume({
        accountId, action: "work.adopt_candidate", targetId: pending.plan.workId, parameterDigest: pending.plan.planDigest,
      }, now);
      if (!decision.authorized) {
        this.#pending.delete(actionId);
        return { status: "conflict" };
      }
    }
    // Consume before any await/side effect: a failed or unknown save is never replayed as a fresh grant.
    this.#pending.delete(actionId);
    const saveDocument = this.#options.saveDocument ?? saveBilingualDocument;
    let inside: "conflict" | AdoptionConfirmResult = "conflict";
    try {
      inside = await withBilingualDocLock(this.#options.dataDir, accountId, pending.plan.workId, async (): Promise<AdoptionConfirmResult> => {
        const candidate: StructuredCandidateEnvelope | null = await this.#loadCandidate(accountId, pending.candidateId);
        if (!candidate) return { status: "conflict" };
        const doc = await loadBilingualDocument(this.#options.dataDir, pending.plan.workId, accountId);
        if (!doc) return { status: "conflict" };
        const replanned = planCandidateAdoption(candidate, targetOf(doc), pending.selection);
        if (!replanned.ok || replanned.plan.planDigest !== pending.plan.planDigest || replanned.plan.candidateId !== pending.candidateId) return { status: "conflict" };
        let next: BilingualDocument;
        try {
          next = applyCandidateAdoptionPlan(doc, replanned.plan, new Date(now));
        } catch {
          return { status: "conflict" };
        }
        try {
          await saveDocument(this.#options.dataDir, next, accountId);
        } catch {
          return { status: "indeterminate", message: "保存结果不确定；确认已消费，请先重新读取作品，不自动重试。" };
        }
        if (this.#options.audit) try {
          await this.#options.audit.append(accountId, { action: "adopted", candidateId: candidate.candidateId, workId: next.id, fromRevision: doc.xhs.revision, toRevision: next.xhs.revision, runtime: candidate.provenance.runtime, modelAlias: candidate.provenance.modelAlias, ...(candidate.provenance.usage ? { usage: candidate.provenance.usage } : {}), planDigest: replanned.plan.planDigest, at: new Date(now).toISOString() });
        } catch { return { status: "indeterminate", message: "作品已保存且文档来源已保留，但审计索引未确认；请核对审计，不自动重放。" }; }
        return { status: "adopted", workId: next.id, candidateId: candidate.candidateId, revision: next.xhs.revision, approval: "unapproved", planDigest: replanned.plan.planDigest };
      });
    } catch {
      return { status: "indeterminate", message: "无法完成保存核对；确认已消费，请先重新读取作品，不自动重试。" };
    }
    return inside;
  }

  async #loadCandidate(accountId: string, candidateId: string): Promise<StructuredCandidateEnvelope | null> {
    if (typeof candidateId !== "string" || !/^[a-f0-9]{64}$/.test(candidateId)) return null;
    return await this.#options.candidates.get(accountId, candidateId);
  }
}
