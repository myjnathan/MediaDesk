import test from "node:test";
import assert from "node:assert/strict";
import { createStructuredCandidateHandlers } from "../apps/desktop/src/main/handlers-structured-candidate.ts";
import { isIpcChannel } from "../apps/desktop/src/shared/ipc-contract.ts";

function fixture(confirmResult: unknown = { status: "adopted", workId: "work-A", candidateId: "a".repeat(64), revision: 2, approval: "unapproved", planDigest: "b".repeat(64) }) {
  const prepared: unknown[] = [];
  const confirmed: unknown[] = [];
  const handlers = createStructuredCandidateHandlers({
    service: {
      prepare: async (input) => {
        prepared.push(input);
        return {
          status: "confirmation_required" as const,
          confirmation: {
            actionId: "grant-1", kind: "candidate.adopt" as const, expiresAt: "2026-12-23T16:10:00.000Z",
            plan: { candidateId: "a".repeat(64), sourceDigest: "b".repeat(64), accountId: "account-A", provenance: { runtime: "official-dsh" as const, modelAlias: "fixture-chat" }, workId: "work-A", expectedRevision: 1, nextRevision: 2, approvalAfter: "unapproved" as const, changes: [], planDigest: "c".repeat(64) },
          },
        };
      },
      confirm: async (actionId) => { confirmed.push(actionId); return confirmResult as never; },
      list: async () => [],
      auditList: async () => [{ action: "created", candidateId: "a".repeat(64), workId: "work-A", fromRevision: 0, toRevision: 1, runtime: "official-dsh", modelAlias: "fixture-chat", at: "2026-12-23T22:45:00.000Z" }],
      auditReset: async () => "structured-candidates/account-A/audit-backup-test.json",
      createPrepare: async () => ({ status: "confirmation_required", confirmation: { actionId: "create-grant-1", kind: "candidate.create", candidateId: "a".repeat(64), workId: "work-new", sourceDigest: "b".repeat(64), expiresAt: "2026-12-23T16:10:00.000Z" } }),
      createConfirm: async () => ({ status: "created", workId: "work-new", revision: 1, approval: "unapproved" }),
    },
  });
  const handler = handlers["dsh:adopt-candidate"];
  assert.ok(handler);
  return { handler, prepared, confirmed };
}

test("候选采纳使用命名受信频道，preload通用后缀白名单直接接受", () => {
  assert.equal(isIpcChannel("dsh:adopt-candidate"), true);
  assert.equal(isIpcChannel("dsh:arbitrary"), false);
});

test("list只读返回当前账号候选且不需要确认标识", async () => {
  const f = fixture();
  const result = await f.handler({ op: "list" });
  assert.deepEqual(result, { ok: true, data: { status: "listed", candidates: [] } });
  assert.equal(f.prepared.length, 0);
  assert.equal(f.confirmed.length, 0);
});

test("audit-list只读返回当前账号审计且输入不能指定其他账号", async () => {
  const f = fixture();
  const result = await f.handler({ op: "audit-list", accountId: "account-B" });
  assert.equal(result.ok, true);
  if (result.ok) {
    const data = result.data as { status: string; events: Array<{ action: string; modelAlias: string }> };
    assert.equal(data.status, "listed"); assert.equal(data.events.length, 1);
    assert.equal(data.events[0]?.action, "created"); assert.equal(data.events[0]?.modelAlias, "fixture-chat");
  }
  assert.equal(f.prepared.length, 0); assert.equal(f.confirmed.length, 0);
});

test("audit-reset只转交显式修复且返回值仅含备份键，不接受调用方账号", async () => {
  const f = fixture();
  const result = await f.handler({ op: "audit-reset", accountId: "account-B" });
  assert.deepEqual(result, { ok: true, data: { status: "checked", backupKey: "structured-candidates/account-A/audit-backup-test.json" } });
  assert.equal(f.prepared.length, 0); assert.equal(f.confirmed.length, 0);
});

test("prepare只接收严格ID/已知布尔选择，畸形输入不到服务", async () => {
  const f = fixture();
  for (const payload of [null, {}, { op: "prepare" }, { op: "prepare", candidateId: "../x", workId: "work-A", selection: { body: true } },
    { op: "prepare", candidateId: "a".repeat(64), workId: "../x", selection: { body: true } },
    { op: "prepare", candidateId: "a".repeat(64), workId: "work-A", selection: { admin: true } },
    { op: "prepare", candidateId: "a".repeat(64), workId: "work-A", selection: { body: "true" } },
    { op: "prepare", candidateId: "a".repeat(64), workId: "work-A", selection: {} }]) {
    const result = await f.handler(payload);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  assert.equal(f.prepared.length, 0);
  const good = await f.handler({ op: "prepare", candidateId: "a".repeat(64), workId: "work-A", selection: { body: true, cards: false } });
  assert.equal(good.ok, true);
  assert.equal(f.prepared.length, 1);
  assert.deepEqual(f.prepared[0], { candidateId: "a".repeat(64), workId: "work-A", selection: { title: false, body: true, tags: false, cards: false } });
});

test("confirm只接收行动标识并把成功、冲突、不确定映射为真实IPC结果", async () => {
  const success = fixture();
  const good = await success.handler({ op: "confirm", actionId: "grant-1" });
  assert.equal(good.ok, true);
  if (good.ok) assert.equal((good.data as { status: string }).status, "adopted");
  assert.deepEqual(success.confirmed, ["grant-1"]);
  for (const payload of [{ op: "confirm" }, { op: "confirm", actionId: " bad" }, { op: "confirm", actionId: "x".repeat(129) }, { op: "other" }, [], {}]) {
    const result = await success.handler(payload);
    assert.equal(result.ok, false);
  }
  const conflict = fixture({ status: "conflict" });
  const denied = await conflict.handler({ op: "confirm", actionId: "grant-used" });
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error.code, "REQUEST_CONFLICT");
  const unknown = fixture({ status: "indeterminate", message: "保存结果不确定。" });
  const failed = await unknown.handler({ op: "confirm", actionId: "grant-failed" });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.error.code, "CONFIRM_RETRY_REQUIRED");
    assert.match(failed.error.message, /不确定/);
  }
});
