import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { BackgroundDelegateService } from "../apps/desktop/src/main/background-delegate.ts";
import { delegateHarnessSessionId } from "../apps/desktop/src/main/background-delegate-session.ts";
import { delegateStatusText, harnessObservationText, isNativePausePending } from "../apps/desktop/src/renderer-react/domain/tasks.ts";
import { createDelegatePoller } from "../apps/desktop/src/renderer-react/domain/delegate-poll.ts";

const ACCOUNT = "acct_observe";

test("delegate observation returns real running and completed Harness steps for the task UI", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let entered: () => void = () => undefined;
  let release: () => void = () => undefined;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step }) => {
      if (step === "research") {
        entered();
        await gate;
        return { sources: [], query: null, notice: "已核对", context: "上下文" };
      }
      return { candidateTitle: "可观察候选", candidateSummary: "可观察摘要" };
    },
  });
  try {
    const created = await service.create({ draftId: "真实状态", platform: "xiaohongshu" });
    await started;
    const running = (await service.listObserved())[0]!;
    assert.equal(running.harness?.status, "running");
    assert.deepEqual(running.harness?.steps.map((step) => [step.id, step.status, step.attempts]), [
      ["research", "running", 1], ["draft", "queued", 0],
    ]);
    assert.match(harnessObservationText(running.harness), /Harness 运行中.*候选取材 执行中.*候选摘要 排队/);
    release();
    await service.waitForIdle();
    const completed = (await service.listObserved())[0]!;
    assert.equal(completed.id, created.id);
    assert.equal(completed.harness?.status, "completed");
    assert.deepEqual(completed.harness?.steps.map((step) => step.status), ["completed", "completed"]);
    assert.equal(harnessObservationText(completed.harness), "Harness 已完成 · 候选取材 完成 → 候选摘要 完成");
  } finally {
    release();
    await service.stopAll();
  }
});

test("delegate observation distinguishes missing and corrupt Harness logs without failing the task list", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step }) => step === "research"
      ? { sources: [], query: null, notice: "已核对", context: "上下文" }
      : { candidateTitle: "候选", candidateSummary: "摘要" },
  });
  const created = await service.create({ draftId: "日志状态", platform: "xiaohongshu" });
  await service.waitForIdle();
  const sessionId = delegateHarnessSessionId(created);
  const key = `harness/sessions/${sessionId}.json`;
  await storage.writeText(key, "{corrupt");
  const observed = (await service.listObserved())[0]!;
  assert.equal(observed.harness?.status, null);
  assert.equal(observed.harness?.unavailable, "HARNESS_CORRUPT_LOG");
  assert.equal(harnessObservationText(observed.harness), "Harness 日志不可读（HARNESS_CORRUPT_LOG）");
  assert.equal(await storage.readText(key), "{corrupt");
  assert.equal(harnessObservationText(undefined), "Harness 状态未提供");
  assert.equal(harnessObservationText(null), "Harness 尚无会话记录");
});

test("task polling ignores old-account and superseded out-of-order responses", async () => {
  const pending: Array<(value: unknown) => void> = [];
  const request = () => new Promise((resolve) => { pending.push(resolve); });
  let shown: unknown;
  const accountA = createDelegatePoller(request, (rows) => { shown = rows; });
  accountA.poll();
  accountA.stop();
  const accountB = createDelegatePoller(request, (rows) => { shown = rows; });
  accountB.poll();
  pending[1]?.(["B"]);
  await Promise.resolve();
  pending[0]?.(["A"]);
  await Promise.resolve();
  assert.deepEqual(shown, ["B"]);
  accountB.poll();
  accountB.poll();
  pending[3]?.(["B-new"]);
  await Promise.resolve();
  pending[2]?.(["B-stale"]);
  await Promise.resolve();
  assert.deepEqual(shown, ["B-new"]);
});

test("native pause with a running paid step is shown as waiting, not as fully idle", () => {
  const harness = {
    status: "paused",
    steps: [
      { id: "research", title: "候选取材", status: "completed", attempts: 1, unknown: false },
      { id: "draft", title: "候选摘要", status: "running", attempts: 1, unknown: false },
    ],
  };
  assert.equal(isNativePausePending(harness), true);
  assert.equal(harnessObservationText(harness),
    "Harness 已暂停（等待当前步骤完成） · 候选取材 完成 → 候选摘要 执行中");
  assert.equal(delegateStatusText({ status: "paused", harness }), "暂停请求已接收 · 等待当前步骤完成");
  assert.equal(isNativePausePending({ ...harness, status: "completed" }), false);
  assert.equal(delegateStatusText({ status: "paused", harness: { ...harness, status: "completed" } }), "已暂停");
  assert.equal(isNativePausePending({ ...harness, unavailable: "HARNESS_CORRUPT_LOG" }), false);
});

test("real service native pause projection stays in waiting feedback until the in-flight step settles", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let markStarted: () => void = () => undefined;
  let release: () => void = () => undefined;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step }) => {
      if (step === "research") return { sources: [], query: null, notice: "已核对", context: "上下文" };
      markStarted();
      await gate;
      return { candidateTitle: "暂停后候选", candidateSummary: "付款步骤已结算" };
    },
  });
  try {
    const created = await service.create({ draftId: "等待反馈", platform: "xiaohongshu" });
    await started;
    await service.pause(created.id);
    const waiting = (await service.listObserved())[0]!;
    assert.equal(waiting.status, "paused");
    assert.equal(isNativePausePending(waiting.harness), true);
    assert.equal(delegateStatusText(waiting), "暂停请求已接收 · 等待当前步骤完成");
    assert.match(harnessObservationText(waiting.harness), /Harness 已暂停（等待当前步骤完成）.*候选摘要 执行中/);
    release();
    await service.waitForIdle();
    const settled = (await service.listObserved())[0]!;
    assert.equal(settled.status, "paused");
    assert.equal(settled.harness?.status, "completed");
    assert.equal(isNativePausePending(settled.harness), false);
    assert.equal(delegateStatusText(settled), "已暂停");
    assert.match(harnessObservationText(settled.harness), /Harness 已完成 · 候选取材 完成 → 候选摘要 完成/);
  } finally {
    release();
    await service.stopAll();
  }
});
