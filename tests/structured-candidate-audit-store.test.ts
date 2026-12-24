import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { StructuredCandidateAuditStore, type CandidateAuditInput } from "../apps/desktop/src/main/structured-candidate-audit-store.ts";

const event: CandidateAuditInput = {
  action: "adopted", candidateId: "a".repeat(64), workId: "work-A", fromRevision: 1, toRevision: 2,
  modelAlias: "fixture-chat", runtime: "official-dsh", usage: { inputTokens: 3, outputTokens: 4, totalTokens: 7, cacheReadTokens: 2, cacheWriteTokens: 1 },
  planDigest: "b".repeat(64), at: "2026-12-23T22:45:00.000Z",
};

test("审计事件按账号追加、幂等去重、冻结返回，缺失usage不填估计", async () => {
  const storage = new MemoryStorageDriver();
  const audit = new StructuredCandidateAuditStore(storage);
  assert.equal(await audit.append("account-A", event), "created");
  assert.equal(await audit.append("account-A", event), "existing");
  const rows = await audit.list("account-A");
  assert.equal(rows.length, 1); assert.deepEqual(rows[0], event); assert.ok(Object.isFrozen(rows[0]));
  assert.deepEqual(await audit.list("account-B"), []);
  const created: CandidateAuditInput = { action: "created", candidateId: "a".repeat(64), workId: "work-B", fromRevision: 0, toRevision: 1, modelAlias: "fixture-chat", runtime: "official-dsh", at: "2026-12-23T22:46:00.000Z" };
  assert.equal(await audit.append("account-A", created), "created");
  assert.equal((await audit.list("account-A")).length, 2);
});

test("同一事件字段与用量键顺序不同仍幂等，不误报冲突或追加重复", async () => {
  const storage = new MemoryStorageDriver();
  const audit = new StructuredCandidateAuditStore(storage);
  assert.equal(await audit.append("account-A", event), "created");
  const reordered = Object.fromEntries(Object.entries({ ...event, usage: { cacheWriteTokens: 1, totalTokens: 7, cacheReadTokens: 2, outputTokens: 4, inputTokens: 3 } }).reverse());
  assert.equal(await audit.append("account-A", reordered as unknown as CandidateAuditInput), "existing");
  assert.equal((await audit.list("account-A")).length, 1);
  assert.deepEqual((await audit.list("account-A"))[0]?.usage, { totalTokens: 7, outputTokens: 4, inputTokens: 3, cacheReadTokens: 2, cacheWriteTokens: 1 });
});

test("显式修复只为坏索引备份原始字节并重建空索引，健康或空索引拒绝误清", async () => {
  const storage = new MemoryStorageDriver();
  const audit = new StructuredCandidateAuditStore(storage);
  assert.equal(await audit.backupAndReset("account-A", Date.parse("2026-12-23T23:00:00.000Z")), null);
  await audit.append("account-A", event);
  await assert.rejects(audit.backupAndReset("account-A"), /完整.*无需修复/);
  assert.equal((await audit.list("account-A")).length, 1);
  const key = "structured-candidates/account-A/audit.json";
  await storage.writeText(key, "{broken raw");
  const backup = await audit.backupAndReset("account-A", Date.parse("2026-12-23T23:00:00.000Z"));
  assert.ok(backup?.endsWith("audit-backup-2026-12-23T23-00-00-000Z.json"));
  assert.equal(await storage.readText(backup!), "{broken raw");
  assert.deepEqual(await audit.list("account-A"), []);
  assert.equal(await audit.append("account-A", event), "created");
  assert.equal((await audit.list("account-A")).length, 1);
});

test("同一到修订事件元数据冲突、坏索引、非法用量或不匹配动作明确拒绝且不覆盖", async () => {
  const storage = new MemoryStorageDriver();
  const audit = new StructuredCandidateAuditStore(storage);
  await audit.append("account-A", event);
  await assert.rejects(audit.append("account-A", { ...event, modelAlias: "other" }), /冲突/);
  await assert.rejects(audit.append("../escape", event), /无效/);
  await assert.rejects(audit.append(`a${"b".repeat(64)}`, event), /无效/);
  await assert.rejects(audit.append("account-A", { ...event, candidateId: "c".repeat(64), usage: { totalTokens: -1 } }), /用量/);
  await assert.rejects(audit.append("account-A", { ...event, candidateId: "c".repeat(64), usage: { inputTokens: 3, cacheReadTokens: 3, cacheWriteTokens: 1 } }), /缓存/);
  await assert.rejects(audit.append("account-A", { ...event, action: "created" }), /动作|修订/);
  await storage.writeText("structured-candidates/account-A/audit.json", "{bad");
  await assert.rejects(audit.list("account-A"), /损坏/);
  assert.equal(await storage.readText("structured-candidates/account-A/audit.json"), "{bad");
});
