import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { StoryCheckpointStore, type CheckpointPayload } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService,
  DELEGATES_STORAGE_KEY,
  delegateCheckpointKey,
  type BackgroundDelegate,
} from "../apps/desktop/src/main/background-delegate.ts";

const ACCOUNT = "acct_h2_crash";
const NOW = "2026-12-23T01:30:00.000Z";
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
