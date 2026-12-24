import { createHash } from "node:crypto";
import type { HostGrantLedger } from "../../../../packages/core/src/agent-host/grant-ledger.ts";
import type { StructuredCandidateEnvelope } from "./structured-candidate.ts";
import type { StructuredCandidateStore } from "./structured-candidate-store.ts";
import type { StructuredCandidateAuditStore } from "./structured-candidate-audit-store.ts";
import { createDraftDocumentFromCandidate } from "./structured-candidate-draft.ts";
import { loadBilingualDocument, saveBilingualDocument, withBilingualDocLock } from "./bilingual-store.ts";

export interface CandidateCreateServiceOptions {
  readonly dataDir: string;
  readonly candidates: Pick<StructuredCandidateStore, "get">;
  readonly audit?: StructuredCandidateAuditStore;
  readonly accountId: () => Promise<string | null>;
  readonly ledger: HostGrantLedger;
  readonly now?: () => number;
  readonly saveDocument?: (dataDir: string, doc: ReturnType<typeof createDraftDocumentFromCandidate>, accountId: string | null) => Promise<void>;
}
export interface CandidateCreateConfirmation {
  readonly actionId: string; readonly kind: "candidate.create"; readonly candidateId: string; readonly workId: string; readonly sourceDigest: string; readonly expiresAt: string;
}
export type CandidateCreatePrepare = { readonly status: "confirmation_required"; readonly confirmation: CandidateCreateConfirmation } | { readonly status: "not_found" | "unavailable" | "conflict" };
export type CandidateCreateConfirm = { readonly status: "created" | "existing"; readonly workId: string; readonly revision: number; readonly approval: "unapproved" } | { readonly status: "conflict" | "unavailable" } | { readonly status: "indeterminate"; readonly message: string };

/** Deterministic per candidate and account, in the existing 13-digit-6hex work ID format. */
export function deterministicCandidateWorkId(envelope: StructuredCandidateEnvelope): string {
  const bytes = createHash("sha256").update(`mediadesk-candidate-work/v1\n${envelope.accountId}\n${envelope.candidateId}`, "utf8").digest();
  const number = bytes.readUIntBE(0, 6) % 10_000_000_000_000;
  return `${String(number).padStart(13, "0")}-${bytes.subarray(6, 9).toString("hex")}`;
}

interface PendingCreate { readonly accountId: string; readonly candidateId: string; readonly workId: string; readonly digest: string; readonly expiresAtMs: number }

/** Trusted-host creation grant consumer. New documents are identifiable and never overwritten by a different candidate. */
export class StructuredCandidateCreateService {
  readonly #options: CandidateCreateServiceOptions;
  readonly #pending = new Map<string, PendingCreate>();
  constructor(options: CandidateCreateServiceOptions) { this.#options = options; }

  async prepare(candidateId: string): Promise<CandidateCreatePrepare> {
    const now = (this.#options.now ?? Date.now)();
    const accountId = await this.#options.accountId();
    if (!accountId) return { status: "unavailable" };
    const candidate = /^[a-f0-9]{64}$/.test(candidateId) ? await this.#options.candidates.get(accountId, candidateId) : null;
    if (!candidate) return { status: "not_found" };
    const workId = deterministicCandidateWorkId(candidate);
    const digest = createHash("sha256").update(`mediadesk-create/v1\n${accountId}\n${candidate.candidateId}\n${candidate.sourceDigest}\n${workId}`, "utf8").digest("hex");
    try {
      const grant = this.#options.ledger.issue({ accountId, turnId: candidate.candidateId, action: "work.create_from_candidate", targetId: workId, parameterDigest: digest, expiresAt: now + 5 * 60_000 });
      const pending: PendingCreate = Object.freeze({ accountId, candidateId: candidate.candidateId, workId, digest, expiresAtMs: grant.expiresAt });
      this.#pending.set(grant.grantId, pending);
      return { status: "confirmation_required", confirmation: Object.freeze({ actionId: grant.grantId, kind: "candidate.create", candidateId: candidate.candidateId, workId, sourceDigest: candidate.sourceDigest, expiresAt: new Date(grant.expiresAt).toISOString() }) };
    } catch { return { status: "unavailable" }; }
  }

  async confirm(actionId: string): Promise<CandidateCreateConfirm> {
    const pending = this.#pending.get(actionId);
    if (!pending) return { status: "conflict" };
    const now = (this.#options.now ?? Date.now)();
    const accountId = await this.#options.accountId();
    if (!accountId || accountId !== pending.accountId) return { status: accountId ? "conflict" : "unavailable" };
    const decision = this.#options.ledger.consume({ accountId, action: "work.create_from_candidate", targetId: pending.workId, parameterDigest: pending.digest }, now);
    if (!decision.authorized) { this.#pending.delete(actionId); return { status: "conflict" }; }
    this.#pending.delete(actionId);
    const saveDocument = this.#options.saveDocument ?? saveBilingualDocument;
    try {
      return await withBilingualDocLock(this.#options.dataDir, accountId, pending.workId, async (): Promise<CandidateCreateConfirm> => {
        const existing = await loadBilingualDocument(this.#options.dataDir, pending.workId, accountId);
        if (existing) {
          if (!existing.notice.includes(`候选 ${pending.candidateId}；`) || existing.xhs.approval !== "unapproved") return { status: "conflict" };
          if (this.#options.audit) try {
            const candidate = await this.#options.candidates.get(accountId, pending.candidateId);
            if (!candidate) return { status: "conflict" };
            await this.#options.audit.append(accountId, { action: "created", candidateId: candidate.candidateId, workId: existing.id, fromRevision: 0, toRevision: 1, runtime: candidate.provenance.runtime, modelAlias: candidate.provenance.modelAlias, ...(candidate.provenance.usage ? { usage: candidate.provenance.usage } : {}), at: new Date(now).toISOString() });
          } catch { return { status: "indeterminate", message: "新建作品已存在且文档来源已保留，但审计索引未确认；请核对审计，不自动重建。" }; }
          return { status: "existing", workId: existing.id, revision: existing.xhs.revision, approval: existing.xhs.approval };
        }
        const candidate: StructuredCandidateEnvelope | null = await this.#options.candidates.get(accountId, pending.candidateId);
        if (!candidate) return { status: "conflict" };
        const draft = { ...createDraftDocumentFromCandidate(candidate, new Date(now)), id: pending.workId };
        if (draft.xhs.approval !== "unapproved" || draft.xhs.revision !== 1) return { status: "conflict" };
        try { await saveDocument(this.#options.dataDir, draft, accountId); }
        catch { return { status: "indeterminate", message: "新建保存结果不确定；确认已消费，请刷新作品列表，不自动重试。" }; }
        if (this.#options.audit) try {
          await this.#options.audit.append(accountId, { action: "created", candidateId: candidate.candidateId, workId: draft.id, fromRevision: 0, toRevision: 1, runtime: candidate.provenance.runtime, modelAlias: candidate.provenance.modelAlias, ...(candidate.provenance.usage ? { usage: candidate.provenance.usage } : {}), at: new Date(now).toISOString() });
        } catch { return { status: "indeterminate", message: "作品已保存且文档来源已保留，但审计索引未确认；请核对审计，不自动重建。" }; }
        return { status: "created", workId: draft.id, revision: 1, approval: "unapproved" };
      });
    } catch { return { status: "indeterminate", message: "无法完成新建保存核对；确认已消费，请刷新作品列表，不自动重试。" }; }
  }
}
