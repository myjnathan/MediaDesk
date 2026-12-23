import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { HarnessSession } from "../packages/core/src/harness/index.ts";
import { StoryCheckpointStore, type CheckpointPayload } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService,
  DELEGATES_STORAGE_KEY,
  delegateCheckpointKey,
  type BackgroundDelegate,
} from "../apps/desktop/src/main/background-delegate.ts";
import { delegateHarnessSessionId } from "../apps/desktop/src/main/background-delegate-session.ts";

const ACCOUNT = "acct_h2_crash";
const NOW = "2026-12-23T01:30:00.000Z";
const sandbox = { mode: "read-only" as const, workspaceRoot: process.cwd() };

async function rawDelegateSession(storage: MemoryStorageDriver, delegate: BackgroundDelegate) {
  return HarnessSession.create(storage, {
    id: delegateHarnessSessionId(delegate),
    goal: `后台委托：${delegate.draftId}`,
    accountId: delegate.accountId,
    steps: [
      { id: "research", title: "候选取材", action: "research" },
      { id: "draft", title: "候选摘要", action: "draft" },
    ],
    sandbox,
  }, new Date(NOW));
}

test("restart reuses a saved completed checkpoint when Harness was interrupted before its complete event", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const delegate = {
    id: "crash-after-checkpoint", accountId: ACCOUNT, draftId: "恢复已完成研究", platform: "xiaohongshu",
    status: "active", candidateAlerts: false, createdAt: NOW, updatedAt: NOW,
  };
  await storage.writeJson(DELEGATES_STORAGE_KEY, [delegate]);
  const key = delegateCheckpointKey(delegate, "research");
  const operation = checkpoints.beginOperation(key);
  assert.equal(checkpoints.resolveOperation(key, operation, {
    sources: [{ title: "已保存来源", snippet: "摘要", url: "https://example.org/source" }],
    query: "留白", notice: "已核对", context: "旧上下文",
  }), true);
  const session = await HarnessSession.create(storage, {
    id: delegateHarnessSessionId(delegate),
    goal: "后台委托恢复",
    accountId: ACCOUNT,
    steps: [
      { id: "research", title: "候选取材", action: "research" },
      { id: "draft", title: "候选摘要", action: "draft" },
    ],
    sandbox,
  }, new Date(NOW));
  await session.append({ type: "step.started", stepId: "research", operationId: "interrupted-op" }, new Date(NOW));

  const calls: string[] = [];
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step, prior }) => {
      calls.push(step);
      assert.equal(step, "draft", "saved done research must not call the model/runner again");
      assert.equal(prior?.context, "旧上下文", "reused checkpoint must supply saved prior context");
      return { candidateTitle: "恢复候选", candidateSummary: "恢复摘要" };
    },
  });
  await service.resumeOnLaunch();
  await service.waitForIdle();
  assert.deepEqual(calls, ["draft"]);
  const list = await service.list();
  assert.equal(list[0]?.status, "completed", `restart should finish using saved checkpoint: ${list[0]?.lastError ?? ""}`);
  const after = await HarnessSession.load(storage, delegateHarnessSessionId(delegate));
  assert.equal(after.snapshot().status, "completed");
  assert.deepEqual(after.snapshot().steps.map((step) => step.status), ["completed", "completed"]);
  assert.deepEqual(after.snapshot().steps[0]?.result, { reusedFromCheckpoint: true });
});

test("restart backfills candidate title and summary when Harness draft completed before delegate projection", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const delegate: BackgroundDelegate = {
    id: "crash-after-draft-complete", accountId: ACCOUNT, draftId: "退回主题名", platform: "xiaohongshu",
    status: "active", candidateAlerts: true, createdAt: NOW, updatedAt: NOW,
  };
  await storage.writeJson(DELEGATES_STORAGE_KEY, [delegate]);
  const session = await rawDelegateSession(storage, delegate);
  await session.append({ type: "step.started", stepId: "research", operationId: "op-research" }, new Date(NOW));
  await session.append({ type: "step.completed", stepId: "research", operationId: "op-research",
    data: { result: { sources: [{ title: "来源", snippet: "摘要", url: "https://example.org/source" }], query: "留白" } } }, new Date(NOW));
  await session.append({ type: "step.started", stepId: "draft", operationId: "op-draft" }, new Date(NOW));
  await session.append({ type: "step.completed", stepId: "draft", operationId: "op-draft",
    data: { result: { candidateTitle: "已生成候选标题", candidateSummary: "已生成候选摘要" } } }, new Date(NOW));
  assert.equal(session.snapshot().status, "completed");

  let calls = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async () => { calls += 1; return { candidateTitle: "不应重跑", candidateSummary: "不应重跑" }; },
  });
  await service.resumeOnLaunch();
  await service.waitForIdle();
  const done = (await service.list())[0]!;
  assert.equal(calls, 0, "completed Harness draft must not call runner again");
  assert.equal(done.status, "completed");
  assert.equal(done.candidateTitle, "已生成候选标题");
  assert.equal(done.candidateSummary, "已生成候选摘要");
});

test("restart backfills candidate projection when a done draft checkpoint is reused from a blocked Harness", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const delegate: BackgroundDelegate = {
    id: "crash-during-draft-reuse", accountId: ACCOUNT, draftId: "复用主题", platform: "xiaohongshu",
    status: "active", candidateAlerts: true, createdAt: NOW, updatedAt: NOW,
  };
  await storage.writeJson(DELEGATES_STORAGE_KEY, [delegate]);
  const payloads: Array<["research" | "draft", CheckpointPayload]> = [
    ["research", {
      sources: [{ title: "来源", snippet: "摘要", url: "https://example.org/source" }], query: "留白",
    }],
    ["draft", { notice: "检查点里的候选摘要", context: "检查点里的候选标题" }],
  ];
  for (const [step, payload] of payloads) {
    const key = delegateCheckpointKey(delegate, step);
    const op = checkpoints.beginOperation(key);
    assert.equal(checkpoints.resolveOperation(key, op, payload), true);
  }
  const session = await rawDelegateSession(storage, delegate);
  await session.append({ type: "step.started", stepId: "research", operationId: "op-research-reused" }, new Date(NOW));
  await session.append({ type: "step.completed", stepId: "research", operationId: "op-research-reused",
    data: { result: { reusedFromCheckpoint: true } } }, new Date(NOW));
  await session.append({ type: "step.started", stepId: "draft", operationId: "op-draft" }, new Date(NOW));
  await session.append({
    type: "step.unknown", stepId: "draft", operationId: "op-draft",
    data: { error: { code: "HARNESS_INTERRUPTED", message: "中断", unknown: true } },
  });
  assert.equal(session.snapshot().status, "blocked");

  let calls = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async () => { calls += 1; return { candidateTitle: "不应重跑", candidateSummary: "不应重跑" }; },
  });
  await service.resumeOnLaunch();
  await service.waitForIdle();
  const done = (await service.list())[0]!;
  assert.equal(calls, 0, "done draft checkpoint reuse must not call runner");
  assert.equal(done.status, "completed");
  assert.equal(done.candidateTitle, "检查点里的候选标题");
  assert.equal(done.candidateSummary, "检查点里的候选摘要");
});

test("a failed candidate notification stays pending and is delivered once without a completion rerun", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let runnerCalls = 0;
  const runner = async ({ step }: { step: string }) => {
    runnerCalls += 1;
    if (step === "research") return { sources: [], query: null, notice: "", context: "" };
    return { candidateTitle: "通知候选标题", candidateSummary: "通知候选摘要" };
  };
  const errors: unknown[] = [];
  const first = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: async () => { throw new Error("系统通知通道暂不可用"); },
    onError: (error) => { errors.push(error); },
  });
  const created = await first.create({ draftId: "提醒恢复主题", platform: "xiaohongshu", candidateAlerts: true });
  await first.waitForIdle();
  assert.equal(errors.length, 1);
  let stored = (await first.list())[0]!;
  assert.equal(stored.status, "completed");
  assert.equal(stored.alertedAt, undefined, "failed delivery must not mark the candidate as alerted");
  assert.equal(stored.alertPending, true, "failed delivery must remain in the persistent outbox");
  assert.equal(runnerCalls, 2);

  const delivered: Array<Record<string, unknown>> = [];
  const second = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: (alert) => { delivered.push(alert as unknown as Record<string, unknown>); },
  });
  await second.resumeOnLaunch();
  await second.waitForIdle();
  assert.equal(runnerCalls, 2, "pending alert recovery must not rerun research/draft");
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0]?.id, `background-delegate:${created.id}`);
  assert.match(String(delivered[0]?.body ?? ""), /通知候选标题/);
  stored = (await second.list())[0]!;
  assert.equal(stored.alertPending, undefined);
  assert.equal(typeof stored.alertedAt, "string");

  const third = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: (alert) => { delivered.push(alert as unknown as Record<string, unknown>); },
  });
  await third.resumeOnLaunch();
  await third.waitForIdle();
  assert.equal(delivered.length, 1, "delivered alerts must not repeat on later launches");
  assert.equal(runnerCalls, 2);
});

test("muting a pending alert before delivery cancels the notification", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const pending: BackgroundDelegate = {
    id: "mute-before-delivery", accountId: ACCOUNT, draftId: "待提醒主题", platform: "xiaohongshu",
    status: "completed", candidateAlerts: true, candidateTitle: "待提醒候选", candidateSummary: "摘要",
    alertPending: true, createdAt: NOW, updatedAt: NOW,
  };
  await storage.writeJson(DELEGATES_STORAGE_KEY, [pending]);
  let accountCalls = 0;
  let reachedDeliveryCheck!: () => void;
  const atDeliveryCheck = new Promise<void>((resolve) => { reachedDeliveryCheck = resolve; });
  let releaseDeliveryCheck!: () => void;
  const gate = new Promise<void>((resolve) => { releaseDeliveryCheck = resolve; });
  let notifications = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints,
    accountId: async () => {
      accountCalls += 1;
      if (accountCalls === 4) {
        reachedDeliveryCheck();
        await gate;
      }
      return ACCOUNT;
    },
    runner: async () => undefined,
    notify: async () => { notifications += 1; },
  });
  const launching = service.resumeOnLaunch();
  await atDeliveryCheck;
  const muted = await service.setCandidateAlerts(pending.id, false);
  assert.equal(muted?.alertPending, undefined);
  releaseDeliveryCheck();
  await launching;
  await service.waitForIdle();
  assert.equal(notifications, 0, "a committed mute must prevent a pending alert from being shown");
});

test("ack persistence failure rolls back memory and reuses a stable alert id for adapter dedupe", async () => {
  const base = new MemoryStorageDriver();
  let failAckWrite = true;
  const storage = {
    readJson: <T>(key: string) => base.readJson<T>(key),
    readText: (key: string) => base.readText(key),
    exists: (key: string) => base.exists(key),
    writeText: (key: string, content: string) => base.writeText(key, content),
    writeJson: async (key: string, value: unknown) => {
      if (key === DELEGATES_STORAGE_KEY && failAckWrite) {
        failAckWrite = false;
        throw new Error("确认状态写盘失败");
      }
      return base.writeJson(key, value);
    },
  };
  const checkpoints = new StoryCheckpointStore(Date.now);
  const pending: BackgroundDelegate = {
    id: "ack-failure-alert", accountId: ACCOUNT, draftId: "确认失败主题", platform: "xiaohongshu",
    status: "completed", candidateAlerts: true, candidateTitle: "确认失败候选", candidateSummary: "摘要",
    alertPending: true, createdAt: NOW, updatedAt: NOW,
  };
  await base.writeJson(DELEGATES_STORAGE_KEY, [pending]);
  const shown = new Set<string>();
  const delivered: string[] = [];
  let notifyCalls = 0;
  const notify = (alert: { id: string }) => {
    notifyCalls += 1;
    if (shown.has(alert.id)) return;
    shown.add(alert.id);
    delivered.push(alert.id);
  };
  const errors: unknown[] = [];
  const first = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner: async () => undefined,
    notify, onError: (error) => { errors.push(error); },
  });
  await first.resumeOnLaunch();
  await first.waitForIdle();
  assert.equal(errors.length, 1);
  const restored = (await first.list())[0]!;
  assert.equal(restored.alertPending, true, "failed ack save must restore in-memory pending state");
  assert.equal(restored.alertedAt, undefined);
  assert.deepEqual(delivered, ["background-delegate:ack-failure-alert"]);

  const second = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner: async () => undefined, notify,
  });
  await second.resumeOnLaunch();
  await second.waitForIdle();
  assert.equal(notifyCalls, 2, "retry reaches adapter with the same stable id");
  assert.deepEqual(delivered, ["background-delegate:ack-failure-alert"], "adapter dedupes repeated alert id");
  const done = (await second.list())[0]!;
  assert.equal(done.alertPending, undefined);
  assert.equal(typeof done.alertedAt, "string");
});

test("revoking a candidate with a pending alert clears it atomically in the returned and stored record", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const pending: BackgroundDelegate = {
    id: "revoke-pending-alert", accountId: ACCOUNT, draftId: "撤权待提醒", platform: "xiaohongshu",
    status: "completed", candidateAlerts: true, candidateTitle: "不该提醒", candidateSummary: "摘要",
    alertPending: true, createdAt: NOW, updatedAt: NOW,
  };
  await storage.writeJson(DELEGATES_STORAGE_KEY, [pending]);
  let notifications = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner: async () => undefined,
    notify: async () => { notifications += 1; },
  });
  const revoked = await service.revoke(pending.id);
  assert.equal(revoked?.status, "revoked");
  assert.equal(revoked?.alertPending, undefined, "revoke result must not announce a stale pending alert");
  assert.equal((await service.list())[0]?.alertPending, undefined);
  await service.resumeOnLaunch();
  await service.waitForIdle();
  assert.equal(notifications, 0);
});

test("a failed completion save rolls back completed state so stop reports an error and restart delivers the alert once", async () => {
  const base = new MemoryStorageDriver();
  let failCompletion = true;
  const storage = {
    readJson: <T>(key: string) => base.readJson<T>(key),
    readText: (key: string) => base.readText(key),
    exists: (key: string) => base.exists(key),
    writeText: (key: string, content: string) => base.writeText(key, content),
    writeJson: async (key: string, value: unknown) => {
      if (key === DELEGATES_STORAGE_KEY && failCompletion && JSON.stringify(value).includes('"status":"completed"')) {
        failCompletion = false;
        throw new Error("完成状态写盘失败");
      }
      return base.writeJson(key, value);
    },
  };
  const checkpoints = new StoryCheckpointStore(Date.now);
  const notifications: string[] = [];
  const runner = async ({ step }: { step: string }) => {
    if (step === "research") return { sources: [], query: null, notice: "", context: "" };
    return { candidateTitle: "完成失败候选", candidateSummary: "摘要" };
  };
  const first = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: (alert) => { notifications.push(alert.id); },
  });
  const created = await first.create({ draftId: "完成失败主题", platform: "xiaohongshu", candidateAlerts: true });
  await first.waitForIdle();
  const failed = (await first.list())[0]!;
  assert.equal(failed.status, "stopped");
  assert.match(failed.lastError ?? "", /完成状态写盘失败/);
  assert.equal(failed.candidateTitle, "完成失败候选");
  assert.equal(failed.alertPending, undefined);
  assert.equal(notifications.length, 0);
  assert.equal(await base.exists(DELEGATES_STORAGE_KEY), true);

  const second = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: (alert) => { notifications.push(alert.id); },
  });
  await second.resumeOnLaunch();
  await second.waitForIdle();
  const recovered = (await second.list())[0]!;
  assert.equal(recovered.status, "completed");
  assert.equal(recovered.candidateTitle, "完成失败候选");
  assert.equal(recovered.alertPending, undefined);
  assert.deepEqual(notifications, [`background-delegate:${created.id}`]);
});
