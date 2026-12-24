import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { approveEdition, createBilingualDocument, editBilingualEdition } from "../apps/desktop/src/main/bilingual-editions.ts";
import { loadBilingualDocument, saveBilingualDocument } from "../apps/desktop/src/main/bilingual-store.ts";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { StructuredCandidateStore } from "../apps/desktop/src/main/structured-candidate-store.ts";
import { StructuredCandidateAdoptionService } from "../apps/desktop/src/main/structured-candidate-adoption-service.ts";
import type { StructuredCandidateAuditStore } from "../apps/desktop/src/main/structured-candidate-audit-store.ts";
import { HostGrantLedger } from "../packages/core/src/agent-host/grant-ledger.ts";

const pages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const edition = parseBilingualEdition(JSON.stringify({
  xhs: { title: "雨天手机摄影避坑", body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。", tags: ["摄影", "雨天"], pages },
  x: { text: "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.", posts: ["Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot."] },
}));
const payload = {
  title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};
const made = createCandidateEnvelope({ raw: JSON.stringify(payload), delegateId: "delegate-R38", accountId: "account-A", createdAt: "2026-12-23T16:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "fixture-chat" } });
if (!made.ok) throw new Error("invalid candidate fixture");
const envelope = made.envelope;

async function fixture(t: { after: (fn: () => Promise<void>) => void }, auditOverride?: StructuredCandidateAuditStore) {
  const root = await mkdtemp(join(tmpdir(), "md-v02-adopt-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new StructuredCandidateStore(new FileStorageDriver({ rootDir: root }));
  await store.save(envelope);
  const base = approveEdition(createBilingualDocument(edition, { goal: "采纳服务隔离" }, new Date("2026-12-23T16:01:00.000Z")), "xhs", 1, new Date("2026-12-23T16:02:00.000Z"));
  await saveBilingualDocument(root, base, "account-A");
  let now = Date.parse("2026-12-23T16:03:00.000Z");
  let serial = 0;
  let failSave = false;
  let saves = 0;
  const service = new StructuredCandidateAdoptionService({
    dataDir: root, candidates: store, audit: auditOverride, accountId: async () => "account-A", now: () => now, idFactory: () => `adopt-confirm-${++serial}`,
    saveDocument: async (dataDir, doc, account) => { saves++; if (failSave) { failSave = false; throw new Error("disk-full"); } await saveBilingualDocument(dataDir, doc, account); },
  });
  return { root, store, base, service, saves: () => saves, advance: (ms: number) => { now += ms; }, failNextSave: () => { failSave = true; } };
}

test("准备不改批准作品，确认后锁内重读保存恰好一次且重放不再写", async (t) => {
  const f = await fixture(t);
  const prepared = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { body: true, tags: true, cards: true } });
  assert.equal(prepared.status, "confirmation_required");
  if (prepared.status !== "confirmation_required") return;
  assert.equal(prepared.confirmation.actionId, "adopt-confirm-1");
  assert.equal(prepared.confirmation.kind, "candidate.adopt");
  assert.equal(prepared.confirmation.plan.expectedRevision, 1);
  assert.deepEqual(await loadBilingualDocument(f.root, f.base.id, "account-A"), f.base);
  const confirmed = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(confirmed.status, "adopted");
  if (confirmed.status !== "adopted") return;
  assert.equal(confirmed.revision, 2);
  const after = await loadBilingualDocument(f.root, f.base.id, "account-A");
  assert.equal(after?.xhs.approval, "unapproved");
  assert.equal(after?.xhs.revision, 2);
  assert.equal(after?.xhs.body, payload.body);
  assert.deepEqual(after?.xhs.tags, payload.tags);
  assert.deepEqual(after?.xhs.cards.map(card => card.title), payload.cards.map(card => card.title));
  assert.equal(after?.xhs.title, f.base.xhs.title, "unselected title remains");
  const replay = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(replay.status, "conflict");
  assert.equal((await loadBilingualDocument(f.root, f.base.id, "account-A"))?.xhs.revision, 2);
});

test("准备后目标修订变化则确认冲突不写，过期确认不写", async (t) => {
  const f = await fixture(t);
  const prepared = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { body: true } });
  assert.equal(prepared.status, "confirmation_required");
  if (prepared.status !== "confirmation_required") return;
  const moved = editBilingualEdition(f.base, "xhs", { body: "另一轮真实修改已推进版本。" });
  await saveBilingualDocument(f.root, moved, "account-A");
  const conflict = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(conflict.status, "conflict");
  assert.equal((await loadBilingualDocument(f.root, f.base.id, "account-A"))?.xhs.revision, 2);
  const second = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { title: true } });
  assert.equal(second.status, "confirmation_required");
  if (second.status !== "confirmation_required") return;
  f.advance(10 * 60_000);
  assert.equal((await f.service.confirm(second.confirmation.actionId)).status, "conflict");
  assert.equal((await loadBilingualDocument(f.root, f.base.id, "account-A"))?.xhs.revision, 2);
});

test("保存异常报结果不确定、消费确认且不自动重试或缓存成功", async (t) => {
  const f = await fixture(t);
  const prepared = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { body: true } });
  assert.equal(prepared.status, "confirmation_required");
  if (prepared.status !== "confirmation_required") return;
  f.failNextSave();
  const failed = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(failed.status, "indeterminate");
  assert.deepEqual(await loadBilingualDocument(f.root, f.base.id, "account-A"), f.base);
  assert.equal((await f.service.confirm(prepared.confirmation.actionId)).status, "conflict");
  assert.equal((await loadBilingualDocument(f.root, f.base.id, "account-A"))?.xhs.revision, 1);
});

test("锁定卡、无变化、错账号和不存在候选在准备阶段不生成确认", async (t) => {
  const f = await fixture(t);
  const locked = { ...f.base, xhs: { ...f.base.xhs, cards: f.base.xhs.cards.map((card, index) => index === 0 ? { ...card, locked: true } : card) } };
  await saveBilingualDocument(f.root, locked, "account-A");
  const denied = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { cards: true } });
  assert.equal(denied.status, "invalid");
  if (denied.status === "invalid") assert.ok(denied.issues.some(issue => issue.code === "card_locked"));
  const nothing = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { body: true, tags: true, cards: true } });
  assert.equal(nothing.status, "invalid");
  assert.equal((await f.service.prepare({ candidateId: "f".repeat(64), workId: f.base.id, selection: { body: true } })).status, "not_found");
  assert.equal((await f.service.confirm("unknown-confirm")).status, "conflict");
});

test("当注入主进程授权账本时，准备签发采纳 grant，确认只消费一次且重放不再写作品", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "md-v02-adopt-grant-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new StructuredCandidateStore(new FileStorageDriver({ rootDir: root }));
  await store.save(envelope);
  const base = approveEdition(createBilingualDocument(edition, { goal: "采纳账本隔离" }, new Date("2026-12-23T16:01:00.000Z")), "xhs", 1, new Date("2026-12-23T16:02:00.000Z"));
  await saveBilingualDocument(root, base, "account-A");
  let now = Date.parse("2026-12-23T16:03:00.000Z");
  let grants = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `adopt-grant-${++grants}` });
  const service = new StructuredCandidateAdoptionService({ dataDir: root, candidates: store, accountId: async () => "account-A", now: () => now, ledger });
  const prepared = await service.prepare({ candidateId: envelope.candidateId, workId: base.id, selection: { body: true } });
  assert.equal(prepared.status, "confirmation_required");
  if (prepared.status !== "confirmation_required") return;
  assert.equal(prepared.confirmation.actionId, "adopt-grant-1");
  assert.equal(ledger.pendingCount("account-A"), 1);
  assert.equal(ledger.pendingCount("account-B"), 0);
  assert.deepEqual(await loadBilingualDocument(root, base.id, "account-A"), base);
  const confirmed = await service.confirm(prepared.confirmation.actionId);
  assert.equal(confirmed.status, "adopted");
  assert.equal(confirmed.status === "adopted" && confirmed.revision, 2);
  assert.equal(ledger.pendingCount("account-A"), 0);
  assert.equal((await service.confirm(prepared.confirmation.actionId)).status, "conflict");
  assert.equal((await loadBilingualDocument(root, base.id, "account-A"))?.xhs.revision, 2);
});

test("采纳已保存但审计索引失败报不确定；notice保留且新确认只补审计不改作品", async (t) => {
  let attempts = 0;
  const broken = { append: async () => { attempts += 1; throw new Error("audit-disk-full"); } } as unknown as StructuredCandidateAuditStore;
  const f = await fixture(t, broken);
  const prepared = await f.service.prepare({ candidateId: envelope.candidateId, workId: f.base.id, selection: { body: true } });
  assert.equal(prepared.status, "confirmation_required"); if (prepared.status !== "confirmation_required") return;
  const failed = await f.service.confirm(prepared.confirmation.actionId);
  assert.equal(failed.status, "indeterminate");
  if (failed.status === "indeterminate") assert.match(failed.message, /文档来源已保留.*审计索引未确认/);
  assert.equal(f.saves(), 1); assert.equal(attempts, 1);
  const adopted = await loadBilingualDocument(f.root, f.base.id, "account-A");
  assert.equal(adopted?.xhs.revision, 2); assert.equal(adopted?.xhs.approval, "unapproved");
  assert.equal(adopted?.xhs.body, envelope.payload.body);
  assert.match(adopted?.notice ?? "", new RegExp(`候选采纳 ${envelope.candidateId}.*模型 fixture-chat`));
  assert.equal((await f.service.confirm(prepared.confirmation.actionId)).status, "conflict");
  assert.equal(f.saves(), 1);
});
