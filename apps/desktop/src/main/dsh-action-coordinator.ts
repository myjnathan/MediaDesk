import { createHash, randomUUID } from "node:crypto";
import type { HostGrantLedger } from "../../../../packages/core/src/agent-host/grant-ledger.ts";
import type { DshActionKind, DshPendingConfirmation } from "../shared/dsh-chat.ts";

export interface DelegateActionView {
  readonly id: string;
  readonly draftId: string;
  readonly platform: string;
  readonly status: string;
  readonly detail?: string;
  readonly revision?: number;
  readonly digestText?: string;
}

type DelegateTransition = (id: string) => Promise<DelegateActionView | null>;
type ActionTransition = (id: string, params?: unknown) => Promise<DelegateActionView | null>;
type ActionKind = DshActionKind;

interface PendingAction extends DshPendingConfirmation {
  readonly accountId: string;
  readonly targetId: string;
  readonly digest: string;
  readonly expiresAtMs: number;
  readonly params?: Readonly<Record<string, unknown>>;
}

export type ConfirmationOutcome =
  | { readonly ok: true; readonly notice: string; readonly delegate: DelegateActionView }
  | { readonly ok: false; readonly code: string; readonly message: string };

interface CoordinatorOptions {
  readonly ledger: HostGrantLedger;
  readonly currentAccountId: () => Promise<string | null>;
  readonly findDelegate: (id: string) => Promise<DelegateActionView | null>;
  readonly pauseDelegate?: DelegateTransition;
  readonly resumeDelegate?: DelegateTransition;
  readonly revokeDelegate?: DelegateTransition;
  readonly createDelegate?: ActionTransition;
  readonly findSchedule?: (id: string) => Promise<DelegateActionView | null>;
  readonly cancelSchedule?: DelegateTransition;
  readonly prepareWorkReorder?: (input: Readonly<Record<string, unknown>>) => Promise<DelegateActionView | null>;
  readonly reorderWork?: ActionTransition;
  readonly prepareWorkApprove?: (input: Readonly<Record<string, unknown>>) => Promise<DelegateActionView | null>;
  readonly approveWork?: ActionTransition;
  readonly prepareWorkEdit?: (input: Readonly<Record<string, unknown>>) => Promise<DelegateActionView | null>;
  readonly editWork?: ActionTransition;
  readonly now?: () => number;
  readonly idFactory?: () => string;
  readonly ttlMs?: number;
}

interface ActionPolicy {
  readonly verb: string;
  readonly allowed: (status: string) => boolean;
  readonly summary: (target: DelegateActionView) => string;
  readonly notice: (target: DelegateActionView) => string;
  readonly resultStatus?: string;
  readonly transition: ActionTransition | undefined;
}

const ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function digestFor(action: ActionKind, accountId: string, targetId: string, params?: Readonly<Record<string, unknown>>): string {
  return createHash("sha256").update(JSON.stringify({ action, accountId, targetId, ...(params ? { params } : {}) })).digest("hex");
}

/**
 * Model requests can only create a pending proposal. Grant issue + consume
 * happen together inside confirm(), reached only by an explicit trusted UI action.
 */
export class DshActionCoordinator {
  readonly #ledger: HostGrantLedger;
  readonly #operations: CoordinatorOptions;
  readonly #currentAccountId: () => Promise<string | null>;
  readonly #find: (kind: ActionKind, id: string) => Promise<DelegateActionView | null>;
  readonly #policies: Readonly<Record<ActionKind, ActionPolicy>>;
  readonly #now: () => number;
  readonly #idFactory: () => string;
  readonly #ttlMs: number;
  #pending: PendingAction | null = null;
  #listener: ((confirmation: DshPendingConfirmation | null) => void) | null = null;

  constructor(options: CoordinatorOptions) {
    this.#ledger = options.ledger;
    this.#operations = options;
    this.#currentAccountId = options.currentAccountId;
    this.#find = options.findSchedule
      ? async (kind, id) => kind === "task.cancel" && options.findSchedule ? options.findSchedule(id) : options.findDelegate(id)
      : (_kind, id) => options.findDelegate(id);
    this.#now = options.now ?? Date.now;
    this.#idFactory = options.idFactory ?? randomUUID;
    this.#ttlMs = options.ttlMs ?? 5 * 60 * 1000;
    this.#policies = {
      "delegate.pause": {
        verb: "暂停", allowed: (status) => status === "active",
        summary: (target) => `平台 ${target.platform} · 当前状态 ${target.status} · 确认后停止继续执行；不会发布内容。`,
        notice: (target) => `已暂停后台委托「${target.draftId}」。下一轮读取会显示 paused。`,
        resultStatus: "paused",
        transition: options.pauseDelegate,
      },
      "delegate.create": {
        verb: "创建", allowed: (status) => status === "not_created",
        summary: (target) => `新建 ${target.platform} 后台委托草稿执行；确认后启动官方 DSH 并可能调用模型产生用量，不发布、不自动批准。`,
        notice: (target) => `已创建并启动后台委托「${target.draftId}」。下一轮读取会显示 active 或实际完成状态。`,
        resultStatus: "active",
        transition: options.createDelegate,
      },
      "delegate.resume": {
        verb: "恢复", allowed: (status) => status === "paused" || status === "stopped",
        summary: (target) => `平台 ${target.platform} · 当前状态 ${target.status} · 确认后可能继续调用模型并产生用量；不会发布内容。`,
        notice: (target) => `已恢复后台委托「${target.draftId}」。下一轮读取会显示 active。`,
        resultStatus: "active",
        transition: options.resumeDelegate,
      },
      "delegate.revoke": {
        verb: "撤销", allowed: (status) => status === "active" || status === "paused" || status === "stopped",
        summary: (target) => `平台 ${target.platform} · 当前状态 ${target.status} · 撤销后停止且不可恢复；不会删除作品或发布内容。`,
        notice: (target) => `已撤销后台委托「${target.draftId}」。下一轮读取会显示 revoked。`,
        resultStatus: "revoked",
        transition: options.revokeDelegate,
      },
      "task.cancel": {
        verb: "取消任务", allowed: (status) => status !== "completed" && status !== "cancelled",
        summary: (target) => `排期 ${target.platform} · 当前状态 ${target.status} · 取消后从排期移除，不删除作品、不影响已生成草稿、不发布内容。`,
        notice: (target) => `已取消排期「${target.draftId}」。下一轮读取不会再返回该排期。`,
        resultStatus: "cancelled",
        transition: options.cancelSchedule,
      },
      "work.reorder": {
        verb: "重排", allowed: () => true,
        summary: (target) => target.detail ?? "",
        notice: (target) => `已重排作品「${target.draftId}」的卡片顺序。下一轮读取会显示新顺序。`,
        transition: options.reorderWork,
      },
      "work.approve": {
        verb: "批准", allowed: () => true,
        summary: (target) => target.detail ?? "",
        notice: (target) => `已批准作品「${target.draftId}」的 ${target.platform} 版本 r${target.revision ?? "?"}。下一轮读取会显示 approved；未发布到任何平台。`,
        resultStatus: "approved",
        transition: options.approveWork,
      },
      "work.edit": {
        verb: "修改", allowed: () => true,
        summary: (target) => target.detail ?? "",
        notice: (target) => `已修改作品「${target.draftId}」内容，版本 r${target.revision ?? "?"}，批准已重置为未批准；未发布。`,
        resultStatus: "edited",
        transition: options.editWork,
      },
    };
  }

  setListener(listener: ((confirmation: DshPendingConfirmation | null) => void) | null): void { this.#listener = listener; }

  confirmation(): DshPendingConfirmation | null {
    const pending = this.#livePending();
    return pending ? this.#publicView(pending) : null;
  }

  proposeDelegatePause(input: unknown): Promise<Record<string, unknown>> { return this.#propose("delegate.pause", input); }
  proposeDelegateResume(input: unknown): Promise<Record<string, unknown>> { return this.#propose("delegate.resume", input); }
  proposeDelegateRevoke(input: unknown): Promise<Record<string, unknown>> { return this.#propose("delegate.revoke", input); }
  async proposeDelegateCreate(input: unknown): Promise<Record<string, unknown>> {
    if (!isRecord(input) || typeof input.draftId !== "string" || !input.draftId || input.draftId.length > 120
      || input.draftId.trim() !== input.draftId || input.draftId.split("").some((character) => character.charCodeAt(0) < 32)
      || (input.platform !== "xiaohongshu" && input.platform !== "x")) return { status: "invalid_request" };
    const policy = this.#policies["delegate.create"];
    if (!policy.transition) return { status: "unavailable" };
    const accountId = await this.#currentAccountId();
    if (!accountId) return { status: "unavailable" };
    const existing = this.#livePending();
    if (existing) {
      if (existing.accountId !== accountId) return { status: "confirmation_pending" };
      return { ...this.#publicView(existing), status: "confirmation_required" };
    }
    const params = Object.freeze({ draftId: input.draftId, platform: input.platform });
    const targetId = `delegate-new:${createHash("sha256").update(JSON.stringify([accountId, params.draftId, params.platform])).digest("hex")}`;
    const target: DelegateActionView = { id: targetId, draftId: params.draftId, platform: params.platform, status: "not_created" };
    const now = this.#now();
    const expiresAtMs = now + this.#ttlMs;
    const pending: PendingAction = Object.freeze({
      actionId: this.#idFactory(), kind: "delegate.create", accountId, targetId, params, expiresAtMs,
      digest: digestFor("delegate.create", accountId, targetId, params), expiresAt: new Date(expiresAtMs).toISOString(),
      title: `创建后台委托「${target.draftId}」`, summary: policy.summary(target),
    });
    this.#pending = pending;
    this.#emit();
    return { status: "confirmation_required", ...this.#publicView(pending) };
  }
  proposeTaskCancel(input: unknown): Promise<Record<string, unknown>> { return this.#propose("task.cancel", input); }
  async proposeWorkReorder(input: unknown): Promise<Record<string, unknown>> {
    if (!isRecord(input) || typeof input.workId !== "string" || !ID_PATTERN.test(input.workId)
      || typeof input.cardId !== "string" || !ID_PATTERN.test(input.cardId)
      || (input.edition !== "xhs" && input.edition !== "x") || typeof input.delta !== "number"
      || !Number.isInteger(input.delta) || input.delta === 0 || Math.abs(input.delta) > 10) return { status: "invalid_request" };
    const policy = this.#policies["work.reorder"];
    if (!policy.transition || !this.#operations.prepareWorkReorder) return { status: "unavailable" };
    const accountId = await this.#currentAccountId();
    if (!accountId) return { status: "unavailable" };
    const existing = this.#livePending();
    if (existing) {
      if (existing.accountId !== accountId) return { status: "confirmation_pending" };
      return { ...this.#publicView(existing), status: "confirmation_required" };
    }
    const requested = { edition: input.edition, cardId: input.cardId, delta: input.delta };
    const target = await this.#operations.prepareWorkReorder({ workId: input.workId, ...requested });
    if (!target) return { status: "not_applicable" };
    const params = Object.freeze({ ...requested, expectedRevision: target.revision ?? 0 });
    const now = this.#now();
    const expiresAtMs = now + this.#ttlMs;
    const pending: PendingAction = Object.freeze({
      actionId: this.#idFactory(), kind: "work.reorder", accountId, targetId: target.id, params,
      digest: digestFor("work.reorder", accountId, target.id, params), expiresAtMs,
      title: `重排作品「${target.draftId}」卡片顺序`, summary: target.detail ?? "", expiresAt: new Date(expiresAtMs).toISOString(),
    });
    this.#pending = pending;
    this.#emit();
    return { status: "confirmation_required", ...this.#publicView(pending) };
  }
  async proposeWorkApprove(input: unknown): Promise<Record<string, unknown>> {
    if (!isRecord(input) || typeof input.workId !== "string" || !ID_PATTERN.test(input.workId)
      || (input.edition !== "xhs" && input.edition !== "x") || typeof input.revision !== "number"
      || !Number.isInteger(input.revision) || input.revision < 1) return { status: "invalid_request" };
    const policy = this.#policies["work.approve"];
    if (!policy.transition || !this.#operations.prepareWorkApprove) return { status: "unavailable" };
    const accountId = await this.#currentAccountId();
    if (!accountId) return { status: "unavailable" };
    const existing = this.#livePending();
    if (existing) {
      if (existing.accountId !== accountId) return { status: "confirmation_pending" };
      return { ...this.#publicView(existing), status: "confirmation_required" };
    }
    const requested = { edition: input.edition, revision: input.revision };
    const target = await this.#operations.prepareWorkApprove({ workId: input.workId, ...requested });
    if (!target) return { status: "not_applicable" };
    const params = Object.freeze({ ...requested, expectedRevision: target.revision ?? 0 });
    const now = this.#now();
    const expiresAtMs = now + this.#ttlMs;
    const pending: PendingAction = Object.freeze({
      actionId: this.#idFactory(), kind: "work.approve", accountId, targetId: target.id, params, expiresAtMs,
      digest: digestFor("work.approve", accountId, target.id, params), expiresAt: new Date(expiresAtMs).toISOString(),
      title: `批准作品「${target.draftId}」${target.platform} 版本 r${target.revision ?? "?"}`, summary: target.detail ?? "",
    });
    this.#pending = pending;
    this.#emit();
    return { status: "confirmation_required", ...this.#publicView(pending) };
  }
  async proposeWorkEdit(input: unknown): Promise<Record<string, unknown>> {
    const field = isRecord(input) && (input.field === "deckTitle" || input.field === "tags" || input.field === "delegateDraft" || input.field === "caption" || input.field === "cardTitle") ? input.field : "body";
    const value = isRecord(input) ? (field === "deckTitle" || field === "cardTitle" ? input.title : field === "delegateDraft" ? input.delegateId : field === "tags" ? input.tags : field === "caption" ? input.caption : input.text) : null;
    const clean = typeof value === "string" && value.trim() === value && value.length <= (field === "deckTitle" ? 40 : field === "cardTitle" ? 80 : 300) && !value.split("").some((character) => character.charCodeAt(0) < 32) && (field !== "body" || value.replace(/\s/g, "").length <= 180);
    const cleanSource = field === "delegateDraft" && typeof value === "string" && ID_PATTERN.test(value);
    const cleanTags = field === "tags" && Array.isArray(value) && value.length >= 1 && value.length <= 8 && value.every((tag) => typeof tag === "string" && tag.length > 0 && tag.length <= 24 && tag.trim() === tag && !tag.startsWith("#") && !tag.split("").some((character) => character.charCodeAt(0) < 32));
    if (!isRecord(input) || typeof input.workId !== "string" || !ID_PATTERN.test(input.workId) || input.edition !== "xhs"
      || typeof input.revision !== "number" || !Number.isInteger(input.revision) || input.revision < 1 || ((field === "caption" || field === "cardTitle") && (typeof input.cardId !== "string" || !ID_PATTERN.test(input.cardId)))
      || (field === "delegateDraft" ? !cleanSource : field === "tags" ? !cleanTags : !clean)) return { status: "invalid_request" };
    const policy = this.#policies["work.edit"];
    if (!policy.transition || !this.#operations.prepareWorkEdit) return { status: "unavailable" };
    const accountId = await this.#currentAccountId();
    if (!accountId) return { status: "unavailable" };
    const existing = this.#livePending();
    if (existing) return existing.accountId !== accountId ? { status: "confirmation_pending" } : { ...this.#publicView(existing), status: "confirmation_required" };
    const valueKey = (field === "deckTitle" || field === "cardTitle") ? "title" : field === "tags" ? "tags" : field === "delegateDraft" ? "delegateId" : field === "caption" ? "caption" : "text";
    const target = await this.#operations.prepareWorkEdit({ workId: input.workId, revision: input.revision, field, [valueKey]: value, ...((field === "caption" || field === "cardTitle") ? { cardId: input.cardId } : {}) });
    if (!target) return { status: "not_applicable" };
    const params = Object.freeze({ edition: "xhs", field, revision: input.revision, [valueKey]: value, expectedRevision: target.revision ?? 0, ...((field === "caption" || field === "cardTitle") ? { cardId: input.cardId } : {}),
      ...(field === "delegateDraft" ? { sourceSummary: target.digestText ?? null } : {}) });
    const now = this.#now();
    const expiresAtMs = now + this.#ttlMs;
    const pending: PendingAction = Object.freeze({
      actionId: this.#idFactory(), kind: "work.edit", accountId, targetId: target.id, params, expiresAtMs,
      digest: digestFor("work.edit", accountId, target.id, params), expiresAt: new Date(expiresAtMs).toISOString(),
      title: field === "delegateDraft" ? `写入后台候选到作品「${target.draftId}」正文` : `修改作品「${target.draftId}」${field === "deckTitle" ? "标题" : field === "tags" ? "话题标签" : field === "caption" ? "卡片文案" : field === "cardTitle" ? "卡片标题" : "正文"}`, summary: target.detail ?? "",
    });
    this.#pending = pending;
    this.#emit();
    return { status: "confirmation_required", ...this.#publicView(pending) };
  }

  async confirm(actionId: string): Promise<ConfirmationOutcome> {
    const pending = this.#livePending();
    if (!pending || pending.actionId !== actionId) return { ok: false, code: "CONFIRMATION_NOT_AVAILABLE", message: "确认已失效，请重新发起。" };
    const policy = this.#policies[pending.kind];
    const accountId = await this.#currentAccountId();
    if (accountId !== pending.accountId) {
      this.#clear();
      return { ok: false, code: "CONFIRMATION_ACCOUNT_CHANGED", message: "创作账号已切换，请重新发起。" };
    }
    const now = this.#now();
    let grantId: string;
    try {
      const grant = this.#ledger.issue({
        accountId: pending.accountId, turnId: `dsh-confirm:${pending.actionId}`, action: pending.kind,
        targetId: pending.targetId, parameterDigest: pending.digest, expiresAt: Math.min(pending.expiresAtMs, now + 30_000),
      });
      grantId = grant.grantId;
    } catch {
      this.#clear();
      return { ok: false, code: "CONFIRMATION_EXPIRED", message: "确认已过期，请重新发起。" };
    }
    const decision = this.#ledger.consume({
      accountId: pending.accountId, action: pending.kind, targetId: pending.targetId, parameterDigest: pending.digest,
    }, now);
    if (!decision.authorized || decision.grantId !== grantId) {
      this.#clear();
      return { ok: false, code: "HOST_GRANT_DENIED", message: "本次授权已失效，未更改委托。" };
    }
    // The grant is consumed. Clear before any asynchronous side effect so a
    // second click cannot trigger a second write or reuse this proposal.
    this.#clear();
    try {
      const updated = policy.transition ? await policy.transition(pending.targetId, pending.params) : null;
      if (!updated || (policy.resultStatus !== undefined && updated.status !== policy.resultStatus)) {
        return { ok: false, code: "ACTION_NOT_APPLIED", message: "目标状态已变化，未确认该操作生效；请先读取实际状态。" };
      }
      return {
        ok: true, notice: policy.notice(updated),
        delegate: { id: updated.id, draftId: updated.draftId, platform: updated.platform, status: updated.status },
      };
    } catch {
      return { ok: false, code: "ACTION_NOT_APPLIED", message: "授权已使用，但操作结果未确认；请先读取委托状态。" };
    }
  }

  dismiss(actionId: string): boolean {
    const pending = this.#livePending();
    if (!pending || pending.actionId !== actionId) return false;
    this.#clear();
    return true;
  }

  revokeAll(): void {
    if (this.#pending) this.#clear();
  }

  async #propose(kind: ActionKind, input: unknown): Promise<Record<string, unknown>> {
    if (!isRecord(input) || typeof input.id !== "string" || !ID_PATTERN.test(input.id)) return { status: "invalid_request" };
    const policy = this.#policies[kind];
    if (!policy.transition) return { status: "unavailable" };
    const accountId = await this.#currentAccountId();
    if (!accountId) return { status: "unavailable" };
    const existing = this.#livePending();
    if (existing) {
      if (existing.accountId !== accountId) return { status: "confirmation_pending" };
      return { ...this.#publicView(existing), status: "confirmation_required" };
    }
    const target = await this.#find(kind, input.id);
    if (!target) return { status: "not_found" };
    if (!policy.allowed(target.status)) return { status: "not_applicable", currentStatus: target.status };
    const now = this.#now();
    const expiresAtMs = now + this.#ttlMs;
    const pending: PendingAction = Object.freeze({
      actionId: this.#idFactory(), kind, accountId, targetId: target.id, digest: digestFor(kind, accountId, target.id), expiresAtMs,
      title: kind === "task.cancel" ? `${policy.verb}「${target.draftId}」` : `${policy.verb}后台委托「${target.draftId}」`, summary: policy.summary(target),
      expiresAt: new Date(expiresAtMs).toISOString(),
    });
    this.#pending = pending;
    this.#emit();
    return { status: "confirmation_required", ...this.#publicView(pending) };
  }

  #livePending(): PendingAction | null {
    const pending = this.#pending;
    if (pending && this.#now() >= pending.expiresAtMs) {
      this.#clear();
      return null;
    }
    return pending;
  }

  #clear(): void {
    if (!this.#pending) return;
    this.#pending = null;
    this.#emit();
  }

  #publicView(pending: PendingAction): DshPendingConfirmation {
    return { actionId: pending.actionId, kind: pending.kind, title: pending.title, summary: pending.summary, expiresAt: pending.expiresAt };
  }

  #emit(): void { this.#listener?.(this.#pending ? this.#publicView(this.#pending) : null); }
}
