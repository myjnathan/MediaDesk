import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { StoryCheckpointStore, type CheckpointEntry } from "../apps/desktop/src/main/story-checkpoint.ts";
import { BackgroundDelegateService, delegateCheckpointKey, type DelegateRunner } from "../apps/desktop/src/main/background-delegate.ts";
import { createHash } from "node:crypto";

test("直接官方runner经过业务检查点完成research→draft，不创建旧HarnessRuntime会话", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const calls: string[] = [];
  let draftPrior: CheckpointEntry | undefined;
  const runner = (async ({ step, prior }) => {
    calls.push(step);
    if (step === "research") {
      return { sources: [{ title: "资料", snippet: "授权片段", url: "local://source" }], query: "留白", notice: "已核对", context: "已授权上下文" };
    }
    draftPrior = prior;
    return { candidateTitle: "轻一点", candidateSummary: "直接官方执行产出的候选" };
  }) as DelegateRunner;
  Object.defineProperties(runner, { abortOnPause: { value: true }, directExecution: { value: true } });
  const service = new BackgroundDelegateService({ storage, checkpoints, runner, accountId: async () => "account-A" });
  const created = await service.create({ draftId: "直接执行主题", platform: "xiaohongshu" });
  await service.waitForIdle();
  const done = (await service.list()).find(item => item.id === created.id);
  assert.deepEqual(calls, ["research", "draft"]);
  assert.equal(done?.status, "completed");
  assert.equal(done?.candidateTitle, "轻一点");
  assert.equal(done?.candidateSummary, "直接官方执行产出的候选");
  assert.equal(draftPrior?.status, "done");
  assert.equal(draftPrior?.context, "已授权上下文");
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "research"))?.status, "done");
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "done");
  const observed = (await service.listObserved()).find(item => item.id === created.id);
  assert.equal(observed?.harness?.status, "completed");
  assert.deepEqual(observed?.harness?.steps.map(step => [step.id, step.status, step.unknown]), [
    ["research", "completed", false], ["draft", "completed", false],
  ]);
  const oldSession = `delegate-${createHash("sha256").update(`${created.accountId}\0${created.id}`).digest("hex").slice(0, 48)}`;
  assert.equal(await storage.readText(`harness/sessions/${oldSession}.json`), null);
  await service.stopAll();
});

test("draft失败保留unknown业务检查点并投影为blocked，不伪装完成或可重放", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const runner = (async ({ step }) => {
    if (step === "research") return { notice: "已检索", context: "已授权素材" };
    throw new Error("模型连接中断");
  }) as DelegateRunner;
  const service = new BackgroundDelegateService({ storage, checkpoints, runner, accountId: async () => "account-A" });
  const created = await service.create({ draftId: "失败未知主题", platform: "xiaohongshu" });
  await service.waitForIdle();
  const observed = (await service.listObserved()).find(item => item.id === created.id);
  assert.equal(observed?.status, "stopped");
  assert.match(observed?.lastError ?? "", /模型连接中断.*结果未知.*避免重复扣费/);
  assert.equal(observed?.harness?.status, "blocked");
  assert.deepEqual(observed?.harness?.steps.map(step => [step.id, step.status, step.unknown]), [
    ["research", "completed", false], ["draft", "unknown", true],
  ]);
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "unknown");
  await service.stopAll();
});
