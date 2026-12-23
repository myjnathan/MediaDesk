import { createHash, randomUUID } from "node:crypto";
import {
  CHECKPOINT_STORAGE_KEY,
  isSyncCheckpointStorage,
  loadSyncJson,
  saveSyncJson,
  type SyncCheckpointStorage,
} from "../../../../packages/core/src/storage/checkpoint-store.ts";

export type StorySource = { title: string; snippet: string; url: string; date?: string };
export type PlanStatus = "pending" | "active" | "done" | "failed";
export type PlanStep = { id: string; label: string; status: PlanStatus; detail?: "reused" | "skipped" };
export type StoryPlan = {
  intent: "public" | "local" | "offline";
  searchNeed: string;
  query: string | null;
  constraints: string[];
  steps: PlanStep[];
};
export type OperationStatus = "pending" | "unknown" | "cancelled" | "done";
export type CheckpointOperation = { key: string; opId: string; revision: number; runId: string };
export type CheckpointPayload = { sources?: StorySource[]; query?: string | null; notice?: string; context?: string };
export type CheckpointEntry = {
  key: string;
  runId?: string;
  opId: string;
  status: OperationStatus;
  sources?: StorySource[];
  query?: string | null;
  notice?: string;
  context?: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  at: number;
  lastCallStatus?: "unknown";
};
type CheckpointSnapshot = { version: 1; nextRevision: number; entries: CheckpointEntry[] };
const CHECKPOINT_TTL_MS = 15 * 60 * 1000;
const MAX_CHECKPOINT_ENTRIES = 32;
const OPERATION_STATUSES = new Set<string>(["pending", "unknown", "cancelled", "done"]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseCheckpointSnapshot(raw: unknown): CheckpointSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  if (source.version !== 1 || !Array.isArray(source.entries)) return null;
  const entries: CheckpointEntry[] = [];
  let maxRevision = 0;
  for (const value of source.entries) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const row = value as Record<string, unknown>;
    if (typeof row.key !== "string" || !row.key || typeof row.opId !== "string" || !row.opId) continue;
    if (typeof row.status !== "string" || !OPERATION_STATUSES.has(row.status)) continue;
    if (!isFiniteNumber(row.revision) || !isFiniteNumber(row.createdAt) ||
      !isFiniteNumber(row.updatedAt) || !isFiniteNumber(row.at)) continue;
    const entry: CheckpointEntry = {
      key: row.key, opId: row.opId, status: row.status as OperationStatus,
      revision: row.revision, createdAt: row.createdAt, updatedAt: row.updatedAt, at: row.at,
    };
    if (typeof row.runId === "string" && row.runId) entry.runId = row.runId;
    if (Array.isArray(row.sources)) {
      const sources = sanitizeSources(row.sources);
      if (sources.length) entry.sources = sources;
    }
    if (row.query === null || typeof row.query === "string") entry.query = row.query;
    if (typeof row.notice === "string") entry.notice = row.notice.slice(0, 12000);
    if (typeof row.context === "string") entry.context = row.context.slice(0, 4000);
    if (entry.status === "unknown") entry.lastCallStatus = "unknown";
    maxRevision = Math.max(maxRevision, entry.revision);
    entries.push(entry);
  }
  const declared = isFiniteNumber(source.nextRevision) ? source.nextRevision : 0;
  return { version: 1, nextRevision: Math.max(declared, maxRevision), entries };
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

function attachmentFingerprint(attachment: unknown): string {
  if (attachment && typeof attachment === "object") {
    const item = attachment as Record<string, unknown>;
    if (typeof item.localText === "string") return "local:" + hash(item.localText);
    if (typeof item.serverId === "string" || typeof item.documentId === "string") {
      return "mcp:" + hash(String(item.serverId ?? "") + "\0" + String(item.documentId ?? ""));
    }
  }
  return "none";
}

export function storyFingerprint(goal: string, attachment: unknown, accountId: string | null = null): string {
  const normalized = goal.trim().replace(/\s+/gu, " ");
  return hash(normalized + "\0" + attachmentFingerprint(attachment) + "\0acct:" + (accountId ?? ""));
}

function sanitizeSources(input: unknown): StorySource[] {
  if (!Array.isArray(input)) return [];
  const rows: StorySource[] = [];
  for (const value of input) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    if (typeof row.title !== "string" || typeof row.snippet !== "string" || typeof row.url !== "string") continue;
    if (row.url.length > 1000 || !URL.canParse(row.url)) continue;
    const url = new URL(row.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
    rows.push({
      title: row.title.slice(0, 100), snippet: row.snippet.slice(0, 340), url: row.url,
      ...(typeof row.date === "string" && row.date ? { date: row.date.slice(0, 20) } : {}),
    });
    if (rows.length === 5) break;
  }
  return rows;
}

export function createStoryPlan(input: {
  intent: StoryPlan["intent"]; searchNeed: string; attachment: "none" | "local" | "mcp";
}): StoryPlan {
  const skipSearch = input.searchNeed === "none";
  return {
    intent: input.intent,
    searchNeed: input.searchNeed,
    query: null,
    constraints: [
      "四页图文，标题与配文独立成句",
      skipSearch ? "不发起外部检索" : "只使用可核对日期的公开来源",
      input.attachment === "none" ? "无附件" : input.attachment === "local" ? "仅本机选定文本" : "仅授权文档",
    ],
    steps: [
      { id: "plan", label: "确认创作约束", status: "done" },
      { id: "search", label: skipSearch ? "确认无需联网检索" : "检索并核对公开资料",
        status: skipSearch ? "done" : "pending", ...(skipSearch ? { detail: "skipped" as const } : {}) },
      { id: "compose", label: "撰写正文与四页画面", status: "pending" },
      { id: "verify", label: "核对画面与来源", status: "pending" },
    ],
  };
}

export function updatePlanStep(plan: StoryPlan | undefined, id: string, status: PlanStatus, detail?: "reused" | "skipped"): void {
  const step = plan?.steps.find(item => item.id === id);
  if (!step) return;
  step.status = status;
  if (detail) step.detail = detail;
}

export function stepProgress(plan: StoryPlan | undefined, phase: string): string {
  if (!plan) return phase;
  const active = plan.steps.findIndex(step => step.status === "active");
  const completed = plan.steps.filter(step => step.status === "done").length;
  const index = active >= 0 ? active + 1 : Math.min(completed + 1, plan.steps.length);
  return phase ? "步骤 " + index + "/" + plan.steps.length + " · " + phase : phase;
}

export function planSnapshot(plan: StoryPlan | undefined): StoryPlan | undefined {
  if (!plan) return undefined;
  return {
    intent: plan.intent,
    searchNeed: plan.searchNeed,
    query: plan.query,
    constraints: [...plan.constraints],
    steps: plan.steps.map(step => ({ ...step })),
  };
}

export class StoryCheckpointStore {
  entries = new Map<string, CheckpointEntry>();
  now: () => number;
  #storage: SyncCheckpointStorage | undefined;
  #nextRevision = 0;
  #opCounter = 0;

  constructor(now: () => number = Date.now, storage?: unknown) {
    this.now = now;
    if (isSyncCheckpointStorage(storage)) {
      this.#storage = storage;
      this.#load();
    }
  }

  #opId(): string {
    this.#opCounter++;
    return `${this.now().toString(36)}-${this.#opCounter.toString(36)}`;
  }

  #persist(): void {
    if (!this.#storage) return;
    void saveSyncJson(this.#storage, CHECKPOINT_STORAGE_KEY, {
      version: 1,
      nextRevision: this.#nextRevision,
      entries: [...this.entries.values()],
    } satisfies CheckpointSnapshot);
  }

  #load(): void {
    if (!this.#storage) return;
    const snapshot = parseCheckpointSnapshot(loadSyncJson(this.#storage, CHECKPOINT_STORAGE_KEY));
    if (!snapshot) return;
    this.#nextRevision = snapshot.nextRevision;
    for (const entry of snapshot.entries) this.entries.set(entry.key, entry);
  }

  fresh(key: string): CheckpointEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at > CHECKPOINT_TTL_MS) {
      if (entry.status === "unknown" || entry.status === "pending") return entry;
      this.entries.delete(key);
      this.#persist();
      return undefined;
    }
    return entry;
  }

  peek(key: string): CheckpointEntry | undefined {
    const entry = this.fresh(key);
    if (!entry) return undefined;
    return {
      ...entry,
      ...(entry.sources ? { sources: entry.sources.map(source => ({ ...source })) } : {}),
    };
  }

  peekWithoutExpiry(key: string): CheckpointEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    return {
      ...entry,
      ...(entry.sources ? { sources: entry.sources.map(source => ({ ...source })) } : {}),
    };
  }

  beginOperation(key: string, data: CheckpointPayload = {}): CheckpointOperation {
    const now = this.now();
    const existing = this.fresh(key);
    const revision = ++this.#nextRevision;
    const opId = this.#opId();
    const runId = existing?.runId ?? randomUUID();
    const sources = data.sources !== undefined ? sanitizeSources(data.sources) :
      existing?.sources ? existing.sources.map(source => ({ ...source })) : undefined;
    const entry: CheckpointEntry = {
      key, runId, opId, status: "pending", revision, createdAt: existing?.createdAt ?? now, updatedAt: now, at: now,
      ...(sources ? { sources } : {}),
      ...(data.query !== undefined ? { query: data.query } : existing?.query !== undefined ? { query: existing.query } : {}),
      ...(data.notice !== undefined ? { notice: data.notice.slice(0, 12000) } : existing?.notice !== undefined ? { notice: existing.notice } : {}),
      ...(data.context !== undefined ? { context: data.context.slice(0, 4000) } : existing?.context !== undefined ? { context: existing.context } : {}),
    };
    this.entries.set(key, entry);
    this.#prune();
    this.#persist();
    return { key, opId, revision, runId };
  }

  saveSources(key: string, data: { sources: StorySource[]; query: string | null; notice: string; context: string }): void {
    const now = this.now();
    const existing = this.fresh(key);
    const sources = sanitizeSources(data.sources);
    if (existing) {
      existing.runId ??= randomUUID();
      existing.sources = sources;
      existing.query = data.query;
      existing.notice = data.notice.slice(0, 12000);
      existing.context = data.context.slice(0, 4000);
      existing.updatedAt = now;
      existing.at = now;
    } else {
      const revision = ++this.#nextRevision;
      this.entries.set(key, {
        key, runId: randomUUID(), opId: this.#opId(), status: "done", sources, query: data.query,
        notice: data.notice.slice(0, 12000), context: data.context.slice(0, 4000),
        revision, createdAt: now, updatedAt: now, at: now,
      });
    }
    this.#prune();
    this.#persist();
  }

  resolveOperation(
    key: string,
    operation: Pick<CheckpointOperation, "opId" | "revision">,
    payload?: CheckpointPayload,
  ): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (entry.status === "cancelled" || entry.revision !== operation.revision || entry.opId !== operation.opId) return false;
    const now = this.now();
    if (payload) {
      if (payload.sources !== undefined) entry.sources = sanitizeSources(payload.sources);
      if (payload.query !== undefined) entry.query = payload.query;
      if (payload.notice !== undefined) entry.notice = payload.notice.slice(0, 12000);
      if (payload.context !== undefined) entry.context = payload.context.slice(0, 4000);
    }
    entry.status = "done";
    delete entry.lastCallStatus;
    entry.updatedAt = now;
    entry.at = now;
    this.#prune();
    this.#persist();
    return true;
  }

  cancelOperation(key: string, opId?: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (opId !== undefined && entry.opId !== opId) return false;
    if (entry.status === "done") return false;
    if (entry.status === "cancelled") return true;
    entry.status = "cancelled";
    delete entry.lastCallStatus;
    entry.updatedAt = this.now();
    entry.at = this.now();
    this.#persist();
    return true;
  }

  recordManualEdit(key: string): number {
    const now = this.now();
    const revision = ++this.#nextRevision;
    const entry = this.entries.get(key);
    if (entry) {
      entry.revision = revision;
      entry.updatedAt = now;
    }
    this.#persist();
    return revision;
  }

  markUnknown(key: string, operation?: Pick<CheckpointOperation, "opId" | "revision">): boolean {
    const now = this.now();
    const existing = this.entries.get(key);
    if (operation) {
      if (!existing || existing.opId !== operation.opId || existing.revision !== operation.revision) return false;
    }
    if (existing?.status === "cancelled") return false;
    const entry: CheckpointEntry = existing ?? {
      key, runId: randomUUID(), opId: this.#opId(), status: "unknown", revision: ++this.#nextRevision,
      createdAt: now, updatedAt: now, at: now,
    };
    entry.status = "unknown";
    entry.lastCallStatus = "unknown";
    entry.updatedAt = now;
    entry.at = now;
    this.entries.set(key, entry);
    this.#persist();
    return true;
  }

  markKnown(key: string): void {
    const entry = this.entries.get(key);
    if (!entry || entry.status === "done" || entry.status === "cancelled") return;
    delete entry.lastCallStatus;
    if (!entry.sources) {
      this.entries.delete(key);
      this.#persist();
      return;
    }
    entry.status = "done";
    entry.updatedAt = this.now();
    entry.at = this.now();
    this.#persist();
  }

  clear(key: string): void {
    if (!this.entries.delete(key)) return;
    this.#persist();
  }

  size(): number {
    return this.entries.size;
  }

  #prune(): void {
    if (this.entries.size <= MAX_CHECKPOINT_ENTRIES) return;
    for (const [entryKey, entry] of this.entries) {
      if (this.entries.size <= MAX_CHECKPOINT_ENTRIES) break;
      if (entry.status === "unknown" || entry.status === "pending") continue;
      this.entries.delete(entryKey);
    }
  }
}
