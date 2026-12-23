import test from "node:test";
import assert from "node:assert/strict";
import { HostGrantLedger } from "../packages/core/src/agent-host/grant-ledger.ts";
import { DshActionCoordinator } from "../apps/desktop/src/main/dsh-action-coordinator.ts";

const active = { id: "delegate-A", draftId: "隔离委托甲", platform: "xiaohongshu", status: "active" };

function fixture(overrides: Partial<{ account: string | null; ttlMs: number }> = {}) {
  let now = 100_000;
  let account = overrides.account === undefined ? "account-A" : overrides.account;
  let target: typeof active | null = active;
  const pauseCalls: string[] = [];
  let grantSequence = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `grant-fixture-${++grantSequence}` });
  const coordinator = new DshActionCoordinator({
    ledger,
    now: () => now,
    idFactory: () => "proposal-fixture-1",
    ttlMs: overrides.ttlMs ?? 60_000,
    currentAccountId: async () => account,
    findDelegate: async (id) => target && id === target.id ? target : null,
    pauseDelegate: async (id) => {
      pauseCalls.push(id);
      if (target && id === target.id && target.status === "active") target = { ...target, status: "paused" };
      return target;
    },
    resumeDelegate: async (id) => {
      if (!target || id !== target.id || (target.status !== "paused" && target.status !== "stopped")) return null;
      target = { ...target, status: "active" };
      return target;
    },
    revokeDelegate: async (id) => {
      if (!target || id !== target.id || !["active", "paused", "stopped"].includes(target.status)) return null;
      target = { ...target, status: "revoked" };
      return target;
    },
  });
  return {
    coordinator, ledger, pauseCalls,
    setAccount: (value: string | null) => { account = value; },
    setTarget: (value: typeof active | null) => { target = value; },
    advance: (ms: number) => { now += ms; },
  };
}

test("model bridge can only propose an exact active delegate; proposal does not write or issue a grant", async () => {
  const f = fixture();
  const changes: unknown[] = [];
  f.coordinator.setListener((value) => changes.push(value));
  assert.deepEqual(await f.coordinator.proposeDelegatePause({ id: "delegate-A" }), {
    status: "confirmation_required", actionId: "proposal-fixture-1", kind: "delegate.pause", title: "暂停后台委托「隔离委托甲」",
    summary: "平台 xiaohongshu · 当前状态 active · 确认后停止继续执行；不会发布内容。", expiresAt: new Date(160_000).toISOString(),
  });
  assert.deepEqual(f.pauseCalls, []);
  assert.equal(f.ledger.pendingCount(), 0);
  const safe = JSON.stringify(f.coordinator.confirmation());
  assert.ok(!safe.includes("account-A") && !safe.includes("delegate-A") && !safe.includes("digest"));
  assert.equal(changes.length, 1);
  assert.deepEqual(await f.coordinator.proposeDelegatePause({ id: "../other" }), { status: "invalid_request" });
  assert.deepEqual(await f.coordinator.proposeDelegatePause({ id: "delegate-A", accountId: "account-B" }), {
    status: "confirmation_required", actionId: "proposal-fixture-1", kind: "delegate.pause", title: "暂停后台委托「隔离委托甲」",
    summary: "平台 xiaohongshu · 当前状态 active · 确认后停止继续执行；不会发布内容。", expiresAt: new Date(160_000).toISOString(),
  });
  f.setTarget({ ...active, status: "paused" });
  f.coordinator.revokeAll();
  assert.deepEqual(await f.coordinator.proposeDelegatePause({ id: "delegate-A" }), { status: "not_applicable", currentStatus: "paused" });
  f.setTarget({ ...active, id: "other" });
  assert.deepEqual(await f.coordinator.proposeDelegatePause({ id: "delegate-A" }), { status: "not_found" });
});

test("only confirm issues then consumes one exact grant and performs one pause; replay is ineffective", async () => {
  const f = fixture();
  await f.coordinator.proposeDelegatePause({ id: active.id });
  const first = await f.coordinator.confirm("proposal-fixture-1");
  assert.equal(first.ok, true);
  if (first.ok) {
    assert.match(first.notice, /已暂停后台委托/);
    assert.equal(first.delegate.status, "paused");
  }
  assert.deepEqual(f.pauseCalls, [active.id]);
  assert.equal(f.ledger.pendingCount(), 0, "issued grant is consumed, not left reusable");
  assert.equal(f.coordinator.confirmation(), null);
  const replay = await f.coordinator.confirm("proposal-fixture-1");
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.code, "CONFIRMATION_NOT_AVAILABLE");
  assert.equal(f.pauseCalls.length, 1);
});

test("account changes, expiry and dismissal invalidate proposals before any grant or write", async () => {
  const f = fixture({ ttlMs: 1000 });
  await f.coordinator.proposeDelegatePause({ id: active.id });
  f.setAccount("account-B");
  const switched = await f.coordinator.confirm("proposal-fixture-1");
  assert.equal(switched.ok, false);
  if (!switched.ok) assert.equal(switched.code, "CONFIRMATION_ACCOUNT_CHANGED");
  assert.equal(f.ledger.pendingCount(), 0);
  assert.deepEqual(f.pauseCalls, []);

  f.setAccount("account-A");
  await f.coordinator.proposeDelegatePause({ id: active.id });
  f.advance(1000);
  const expired = await f.coordinator.confirm("proposal-fixture-1");
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, "CONFIRMATION_NOT_AVAILABLE");
  assert.equal(f.ledger.pendingCount(), 0);
  assert.deepEqual(f.pauseCalls, []);

  await f.coordinator.proposeDelegatePause({ id: active.id });
  assert.equal(f.coordinator.dismiss("proposal-fixture-1"), true);
  assert.equal(f.coordinator.confirmation(), null);
  assert.equal((await f.coordinator.confirm("proposal-fixture-1")).ok, false);
  assert.deepEqual(f.pauseCalls, []);
});

test("resume and revoke require their own explicit confirmation and only act on eligible states", async () => {
  const f = fixture();
  await f.coordinator.proposeDelegatePause({ id: active.id });
  assert.equal((await f.coordinator.confirm("proposal-fixture-1")).ok, true);
  const paused = f.coordinator;
  const resume = await paused.proposeDelegateResume({ id: active.id });
  assert.equal(resume.status, "confirmation_required");
  assert.equal(resume.kind, "delegate.resume");
  assert.equal(resume.title, "恢复后台委托「隔离委托甲」");
  assert.match(String(resume.summary), /可能继续调用模型并产生用量/);
  assert.equal(paused.confirmation()?.kind, "delegate.resume");
  const resumed = await paused.confirm("proposal-fixture-1");
  assert.equal(resumed.ok, true);
  if (resumed.ok) {
    assert.equal(resumed.delegate.status, "active");
    assert.match(resumed.notice, /已恢复后台委托/);
  }
  const revoke = await paused.proposeDelegateRevoke({ id: active.id });
  assert.equal(revoke.status, "confirmation_required");
  assert.equal(revoke.kind, "delegate.revoke");
  assert.match(String(revoke.summary), /不可恢复/);
  const revoked = await paused.confirm("proposal-fixture-1");
  assert.equal(revoked.ok, true);
  if (revoked.ok) {
    assert.equal(revoked.delegate.status, "revoked");
    assert.match(revoked.notice, /已撤销后台委托/);
  }
  assert.equal((await paused.proposeDelegateResume({ id: active.id })).status, "not_applicable");
  assert.deepEqual(await paused.proposeDelegateRevoke({ id: active.id }), { status: "not_applicable", currentStatus: "revoked" });
  assert.equal(paused.confirmation(), null);
  assert.equal(f.ledger.pendingCount(), 0);
});

test("task cancellation only proposes, uses its own kind and grant, and removes the schedule after confirmation", async () => {
  let now = 200_000;
  let account = "account-A";
  let schedule: { id: string; draftId: string; platform: string; status: string } | null = {
    id: "schedule-A", draftId: "隔离排期甲", platform: "xiaohongshu", status: "scheduled",
  };
  const removed: string[] = [];
  let grantSequence = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `task-grant-${++grantSequence}` });
  const coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "task-proposal-1", ttlMs: 60_000,
    currentAccountId: async () => account,
    findDelegate: async () => null,
    pauseDelegate: async () => { throw new Error("cross-kind pause must not reach delegate service"); },
    findSchedule: async (id) => schedule && schedule.id === id ? schedule : null,
    cancelSchedule: async (id) => {
      if (!schedule || schedule.id !== id) return null;
      removed.push(id);
      const previous = schedule;
      schedule = null;
      return { ...previous, status: "cancelled" };
    },
  });
  const response = await coordinator.proposeTaskCancel({ id: "schedule-A" });
  assert.deepEqual(response, {
    status: "confirmation_required", actionId: "task-proposal-1", kind: "task.cancel", title: "取消任务「隔离排期甲」",
    summary: "排期 xiaohongshu · 当前状态 scheduled · 取消后从排期移除，不删除作品、不影响已生成草稿、不发布内容。",
    expiresAt: new Date(260_000).toISOString(),
  });
  assert.deepEqual(removed, []);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal(coordinator.confirmation()?.kind, "task.cancel");
  assert.equal((await coordinator.proposeDelegatePause({ id: "schedule-A" })).kind, "task.cancel", "another action cannot replace the pending confirmation");
  const confirmed = await coordinator.confirm("task-proposal-1");
  assert.equal(confirmed.ok, true);
  if (confirmed.ok) {
    assert.match(confirmed.notice, /已取消排期/);
    assert.equal(confirmed.delegate.status, "cancelled");
  }
  assert.deepEqual(removed, ["schedule-A"]);
  assert.equal(ledger.pendingCount(), 0);
  assert.deepEqual(await coordinator.proposeTaskCancel({ id: "schedule-A" }), { status: "not_found" });
  schedule = { id: "schedule-B", draftId: "已完成排期", platform: "x", status: "completed" };
  assert.deepEqual(await coordinator.proposeTaskCancel({ id: "schedule-B" }), { status: "not_applicable", currentStatus: "completed" });
  account = "account-B";
  coordinator.revokeAll();
  assert.equal(coordinator.confirmation(), null);
});

test("a transition that returns the wrong resulting state is not reported as successful", async () => {
  let now = 300_000;
  let grantSequence = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `race-grant-${++grantSequence}` });
  const coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "race-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A",
    findDelegate: async (id) => id === "delegate-race" ? { ...active, id, status: "active" } : null,
    pauseDelegate: async (id) => ({ ...active, id, status: "stopped" }),
  });
  await coordinator.proposeDelegatePause({ id: "delegate-race" });
  const outcome = await coordinator.confirm("race-proposal");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.code, "ACTION_NOT_APPLIED");
    assert.match(outcome.message, /未确认该操作生效/);
  }
  assert.equal(ledger.pendingCount(), 0, "one-shot grant was consumed and cannot be retried automatically");
  assert.equal(coordinator.confirmation(), null);
  now += 1;
  assert.equal((await coordinator.confirm("race-proposal")).ok, false);
});

test("delegate creation is only proposed until explicit confirmation starts it once", async () => {
  let now = 400_000;
  const created: Array<Record<string, unknown>> = [];
  let seq = 0;
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `create-grant-${++seq}` });
  const coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "create-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A",
    findDelegate: async () => null,
    createDelegate: async (_id, params) => {
      const input = params as { draftId: string; platform: string };
      created.push(input);
      return { id: "delegate-created", draftId: input.draftId, platform: input.platform, status: "active" };
    },
  });
  assert.deepEqual(await coordinator.proposeDelegateCreate({ draftId: "隔离故事R38", platform: "xiaohongshu" }), {
    status: "confirmation_required", actionId: "create-proposal", kind: "delegate.create",
    title: "创建后台委托「隔离故事R38」",
    summary: "新建 xiaohongshu 后台委托草稿执行；确认后启动官方 DSH 并可能调用模型产生用量，不发布、不自动批准。",
    expiresAt: new Date(460_000).toISOString(),
  });
  assert.deepEqual(created, []);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal(coordinator.confirmation()?.kind, "delegate.create");
  const done = await coordinator.confirm("create-proposal");
  assert.equal(done.ok, true);
  if (done.ok) {
    assert.equal(done.delegate.status, "active");
    assert.match(done.notice, /已创建并启动后台委托/);
  }
  assert.deepEqual(created, [{ draftId: "隔离故事R38", platform: "xiaohongshu" }]);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal((await coordinator.confirm("create-proposal")).ok, false);
  assert.equal(created.length, 1);
  assert.deepEqual(await coordinator.proposeDelegateCreate({ draftId: "bad\nvalue", platform: "x" }), { status: "invalid_request" });
  now += 1;
  assert.equal(created.length, 1);
});

test("work approval is bound to exact revision and only marks approved after confirmation", async () => {
  let now = 500_000;
  let approval = "unapproved";
  let seq = 0;
  const calls: Array<Record<string, unknown>> = [];
  const ledger = new HostGrantLedger({ now: () => now, idFactory: () => `approve-grant-${++seq}` });
  const coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "approve-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A", findDelegate: async () => null,
    prepareWorkApprove: async (input) => input.workId === "work-A" && input.revision === 2 && approval === "unapproved"
      ? { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: approval, revision: 2, detail: "批准 r2，不修改不发布。" } : null,
    approveWork: async (id, params) => {
      calls.push({ id, ...(params as object) });
      if (approval !== "unapproved") return null;
      approval = "approved";
      return { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "approved", revision: 2 };
    },
  });
  assert.deepEqual(await coordinator.proposeWorkApprove({ workId: "work-A", edition: "xhs", revision: 3 }), { status: "not_applicable" });
  const proposal = await coordinator.proposeWorkApprove({ workId: "work-A", edition: "xhs", revision: 2 });
  assert.equal(proposal.kind, "work.approve");
  assert.match(String(proposal.title), /版本 r2/);
  assert.equal(approval, "unapproved");
  assert.equal(ledger.pendingCount(), 0);
  assert.deepEqual(calls, []);
  const done = await coordinator.confirm("approve-proposal");
  assert.equal(done.ok, true);
  assert.equal(approval, "approved");
  assert.deepEqual(calls, [{ id: "work-A", edition: "xhs", revision: 2, expectedRevision: 2 }]);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal((await coordinator.confirm("approve-proposal")).ok, false);
  assert.equal(calls.length, 1);
});

test("work edit binds exact proposed body into one confirmed transition", async () => {
  let now = 600_000;
  let edited = false;
  const calls: unknown[] = [];
  let ledger: HostGrantLedger;
  let coordinator: DshActionCoordinator;
  ledger = new HostGrantLedger({ now: () => now, idFactory: () => "edit-grant" });
  coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "edit-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A", findDelegate: async () => null,
    prepareWorkEdit: async (input) => input.revision === 2 && input.text === "新的故事正文"
      ? { id: "work-A", draftId: "隔离故事", platform: "小红书图文", status: "approved", revision: 2, detail: "r2 → r3；将正文改为「新的故事正文」；批准重置为未批准，不发布。" } : null,
    editWork: async (id, params) => {
      calls.push({ id, ...(params as object) });
      if (edited) return null;
      edited = true;
      return { id: "work-A", draftId: "隔离故事", platform: "小红书图文", status: "edited", revision: 3 };
    },
  });
  assert.deepEqual(await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 2, text: " 新" }), { status: "invalid_request" });
  const proposal = await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 2, text: "新的故事正文" });
  assert.equal(proposal.kind, "work.edit");
  assert.match(String(proposal.summary), /新的故事正文/);
  assert.equal(edited, false);
  assert.equal(ledger.pendingCount(), 0);
  assert.deepEqual(calls, []);
  const done = await coordinator.confirm("edit-proposal");
  assert.equal(done.ok, true);
  assert.equal(edited, true);
  assert.deepEqual(calls, [{ id: "work-A", edition: "xhs", field: "body", revision: 2, text: "新的故事正文", expectedRevision: 2 }]);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal((await coordinator.confirm("edit-proposal")).ok, false);
  assert.equal(calls.length, 1);
  now += 1;
});

test("completed delegate candidate is bound verbatim into the one approved work edit", async () => {
  let now = 700_000;
  const candidate = "DSH-已验证候选：保持原样，不截断。";
  const calls: unknown[] = [];
  let ledger: HostGrantLedger;
  let coordinator: DshActionCoordinator;
  ledger = new HostGrantLedger({ now: () => now, idFactory: () => "import-grant" });
  coordinator = new DshActionCoordinator({
    ledger, now: () => now, idFactory: () => "import-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A", findDelegate: async () => null,
    prepareWorkEdit: async (input) => input.field === "delegateDraft" && input.revision === 5 && input.delegateId === "delegate-R38"
      ? { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "unapproved", revision: 5, digestText: candidate,
          detail: "r5 → r6；将已完成候选全文写入正文：「DSH-已验证候选：保持原样，不截断。」；不截断、不发布。" } : null,
    editWork: async (id, params) => {
      calls.push({ id, ...(params as object) });
      const source = params as Record<string, unknown>;
      return source.sourceSummary === candidate
        ? { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "edited", revision: 6 }
        : null;
    },
  });
  assert.deepEqual(await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 5, field: "delegateDraft", delegateId: "bad id" }), { status: "invalid_request" });
  const proposal = await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 5, field: "delegateDraft", delegateId: "delegate-R38" });
  assert.equal(proposal.kind, "work.edit");
  assert.match(String(proposal.title), /写入后台候选.*正文/);
  assert.match(String(proposal.summary), /DSH-已验证候选：保持原样，不截断/);
  assert.equal(calls.length, 0);
  assert.equal(ledger.pendingCount(), 0);
  const done = await coordinator.confirm("import-proposal");
  assert.equal(done.ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls, [{
    id: "work-A", edition: "xhs", field: "delegateDraft", revision: 5, delegateId: "delegate-R38",
    expectedRevision: 5, sourceSummary: candidate,
  }]);
  assert.equal(ledger.pendingCount(), 0);
  assert.equal((await coordinator.confirm("import-proposal")).ok, false);
  assert.equal(calls.length, 1);
  now += 1;
});

test("card caption edit binds card id and exact caption to one confirmation", async () => {
  let now = 800_000;
  const calls: unknown[] = [];
  const coordinator = new DshActionCoordinator({
    ledger: new HostGrantLedger({ now: () => now, idFactory: () => "caption-grant" }),
    now: () => now, idFactory: () => "caption-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A", findDelegate: async () => null,
    prepareWorkEdit: async (input) => input.field === "caption" && input.cardId === "card-1" && input.caption === "精确新文案"
      ? { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "unapproved", revision: 6, detail: "只改 card-1 为「精确新文案」，r6→r7。" } : null,
    editWork: async (id, params) => {
      calls.push({ id, ...(params as object) });
      return { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "edited", revision: 7 };
    },
  });
  assert.deepEqual(await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 6, field: "caption", cardId: "bad id", caption: "精确新文案" }), { status: "invalid_request" });
  const proposal = await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 6, field: "caption", cardId: "card-1", caption: "精确新文案" });
  assert.equal(proposal.kind, "work.edit");
  assert.match(String(proposal.title), /卡片文案/);
  assert.match(String(proposal.summary), /精确新文案/);
  assert.equal(calls.length, 0);
  assert.equal((await coordinator.confirm("caption-proposal")).ok, true);
  assert.deepEqual(calls, [{ id: "work-A", edition: "xhs", field: "caption", revision: 6, caption: "精确新文案", expectedRevision: 6, cardId: "card-1" }]);
  assert.equal((await coordinator.confirm("caption-proposal")).ok, false);
  assert.equal(calls.length, 1);
});

test("card title edit requires an observed card id and binds exact title once", async () => {
  let now = 900_000;
  const calls: unknown[] = [];
  const coordinator = new DshActionCoordinator({
    ledger: new HostGrantLedger({ now: () => now, idFactory: () => "card-title-grant" }),
    now: () => now, idFactory: () => "card-title-proposal", ttlMs: 60_000,
    currentAccountId: async () => "account-A", findDelegate: async () => null,
    prepareWorkEdit: async (input) => input.field === "cardTitle" && input.cardId === "card-1" && input.title === "精确新标题"
      ? { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "unapproved", revision: 7, detail: "只改 card-1 标题为「精确新标题」，r7→r8。" } : null,
    editWork: async (id, params) => {
      calls.push({ id, ...(params as object) });
      return { id: "work-A", draftId: "隔离作品", platform: "小红书图文", status: "edited", revision: 8 };
    },
  });
  assert.deepEqual(await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 7, field: "cardTitle", cardId: "bad id", title: "精确新标题" }), { status: "invalid_request" });
  const proposal = await coordinator.proposeWorkEdit({ workId: "work-A", edition: "xhs", revision: 7, field: "cardTitle", cardId: "card-1", title: "精确新标题" });
  assert.equal(proposal.kind, "work.edit");
  assert.match(String(proposal.title), /卡片标题/);
  assert.match(String(proposal.summary), /精确新标题/);
  assert.equal(calls.length, 0);
  assert.equal((await coordinator.confirm("card-title-proposal")).ok, true);
  assert.deepEqual(calls, [{ id: "work-A", edition: "xhs", field: "cardTitle", revision: 7, title: "精确新标题", expectedRevision: 7, cardId: "card-1" }]);
  assert.equal((await coordinator.confirm("card-title-proposal")).ok, false);
  assert.equal(calls.length, 1);
});
