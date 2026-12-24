import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStructuredCandidateHandlers } from "../apps/desktop/src/main/handlers-structured-candidate.ts";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { StructuredCandidateStore } from "../apps/desktop/src/main/structured-candidate-store.ts";
import { StructuredCandidateCreateService, deterministicCandidateWorkId } from "../apps/desktop/src/main/structured-candidate-create-service.ts";
import { StructuredCandidateAuditStore } from "../apps/desktop/src/main/structured-candidate-audit-store.ts";
import { loadBilingualDocument } from "../apps/desktop/src/main/bilingual-store.ts";
import { currentCreatorAccountId, currentCreatorScopeId } from "../apps/desktop/src/main/creator-account.ts";
import { HostGrantLedger } from "../packages/core/src/agent-host/grant-ledger.ts";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { CREATOR_BUILTIN_ACCOUNT_SCOPE } from "../apps/desktop/src/shared/creator-account.ts";

const payload = {
  title: "机械臂进化60年", body: "从工厂里的铁工人，到能读懂环境、配合人类的智能伙伴。",
  tags: ["机械臂", "机器人", "科技史"],
  cards: [
    { title: "工厂铁工人", caption: "Unimate 走进汽车产线干起搬运。" },
    { title: "关在围栏里", caption: "只按固定轨迹，一遍遍重复动作。" },
    { title: "同桌协作", caption: "轻量力控，摘下围栏学会避让。" },
    { title: "开始懂任务", caption: "视觉和大模型让它开始读懂任务。" },
  ],
};

test("内置默认账号使用统一持久scope：候选可保存、列出，并在确认后生成未批准r1草稿", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "md-builtin-candidate-")); t.after(() => rm(root, { recursive: true, force: true }));
  assert.equal(await currentCreatorAccountId(root), null);
  assert.equal(await currentCreatorScopeId(root), CREATOR_BUILTIN_ACCOUNT_SCOPE);
  const made = createCandidateEnvelope({
    raw: JSON.stringify(payload), delegateId: "story-tool-builtin", accountId: CREATOR_BUILTIN_ACCOUNT_SCOPE,
    createdAt: "2026-12-24T04:50:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "deepseek-flash", usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 } },
  });
  assert.ok(made.ok);
  const storage = new FileStorageDriver({ rootDir: root });
  await new StructuredCandidateStore(storage).save(made.envelope);
  const handlers = createStructuredCandidateHandlers({ dataDir: root, storage, ledger: new HostGrantLedger() });
  const listed = await handlers["dsh:adopt-candidate"]!({ op: "list" });
  assert.ok(listed.ok);
  const candidates = (listed.data as { candidates: Array<{ candidateId: string; payload: { title: string } }> }).candidates;
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0]?.candidateId, made.envelope.candidateId);
  assert.equal(candidates[0]?.payload.title, payload.title);

  let now = Date.parse("2026-12-24T04:51:00.000Z");
  const service = new StructuredCandidateCreateService({
    dataDir: root, candidates: new StructuredCandidateStore(storage), audit: new StructuredCandidateAuditStore(storage),
    ledger: new HostGrantLedger({ now: () => now }), now: () => now, accountId: () => currentCreatorScopeId(root),
  });
  const prepared = await service.prepare(made.envelope.candidateId);
  assert.equal(prepared.status, "confirmation_required");
  if (prepared.status !== "confirmation_required") return;
  const created = await service.confirm(prepared.confirmation.actionId);
  assert.equal(created.status, "created");
  const workId = deterministicCandidateWorkId(made.envelope);
  const builtinDoc = await loadBilingualDocument(root, workId, null);
  const scopedDoc = await loadBilingualDocument(root, workId, CREATOR_BUILTIN_ACCOUNT_SCOPE);
  assert.equal(builtinDoc?.xhs.title, payload.title);
  assert.equal(builtinDoc?.xhs.approval, "unapproved");
  assert.equal(builtinDoc?.xhs.revision, 1);
  assert.equal(scopedDoc?.id, builtinDoc?.id, "sentinel resolves to the built-in account, not a named-account folder");
  assert.equal((await new StructuredCandidateAuditStore(storage).list(CREATOR_BUILTIN_ACCOUNT_SCOPE)).length, 1);
});
