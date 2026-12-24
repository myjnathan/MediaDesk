import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import { CREATOR_ACCOUNT_ID_PATTERN } from "../shared/creator-account.ts";

export interface CandidateAuditInput {
  readonly action: "adopted" | "created";
  readonly candidateId: string;
  readonly workId: string;
  readonly fromRevision: number;
  readonly toRevision: number;
  readonly runtime: "official-dsh";
  readonly modelAlias: string;
  readonly usage?: { readonly inputTokens?: number; readonly outputTokens?: number; readonly totalTokens?: number; readonly cacheReadTokens?: number; readonly cacheWriteTokens?: number };
  readonly planDigest?: string;
  readonly at: string;
}
type StoredAudit = CandidateAuditInput;
const HASH = /^[a-f0-9]{64}$/;
const WORK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const KEYS = new Set(["action", "candidateId", "workId", "fromRevision", "toRevision", "runtime", "modelAlias", "usage", "planDigest", "at"]);
const USAGE = ["inputTokens", "outputTokens", "totalTokens", "cacheReadTokens", "cacheWriteTokens"] as const;

function clean(input: unknown): StoredAudit {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw Error("审计事件无效。");
  const row = input as Record<string, unknown>;
  if (Object.keys(row).some(key => !KEYS.has(key)) || typeof row.modelAlias !== "string" || !row.modelAlias.trim() || row.modelAlias.length > 120
    || row.runtime !== "official-dsh" || typeof row.candidateId !== "string" || !HASH.test(row.candidateId)
    || typeof row.workId !== "string" || !WORK_ID.test(row.workId) || typeof row.at !== "string" || Number.isNaN(Date.parse(row.at))
    || !Number.isSafeInteger(row.fromRevision) || !Number.isSafeInteger(row.toRevision) || (row.fromRevision as number) < 0 || (row.toRevision as number) <= (row.fromRevision as number)) {
    throw Error("审计事件字段无效。");
  }
  if (row.action === "created") {
    if (row.fromRevision !== 0 || row.toRevision !== 1 || row.planDigest !== undefined) throw Error("新建审计动作与修订不匹配。");
  } else if (row.action !== "adopted" || typeof row.planDigest !== "string" || !HASH.test(row.planDigest)) throw Error("采纳审计动作或计划摘要无效。");
  let usage: StoredAudit["usage"];
  if (row.usage !== undefined) {
    if (!row.usage || typeof row.usage !== "object" || Array.isArray(row.usage)) throw Error("审计用量无效。");
    const values = row.usage as Record<string, unknown>;
    if (Object.keys(values).some(key => !(USAGE as readonly string[]).includes(key))
      || Object.values(values).some(value => !Number.isSafeInteger(value) || (value as number) < 0)) throw Error("审计用量无效。");
    const cacheRead = values.cacheReadTokens as number | undefined;
    const cacheWrite = values.cacheWriteTokens as number | undefined;
    const input = values.inputTokens as number | undefined;
    if ((cacheRead ?? 0) + (cacheWrite ?? 0) > (input ?? Infinity)) throw Error("审计用量缓存分桶超过输入总量。");
    usage = Object.freeze(Object.fromEntries(USAGE.filter(key => values[key] !== undefined).map(key => [key, values[key]]))) as StoredAudit["usage"];
  }
  return Object.freeze({ ...row as unknown as StoredAudit, ...(usage ? { usage } : {}) });
}

function canonical(row: StoredAudit): string {
  return JSON.stringify([row.action, row.candidateId, row.workId, row.fromRevision, row.toRevision, row.runtime, row.modelAlias,
    row.usage ? USAGE.map(key => row.usage?.[key] ?? null) : null, row.planDigest ?? null, row.at]);
}

/** Account-isolated append-only audit index. It supplements, never replaces, the document's own provenance receipt. */
export class StructuredCandidateAuditStore {
  readonly #storage: StorageDriver;
  readonly #locks = new Map<string, Promise<void>>();
  constructor(storage: StorageDriver) { this.#storage = storage; }
  #key(accountId: string): string {
    if (!CREATOR_ACCOUNT_ID_PATTERN.test(accountId)) throw Error("审计账号无效。");
    return `structured-candidates/${accountId}/audit.json`;
  }
  async list(accountId: string): Promise<StoredAudit[]> {
    const key = this.#key(accountId);
    const raw = await this.#storage.readText(key);
    if (raw === null) return [];
    try {
      const value = JSON.parse(raw) as { version?: unknown; events?: unknown };
      if (!value || value.version !== 1 || !Array.isArray(value.events)) throw Error();
      return Object.freeze(value.events.map(clean)) as StoredAudit[];
    } catch { throw Error("候选审计索引损坏，拒绝沿用或覆盖。"); }
  }
  /** Explicit recovery only: archive damaged bytes verbatim, then start an empty index. Healthy indexes are never reset. */
  async backupAndReset(accountId: string, nowMs = Date.now()): Promise<string | null> {
    const key = this.#key(accountId);
    const previous = this.#locks.get(accountId) ?? Promise.resolve();
    let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    const queued = previous.then(() => gate); this.#locks.set(accountId, queued);
    await previous.catch(() => undefined);
    try {
      const raw = await this.#storage.readText(key);
      if (raw === null) return null;
      let healthy = false;
      try { const value = JSON.parse(raw) as { version?: unknown; events?: unknown }; if (value?.version === 1 && Array.isArray(value.events)) { value.events.map(clean); healthy = true; } } catch { /* damaged input is archived below */ }
      if (healthy) throw Error("审计索引完整，无需修复。");
      if (!Number.isFinite(nowMs)) throw Error("审计备份时间无效。");
      const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, "-");
      let backupKey = `structured-candidates/${accountId}/audit-backup-${stamp}.json`;
      for (let suffix = 1; await this.#storage.readText(backupKey) !== null; suffix += 1) backupKey = `structured-candidates/${accountId}/audit-backup-${stamp}-${suffix}.json`;
      await this.#storage.writeText(backupKey, raw);
      await this.#storage.writeJson(key, { version: 1, events: [] });
      return backupKey;
    } finally { release(); if (this.#locks.get(accountId) === queued) this.#locks.delete(accountId); }
  }
  async append(accountId: string, input: CandidateAuditInput | (Omit<CandidateAuditInput, "action"> & { action: string })): Promise<"created" | "existing"> {
    const key = this.#key(accountId);
    const event = clean(input);
    const previous = this.#locks.get(accountId) ?? Promise.resolve();
    let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    const queued = previous.then(() => gate); this.#locks.set(accountId, queued);
    await previous.catch(() => undefined);
    try {
      const rows = await this.list(accountId);
      const sameTarget = rows.find(row => row.action === event.action && row.candidateId === event.candidateId && row.workId === event.workId && row.toRevision === event.toRevision);
      if (sameTarget) {
        if (canonical(sameTarget) !== canonical(event)) throw Error("候选审计事件冲突，拒绝覆盖。");
        return "existing";
      }
      await this.#storage.writeJson(key, { version: 1, events: [...rows, event] });
      return "created";
    } finally { release(); if (this.#locks.get(accountId) === queued) this.#locks.delete(accountId); }
  }
}
