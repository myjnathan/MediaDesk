import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { HarnessRuntime } from "../packages/core/src/harness/index.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService,
} from "../apps/desktop/src/main/background-delegate.ts";
import { delegateHarnessSessionId } from "../apps/desktop/src/main/background-delegate-session.ts";

const ACCOUNT = "acct_harness_driver";

test("production delegate scheduling runs both queued steps through HarnessRuntime.run once", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const driven: string[] = [];
  const originalRun = HarnessRuntime.prototype.run;
  HarnessRuntime.prototype.run = function (id, options) {
    driven.push(id);
    return originalRun.call(this, id, options);
  };
  try {
    const steps: string[] = [];
    const service = new BackgroundDelegateService({
      storage,
      checkpoints,
      accountId: async () => ACCOUNT,
      runner: async ({ step, prior }) => {
        steps.push(step);
        if (step === "research") {
          return { sources: [], query: null, notice: "已核对", context: "研究上下文" };
        }
        assert.equal(prior?.context, "研究上下文");
        return { candidateTitle: "运行时调度候选", candidateSummary: "由 HarnessRuntime 派发两个真实步骤" };
      },
    });
    const created = await service.create({ draftId: "真实调度", platform: "xiaohongshu" });
    await service.waitForIdle();
    assert.deepEqual(driven, [delegateHarnessSessionId(created)], "service must use the real HarnessRuntime");
    assert.deepEqual(steps, ["research", "draft"]);
    const done = (await service.list())[0]!;
    assert.equal(done.status, "completed");
    assert.equal(done.candidateTitle, "运行时调度候选");
  } finally {
    HarnessRuntime.prototype.run = originalRun;
  }
});

test("delegate recovery and explicit confirmation use HarnessRuntime control APIs", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const calls: string[] = [];
  const requeued: string[] = [];
  const originalRecover = HarnessRuntime.prototype.recover;
  const originalCreate = HarnessRuntime.prototype.createSession;
  const originalRequeue = HarnessRuntime.prototype.requeueStep;
  HarnessRuntime.prototype.recover = function (id) {
    calls.push("recover");
    return originalRecover.call(this, id);
  };
  HarnessRuntime.prototype.createSession = function (input) {
    calls.push("createSession");
    return originalCreate.call(this, input);
  };
  HarnessRuntime.prototype.requeueStep = function (id, stepId, options) {
    calls.push("requeueStep");
    requeued.push(stepId);
    return originalRequeue.call(this, id, stepId, options);
  };
  try {
    let failDraft = true;
    const runner = async ({ step }: { step: string }) => {
      if (step === "research") {
        return { sources: [], query: null, notice: "已核对", context: "研究上下文" };
      }
      if (failDraft) throw new Error("upstream timeout");
      return { candidateTitle: "确认恢复候选", candidateSummary: "由运行时显式确认后重排" };
    };
    const first = new BackgroundDelegateService({
      storage, checkpoints, accountId: async () => ACCOUNT, runner,
    });
    const created = await first.create({ draftId: "确认恢复", platform: "xiaohongshu" });
    await first.waitForIdle();
    assert.equal((await first.list())[0]?.status, "stopped");

    failDraft = false;
    const second = new BackgroundDelegateService({
      storage, checkpoints, accountId: async () => ACCOUNT, runner,
    });
    await second.resumeOnLaunch();
    await second.waitForIdle();
    assert.equal((await second.list())[0]?.status, "stopped");
    assert.deepEqual(requeued, [], "automatic restart must not requeue unknown draft");

    await second.resume(created.id);
    await second.waitForIdle();
    assert.equal((await second.list())[0]?.status, "completed");
    assert.deepEqual(requeued, ["draft"]);
    assert.ok(calls.includes("createSession"));
    assert.ok(calls.filter((name) => name === "recover").length >= 3);
  } finally {
    HarnessRuntime.prototype.recover = originalRecover;
    HarnessRuntime.prototype.createSession = originalCreate;
    HarnessRuntime.prototype.requeueStep = originalRequeue;
  }
});

test("pausing aborts the active run and explicit resume starts a fresh draft attempt", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let draftCalls = 0;
  let aborted = false;
  let signalStart!: () => void;
  const started = new Promise<void>((resolve) => { signalStart = resolve; });
  const officialRunner: import("../apps/desktop/src/main/background-delegate-types.ts").DelegateRunner = Object.assign(async ({ step, signal }: { step: string; signal: AbortSignal }) => {
    if (step === "research") return { sources: [], query: null, notice: "已核对", context: "恢复上下文" };
    draftCalls += 1;
    if (draftCalls === 1) {
      signalStart();
      await new Promise<void>((_, reject) => {
        signal.addEventListener("abort", () => { aborted = true; reject(new Error("cancelled by pause")); }, { once: true });
      });
    }
    return { candidateTitle: "恢复候选", candidateSummary: "第二草稿真实执行" };
  }, { abortOnPause: true, directExecution: true });
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    workerEntry: "/isolated/official-direct-mode-must-not-spawn-legacy-worker.mjs",
    runner: officialRunner,
  });
  const created = await service.create({ draftId: "暂停恢复运行", platform: "xiaohongshu" });
  await started;
  assert.equal((await service.list())[0]?.lastStep, "draft");
  assert.equal((await service.pause(created.id))?.status, "paused");
  await service.waitForIdle();
  assert.equal(aborted, true, "pause must abort the running controller");
  assert.equal(draftCalls, 1);
  assert.equal((await service.resume(created.id))?.status, "active");
  await service.waitForIdle();
  const done = (await service.list())[0]!;
  assert.equal(done.status, "completed");
  assert.equal(draftCalls, 2, "resume must start a fresh draft run");
  assert.equal(done.candidateSummary, "第二草稿真实执行");
});
