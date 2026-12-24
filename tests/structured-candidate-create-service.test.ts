import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { StructuredCandidateStore } from "../apps/desktop/src/main/structured-candidate-store.ts";
import { StructuredCandidateAuditStore } from "../apps/desktop/src/main/structured-candidate-audit-store.ts";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { HostGrantLedger } from "../packages/core/src/agent-host/grant-ledger.ts";
import { StructuredCandidateCreateService, deterministicCandidateWorkId } from "../apps/desktop/src/main/structured-candidate-create-service.ts";
import { loadBilingualDocument, saveBilingualDocument } from "../apps/desktop/src/main/bilingual-store.ts";

const payload = { title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作"], cards: [
  { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" }, { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
  { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" }, { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
] };
const made = createCandidateEnvelope({ raw: JSON.stringify(payload), delegateId: "delegate-R38", accountId: "account-A", createdAt: "2026-12-23T19:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "fixture-chat" } });
if (!made.ok) throw new Error("fixture invalid");
const envelope = made.envelope;
async function setup(t: { after(fn: () => Promise<void>): void }, failOnce = false, auditOverride?: StructuredCandidateAuditStore) {
  const root = await mkdtemp(join(tmpdir(), "md-v02-create-")); t.after(() => rm(root, { recursive: true, force: true }));
  const storage = new FileStorageDriver({ rootDir: root }); const store = new StructuredCandidateStore(storage); await store.save(envelope);
  const audit = new StructuredCandidateAuditStore(storage);
  let now = Date.parse("2026-12-23T19:01:00.000Z");
  let grants = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `create-grant-${++grants}` });
  let saves = 0; let fail = failOnce;
  const service = new StructuredCandidateCreateService({ dataDir: root, candidates: store, audit: auditOverride ?? audit, accountId: async () => "account-A", ledger, now: () => now,
    saveDocument: async (dir, doc, account) => { saves++; if (fail) { fail = false; throw new Error("disk-full"); } await saveBilingualDocument(dir, doc, account); } });
  return { service, root, ledger, audit, saves: () => saves, advance: (ms: number) => { now += ms; } };
}

test("新建准备不改作品，确认消费独立grant并只保存一个未批准r1草稿，新grant也不重复创建", async (t) => {
  const f = await setup(t);
  const id = deterministicCandidateWorkId(envelope); assert.match(id, /^\d{13}-[a-f0-9]{6}$/);
  assert.equal(await loadBilingualDocument(f.root, id, "account-A"), null);
  const prepared = await f.service.prepare(envelope.candidateId);
  assert.equal(prepared.status, "confirmation_required"); if (prepared.status !== "confirmation_required") return;
  assert.equal(prepared.confirmation.kind, "candidate.create"); assert.equal(f.ledger.pendingCount("account-A"), 1);
  assert.equal(await loadBilingualDocument(f.root, id, "account-A"), null);
  const madeDoc = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(madeDoc.status, "created"); assert.equal(f.saves(), 1); assert.equal(f.ledger.pendingCount("account-A"), 0);
  const auditRows = await f.audit.list("account-A");
  assert.equal(auditRows.length, 1);
  assert.deepEqual({ action: auditRows[0]?.action, candidateId: auditRows[0]?.candidateId, workId: auditRows[0]?.workId, fromRevision: auditRows[0]?.fromRevision, toRevision: auditRows[0]?.toRevision, modelAlias: auditRows[0]?.modelAlias },
    { action: "created", candidateId: envelope.candidateId, workId: id, fromRevision: 0, toRevision: 1, modelAlias: "fixture-chat" });
  assert.deepEqual(await f.audit.list("account-B"), []);
  const doc = await loadBilingualDocument(f.root, id, "account-A");
  assert.equal(doc?.xhs.approval, "unapproved"); assert.equal(doc?.xhs.revision, 1); assert.equal(doc?.xhs.body, payload.body);
  assert.equal((await f.service.confirm(prepared.confirmation.actionId)).status, "conflict");
  const again = await f.service.prepare(envelope.candidateId); assert.equal(again.status, "confirmation_required");
  if (again.status !== "confirmation_required") return;
  assert.equal((await f.service.confirm(again.confirmation.actionId)).status, "existing"); assert.equal(f.saves(), 1);
});

test("保存失败报不确定且已消费，重试不得产生半成功或重复保存", async (t) => {
  const f = await setup(t, true);
  const prepared = await f.service.prepare(envelope.candidateId); assert.equal(prepared.status, "confirmation_required"); if (prepared.status !== "confirmation_required") return;
  const result = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(result.status, "indeterminate"); assert.equal(f.saves(), 1); assert.equal(f.ledger.pendingCount("account-A"), 0);
  assert.equal(await loadBilingualDocument(f.root, deterministicCandidateWorkId(envelope), "account-A"), null);
  assert.equal((await f.service.confirm(prepared.confirmation.actionId)).status, "conflict");
});

test("作品保存成功但审计追加失败报不确定；文档来源已保留，重新准备也不重复写作品", async (t) => {
  let auditAttempts = 0;
  const broken = { append: async () => { auditAttempts++; throw new Error("audit-disk-full"); } } as unknown as StructuredCandidateAuditStore;
  const f = await setup(t, false, broken);
  const prepared = await f.service.prepare(envelope.candidateId); assert.equal(prepared.status, "confirmation_required"); if (prepared.status !== "confirmation_required") return;
  const result = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(result.status, "indeterminate");
  if (result.status === "indeterminate") assert.match(result.message, /文档来源已保留.*审计索引未确认/);
  assert.equal(f.saves(), 1); assert.equal(auditAttempts, 1); assert.equal(f.ledger.pendingCount("account-A"), 0);
  const id = deterministicCandidateWorkId(envelope); const saved = await loadBilingualDocument(f.root, id, "account-A");
  assert.match(saved?.notice ?? "", new RegExp(`候选 ${envelope.candidateId}；账号 account-A；模型 fixture-chat`));
  assert.equal((await f.service.confirm(prepared.confirmation.actionId)).status, "conflict");
  const again = await f.service.prepare(envelope.candidateId); assert.equal(again.status, "confirmation_required"); if (again.status !== "confirmation_required") return;
  assert.equal((await f.service.confirm(again.confirmation.actionId)).status, "indeterminate");
  assert.equal(f.saves(), 1); assert.equal(auditAttempts, 2);
});
