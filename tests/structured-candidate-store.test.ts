import test from "node:test";
import assert from "node:assert/strict";
import type { StorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { createCandidateEnvelope, type StructuredCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { StructuredCandidateStore, StructuredCandidateStoreError } from "../apps/desktop/src/main/structured-candidate-store.ts";

const payload = {
  title: "把故事写得轻一点",
  body: "少一点修饰，多一点真实。把重点留给读者看见。",
  tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想要表达的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};
function ready(overrides: Partial<{ accountId: string; delegateId: string; modelAlias: string }> = {}): StructuredCandidateEnvelope {
  const result = createCandidateEnvelope({
    raw: JSON.stringify(payload), delegateId: overrides.delegateId ?? "delegate-R38", accountId: overrides.accountId ?? "account-A",
    createdAt: "2026-12-23T13:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: overrides.modelAlias ?? "fixture-chat", usage: { inputTokens: 8, outputTokens: 13, totalTokens: 21 } },
  });
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("fixture invalid");
  return result.envelope;
}
class MemoryStorage implements StorageDriver {
  data = new Map<string, string>();
  writes = 0;
  failNext = false;
  async readJson<T = unknown>(key: string): Promise<T | null> { const raw = this.data.get(key); return raw === undefined ? null : JSON.parse(raw) as T; }
  async writeJson(key: string, value: unknown): Promise<void> { if (this.failNext) { this.failNext = false; throw new Error("disk-full"); } this.writes += 1; this.data.set(key, JSON.stringify(value)); }
  async readText(key: string): Promise<string | null> { return this.data.get(key) ?? null; }
  async writeText(key: string, content: string): Promise<void> { this.writes += 1; this.data.set(key, content); }
  async exists(key: string): Promise<boolean> { return this.data.has(key); }
}
async function rejectsCode(promise: Promise<unknown>, code: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => error instanceof StructuredCandidateStoreError && error.code === code);
}

test("就绪候选按账号分区持久化、重读仍冻结且同信封保存幂等", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  const envelope = ready();
  assert.deepEqual(await store.save(envelope), { status: "created", envelope });
  assert.equal(storage.writes, 2);
  assert.ok([...storage.data.keys()][0]?.startsWith("structured-candidates/account-A/"));
  assert.deepEqual(await store.get("account-A", envelope.candidateId), envelope);
  assert.deepEqual(await store.save(envelope), { status: "existing", envelope });
  assert.equal(storage.writes, 2);
  const read = await store.get("account-A", envelope.candidateId);
  assert.ok(read && Object.isFrozen(read) && Object.isFrozen(read.payload.cards[0]));
  assert.equal(await store.get("account-B", envelope.candidateId), null);
});

test("同 candidateId 的不同来源元数据拒绝覆盖，保持首次记录", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  const first = ready();
  const second = ready({ modelAlias: "another-alias" });
  assert.equal(first.candidateId, second.candidateId);
  await store.save(first);
  const before = storage.data.get([...storage.data.keys()][0]!);
  await rejectsCode(store.save(second), "candidate_conflict");
  assert.equal(storage.writes, 2);
  assert.equal(storage.data.get([...storage.data.keys()][0]!), before);
  assert.deepEqual(await store.get("account-A", first.candidateId), first);
});

test("损坏、被篡改或跨账号挪用的记录明确报错，保存不覆盖也不返回可采纳对象", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  const envelope = ready();
  await store.save(envelope);
  const key = [...storage.data.keys()][0]!;
  const original = storage.data.get(key)!;
  const tampered = JSON.parse(original) as { payload: { body: string } };
  tampered.payload.body = "被篡改的正文";
  storage.data.set(key, JSON.stringify(tampered));
  await rejectsCode(store.get("account-A", envelope.candidateId), "corrupt_candidate");
  await rejectsCode(store.save(envelope), "corrupt_candidate");
  assert.equal(storage.data.get(key), JSON.stringify(tampered));
  assert.equal(storage.writes, 2);
  storage.data.set(key, "{broken");
  await rejectsCode(store.get("account-A", envelope.candidateId), "corrupt_candidate");
  await rejectsCode(store.save(envelope), "corrupt_candidate");
  assert.equal(storage.writes, 2);
  const moved = ready({ accountId: "account-B" });
  storage.data.set(key, JSON.stringify({ ...moved, candidateId: envelope.candidateId }));
  await rejectsCode(store.get("account-A", envelope.candidateId), "corrupt_candidate");
});

test("非就绪信封在任何写入前拒绝，底层写失败不伪装成功", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  await rejectsCode(store.save({ ...ready(), status: "invalid" }), "invalid_candidate");
  await rejectsCode(store.save({ ...ready(), extra: "unexpected" }), "invalid_candidate");
  assert.equal(storage.writes, 0);
  const envelope = ready();
  storage.failNext = true;
  await assert.rejects(store.save(envelope), /disk-full/);
  assert.equal(await store.get("account-A", envelope.candidateId), null);
  assert.deepEqual(await store.save(envelope), { status: "created", envelope });
});

test("非法账号或候选ID不用于拼存储键", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  const envelope = ready();
  await rejectsCode(store.get("../other", envelope.candidateId), "invalid_request");
  await rejectsCode(store.get("account-A", "../escape"), "invalid_request");
  await rejectsCode(store.save({ ...envelope, accountId: "../other" }), "invalid_candidate");
  assert.equal(storage.writes, 0);
});

test("账号索引列出已保存候选，重存修复缺失索引且损坏索引明确拒绝", async () => {
  const storage = new MemoryStorage();
  const store = new StructuredCandidateStore(storage);
  const one = ready();
  await store.save(one);
  assert.deepEqual(await store.list("account-A"), [one]);
  assert.deepEqual(await store.list("account-B"), []);
  const indexKey = "structured-candidates/account-A/index.json";
  storage.data.delete(indexKey);
  assert.deepEqual(await store.list("account-A"), []);
  assert.deepEqual(await store.save(one), { status: "existing", envelope: one });
  assert.deepEqual(await store.list("account-A"), [one]);
  storage.data.set(indexKey, "{broken");
  await rejectsCode(store.list("account-A"), "corrupt_index");
  await rejectsCode(store.save(one), "corrupt_index");
  await rejectsCode(store.list("../escape"), "invalid_request");
});
