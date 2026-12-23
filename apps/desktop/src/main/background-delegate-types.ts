import { isDraftTarget, type DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import type { CheckpointEntry, StoryCheckpointStore, StorySource } from "./story-checkpoint.ts";

export const DELEGATES_STORAGE_KEY = "schedule/delegates.json";
export const DELEGATE_STEPS = ["research", "draft"] as const;
export type DelegateStep = (typeof DELEGATE_STEPS)[number];
export type DelegateStatus = "active" | "paused" | "revoked" | "completed" | "stopped";

const STATUSES: ReadonlySet<string> = new Set(["active", "paused", "revoked", "completed", "stopped"]);

export interface BackgroundDelegate {
  id: string;
  accountId: string | null;
  scheduleItemId?: string;
  draftId: string;
  platform: DraftTargetPlatform;
  status: DelegateStatus;
  candidateAlerts: boolean;
  createdAt: string;
  updatedAt: string;
  lastStep?: DelegateStep;
  lastError?: string;
  candidateTitle?: string;
  candidateSummary?: string;
  alertPending?: boolean;
  alertedAt?: string;
}

export interface DelegateHarnessObservation {
  status: string | null;
  steps: Array<{ id: string; title: string; status: string; attempts: number; unknown: boolean }>;
  unavailable?: string;
}

export interface CreateDelegateInput {
  draftId: string;
  platform: DraftTargetPlatform;
  candidateAlerts?: boolean;
  scheduleItemId?: string;
}

export interface DelegateStepContext {
  delegate: BackgroundDelegate;
  step: DelegateStep;
  signal: AbortSignal;
  prior: CheckpointEntry | undefined;
}

export interface DelegateStepResult {
  sources?: StorySource[];
  query?: string | null;
  notice?: string;
  context?: string;
  candidateTitle?: string;
  candidateSummary?: string;
}

export type DelegateRunner = ((context: DelegateStepContext) => Promise<DelegateStepResult | void>) & {
  /** Official DSH sessions can be aborted immediately; legacy runners settle in-flight paid steps first. */
  readonly abortOnPause?: boolean;
  /** Official DSH owns its child-process execution; skip the legacy capability wrapper. */
  readonly directExecution?: boolean;
};

export interface DelegateAlert {
  id: string;
  delegate: BackgroundDelegate;
  title: string;
  body: string;
}

export interface BackgroundDelegateServiceOptions {
  storage: StorageDriver;
  checkpoints: StoryCheckpointStore;
  accountId?: () => Promise<string | null>;
  runner: DelegateRunner;
  notify?: (alert: DelegateAlert) => void | Promise<void>;
  now?: () => Date;
  idFactory?: () => string;
  onError?: (error: unknown) => void;
  workerEntry?: string | null;
}

export function delegateCheckpointKey(
  delegate: Pick<BackgroundDelegate, "id" | "accountId">,
  step: DelegateStep,
): string {
  return `delegate:${delegate.accountId ?? "default"}:${delegate.id}:${step}`;
}

export function cloneDelegate(record: BackgroundDelegate): BackgroundDelegate {
  return { ...record };
}

export function parseDelegates(raw: unknown): BackgroundDelegate[] {
  if (raw === null || raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error("后台委托记录损坏，未继续读取。");
  const items: BackgroundDelegate[] = [];
  const ids = new Set<string>();
  for (const value of raw) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    const row = value as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || ids.has(row.id)) {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    if (typeof row.draftId !== "string" || !row.draftId.trim() || row.draftId.length > 120) {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    if (!isDraftTarget(row.platform)) throw new Error("后台委托记录损坏，未继续读取。");
    if (typeof row.status !== "string" || !STATUSES.has(row.status)) {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    if (row.accountId !== null && typeof row.accountId !== "string") {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    if (typeof row.createdAt !== "string" || typeof row.updatedAt !== "string") {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    if (typeof row.candidateAlerts !== "boolean") {
      throw new Error("后台委托记录损坏，未继续读取。");
    }
    ids.add(row.id);
    const record: BackgroundDelegate = {
      id: row.id,
      accountId: row.accountId,
      draftId: row.draftId,
      platform: row.platform,
      status: row.status as DelegateStatus,
      candidateAlerts: row.candidateAlerts,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
    if (typeof row.scheduleItemId === "string") record.scheduleItemId = row.scheduleItemId;
    if (row.lastStep === "research" || row.lastStep === "draft") record.lastStep = row.lastStep;
    if (typeof row.lastError === "string") record.lastError = row.lastError;
    if (typeof row.candidateTitle === "string") record.candidateTitle = row.candidateTitle;
    if (typeof row.candidateSummary === "string") record.candidateSummary = row.candidateSummary;
    if (typeof row.alertPending === "boolean") record.alertPending = row.alertPending;
    if (typeof row.alertedAt === "string") record.alertedAt = row.alertedAt;
    items.push(record);
  }
  return items;
}

export function stepPayload(step: DelegateStep, result: DelegateStepResult | void) {
  if (!result) return {};
  if (step === "research") {
    return {
      ...(result.sources !== undefined ? { sources: result.sources } : {}),
      ...(result.query !== undefined ? { query: result.query } : {}),
      ...(result.notice !== undefined ? { notice: result.notice } : {}),
      ...(result.context !== undefined ? { context: result.context } : {}),
    };
  }
  return {
    ...(result.candidateSummary !== undefined ? { notice: result.candidateSummary } : {}),
    ...(result.candidateTitle !== undefined ? { context: result.candidateTitle } : {}),
  };
}

export function applyResult(record: BackgroundDelegate, result: DelegateStepResult | void): void {
  if (!result) return;
  if (typeof result.candidateTitle === "string" && result.candidateTitle.trim()) {
    record.candidateTitle = result.candidateTitle.trim().slice(0, 120);
  }
  if (typeof result.candidateSummary === "string" && result.candidateSummary.trim()) {
    record.candidateSummary = result.candidateSummary.trim().slice(0, 4000);
  }
}

export class SerialLock {
  #chain: Promise<void> = Promise.resolve();

  async run<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.#chain;
    let release!: () => void;
    this.#chain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }
}
