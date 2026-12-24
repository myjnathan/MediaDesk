import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import { CREATOR_ACCOUNT_ID_PATTERN } from "../shared/creator-account.ts";
import {
  createCandidateEnvelope, type StructuredCandidateEnvelope,
} from "./structured-candidate.ts";

export type StructuredCandidateStoreErrorCode = "invalid_request" | "invalid_candidate" | "corrupt_candidate" | "corrupt_index" | "candidate_conflict";

export class StructuredCandidateStoreError extends Error {
  readonly code: StructuredCandidateStoreErrorCode;

  constructor(code: StructuredCandidateStoreErrorCode, message: string) {
    super(message);
    this.name = "StructuredCandidateStoreError";
    this.code = code;
  }
}

export interface SavedCandidate {
  readonly status: "created" | "existing";
  readonly envelope: StructuredCandidateEnvelope;
}

const ROOT_KEYS = ["schemaVersion", "candidateId", "delegateId", "accountId", "createdAt", "status", "payload", "sourceDigest", "provenance"];
const HASH = /^[a-f0-9]{64}$/;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function keyFor(accountId: string, candidateId: string): string {
  if (!CREATOR_ACCOUNT_ID_PATTERN.test(accountId) || !HASH.test(candidateId)) {
    throw new StructuredCandidateStoreError("invalid_request", "账号或候选 ID 不合法，不能作为候选存储键。");
  }
  return `structured-candidates/${accountId}/${candidateId}.json`;
}

/** Revalidates untrusted stored data with the same domain rules and recomputes content identity. */
function validateStoredCandidate(value: unknown, expectedAccountId: string, mode: "save" | "read"): StructuredCandidateEnvelope {
  const failure = (code: "invalid_candidate" | "corrupt_candidate", message: string) => new StructuredCandidateStoreError(code, message);
  if (!record(value) || Object.keys(value).some(key => !ROOT_KEYS.includes(key)) || Object.keys(value).length !== ROOT_KEYS.length) {
    throw failure(mode === "save" ? "invalid_candidate" : "corrupt_candidate", "候选信封字段不完整或包含额外字段。");
  }
  if (value.schemaVersion !== 1 || value.status !== "ready" || value.accountId !== expectedAccountId
    || typeof value.candidateId !== "string" || !HASH.test(value.candidateId)
    || typeof value.sourceDigest !== "string" || !HASH.test(value.sourceDigest) || !record(value.payload)) {
    throw failure(mode === "save" ? "invalid_candidate" : "corrupt_candidate", "不是当前账号的 v1 ready 候选信封。");
  }
  let raw: string;
  try {
    raw = JSON.stringify(value.payload);
  } catch {
    throw failure(mode === "save" ? "invalid_candidate" : "corrupt_candidate", "候选内容不能规范序列化。");
  }
  const rebuilt = createCandidateEnvelope({
    raw,
    delegateId: value.delegateId as string,
    accountId: value.accountId,
    createdAt: value.createdAt as string,
    provenance: value.provenance as StructuredCandidateEnvelope["provenance"],
  });
  if (!rebuilt.ok) {
    throw failure(mode === "save" ? "invalid_candidate" : "corrupt_candidate", rebuilt.issues.map(issue => `${issue.path}: ${issue.message}`).join("; "));
  }
  const envelope = rebuilt.envelope;
  if (envelope.candidateId !== value.candidateId || envelope.sourceDigest !== value.sourceDigest) {
    throw failure("corrupt_candidate", "候选 ID 或内容摘要与来源/内容不一致，记录未被信任或覆盖。");
  }
  return envelope;
}

/** One immutable JSON object per account and candidate; no list/index yet and no overwrite path. */
export class StructuredCandidateStore {
  readonly #storage: StorageDriver;
  readonly #indexLocks = new Map<string, Promise<void>>();

  constructor(storage: StorageDriver) {
    this.#storage = storage;
  }

  async save(candidate: unknown): Promise<SavedCandidate> {
    if (!record(candidate) || typeof candidate.accountId !== "string") {
      throw new StructuredCandidateStoreError("invalid_candidate", "候选信封不能保存。");
    }
    const envelope = validateStoredCandidate(candidate, candidate.accountId, "save");
    const key = keyFor(envelope.accountId, envelope.candidateId);
    const raw = await this.#storage.readText(key);
    if (raw !== null) {
      let existingValue: unknown;
      try {
        existingValue = JSON.parse(raw);
      } catch {
        throw new StructuredCandidateStoreError("corrupt_candidate", "已有候选记录损坏，拒绝覆盖。");
      }
      const existing = validateStoredCandidate(existingValue, envelope.accountId, "read");
      if (JSON.stringify(existing) !== JSON.stringify(envelope)) {
        throw new StructuredCandidateStoreError("candidate_conflict", "相同候选 ID 已绑定其他来源或内容元数据，拒绝覆盖。");
      }
      await this.#index(envelope.accountId, envelope.candidateId);
      return { status: "existing", envelope: existing };
    }
    await this.#storage.writeJson(key, envelope);
    await this.#index(envelope.accountId, envelope.candidateId);
    return { status: "created", envelope };
  }

  async get(accountId: string, candidateId: string): Promise<StructuredCandidateEnvelope | null> {
    const key = keyFor(accountId, candidateId);
    const raw = await this.#storage.readText(key);
    if (raw === null) return null;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new StructuredCandidateStoreError("corrupt_candidate", "候选记录不是合法 JSON，不能用于审阅或采纳。");
    }
    return validateStoredCandidate(value, accountId, "read");
  }

  async list(accountId: string): Promise<StructuredCandidateEnvelope[]> {
    keyFor(accountId, "0".repeat(64));
    const rows: StructuredCandidateEnvelope[] = [];
    for (const id of await this.#index(accountId)) {
      const candidate = await this.get(accountId, id);
      if (!candidate) throw new StructuredCandidateStoreError("corrupt_index", "候选索引引用了不存在的记录。");
      rows.push(candidate);
    }
    return rows;
  }

  async #index(accountId: string, add?: string): Promise<string[]> {
    const key = `structured-candidates/${accountId}/index.json`;
    const previous = this.#indexLocks.get(accountId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const queued = previous.then(() => gate);
    this.#indexLocks.set(accountId, queued);
    await previous.catch(() => undefined);
    try {
      const raw = await this.#storage.readText(key);
      let ids: string[] = [];
      if (raw !== null) {
        let value: unknown;
        try { value = JSON.parse(raw); } catch { throw new StructuredCandidateStoreError("corrupt_index", "候选索引不是合法 JSON。"); }
        if (!record(value) || Object.keys(value).length !== 2 || value.version !== 1 || !Array.isArray(value.candidates)
          || value.candidates.some(id => typeof id !== "string" || !HASH.test(id)) || new Set(value.candidates).size !== value.candidates.length) {
          throw new StructuredCandidateStoreError("corrupt_index", "候选索引字段损坏，拒绝沿用或覆盖。");
        }
        ids = [...value.candidates as string[]];
      }
      if (add && !ids.includes(add)) {
        ids.push(add);
        await this.#storage.writeJson(key, { version: 1, candidates: ids });
      }
      return ids;
    } finally {
      release();
      if (this.#indexLocks.get(accountId) === queued) this.#indexLocks.delete(accountId);
    }
  }
}
