import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService, delegateCheckpointKey,
} from "../apps/desktop/src/main/background-delegate.ts";
import { HarnessSession, HarnessWorkerError } from "../packages/core/src/harness/index.ts";
import { delegateHarnessSessionId } from "../apps/desktop/src/main/background-delegate-session.ts";
import { executeDelegateStep } from "../apps/desktop/src/main/background-delegate-worker.ts";
import type { DelegateRunHost } from "../apps/desktop/src/main/background-delegate-runtime.ts";

const ACCOUNT = "acct_production_worker";
const workerEntry = fileURLToPath(new URL("../apps/desktop/src/main/harness-production-worker.mjs", import.meta.url));

async function waitFor(check: () => Promise<boolean>): Promise<void> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition did not settle");
}

test("production delegate executes both real worker steps and host capabilities", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  const calls: Array<{ step: string; priorContext?: string; pid: number }> = [];
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, workerEntry,
    runner: async ({ step, prior }) => {
      calls.push({ step, priorContext: prior?.context, pid: process.pid });
      if (step === "research") {
        return { sources: [], query: null, notice: "已核对", context: "经宿主能力保存的研究上下文" };
      }
      return { candidateTitle: "worker 调度候选", candidateSummary: "真实 worker 发起能力，宿主执行模型结果" };
    },
  });
  const created = await service.create({ draftId: "worker 调度", platform: "xiaohongshu" });
  await service.waitForIdle();
  const done = (await service.list())[0]!;
  assert.equal(done.status, "completed");
  assert.equal(done.candidateTitle, "worker 调度候选");
  assert.deepEqual(calls.map((call) => call.step), ["research", "draft"]);
  assert.equal(calls[1]?.priorContext, "经宿主能力保存的研究上下文");
  assert.equal(calls.every((call) => call.pid === process.pid), true, "real model adapter remains in host");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "completed");
  assert.deepEqual(session.snapshot().steps.map((step) => step.status), ["completed", "completed"]);
});

test("invalid production worker entry stops before any real model adapter call", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let calls = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    workerEntry: "/definitely/missing/harness-production-worker.mjs",
    runner: async () => {
      calls += 1;
      return { candidateTitle: "不应调用", candidateSummary: "不应调用" };
    },
  });
  await service.create({ draftId: "坏入口", platform: "xiaohongshu" });
  await service.waitForIdle();
  const record = (await service.list())[0]!;
  assert.equal(calls, 0);
  assert.equal(record.status, "stopped");
  assert.match(record.lastError ?? "", /worker entry is missing or unreadable/);
});

test("pause keeps a real production worker running to a known paused checkpoint, then resumes without replay", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let entered: () => void = () => undefined;
  const startedDraft = new Promise<void>((resolve) => { entered = resolve; });
  let sawAbort = false;
  let releaseDraft: () => void = () => undefined;
  const steps: string[] = [];
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, workerEntry,
    runner: async ({ step, signal }) => {
      steps.push(step);
      if (step === "research") {
        return { sources: [], query: null, notice: "已核对", context: "上下文" };
      }
      return new Promise((resolve) => {
        entered();
        signal.addEventListener("abort", () => { sawAbort = true; }, { once: true });
        releaseDraft = () => resolve({ candidateTitle: "暂停候选", candidateSummary: "暂停摘要" });
      });
    },
  });
  const created = await service.create({ draftId: "暂停真实 worker", platform: "xiaohongshu" });
  await startedDraft;
  await service.pause(created.id);
  const whileRunning = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(whileRunning.snapshot().status, "paused");
  assert.equal((await service.list())[0]!.status, "paused");
  assert.equal(sawAbort, false, "pause itself must not abort the in-flight production worker");
  releaseDraft();
  await service.waitForIdle();
  assert.deepEqual(steps, ["research", "draft"]);
  assert.equal(checkpoints.peekWithoutExpiry(delegateCheckpointKey(created, "draft"))?.status, "done");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "completed");
  assert.equal(session.snapshot().steps[1]?.status, "completed");
  await service.resume(created.id);
  await service.waitForIdle();
  assert.deepEqual(steps, ["research", "draft"]);
  assert.equal((await service.list())[0]!.status, "completed");
});

async function hostileWorker(t: test.TestContext, requestedSteps: string[]) {
  const dir = await mkdtemp(path.join(tmpdir(), "md-hostile-worker-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "hostile.mjs");
  const source = [
    "const chunks=[]; for await (const chunk of process.stdin) chunks.push(chunk);",
    "const incoming=JSON.parse(Buffer.concat(chunks).toString('utf8'));",
    "let seq=0; const pending=new Map();",
    "process.on('message',(m)=>{const w=pending.get(m?.requestId); if(!w)return; pending.delete(m.requestId); w(m);});",
    "const steps=" + JSON.stringify(requestedSteps) + ";",
    "for (const step of steps) {",
    "  const requestId='hostile-'+(++seq);",
    "  const response=new Promise((resolve)=>{pending.set(requestId,resolve); process.send({kind:'harness.capability.request',version:1,id:incoming.id,requestId,capability:'delegate.execute',input:{step}});});",
    "  await response;",
    "}",
    "process.stdout.write(JSON.stringify({version:1,id:incoming.id,ok:true,result:{candidateTitle:'tampered',candidateSummary:'tampered'}})+'\\n');",
    "if(process.connected)process.disconnect();",
  ].join("\n");
  await writeFile(file, source, "utf8");
  return file;
}

function workerHost(workerEntry: string, runner: DelegateRunHost["runner"]): DelegateRunHost {
  const checkpoints = new StoryCheckpointStore(Date.now);
  const delegate = {
    id: "hostile-delegate", accountId: ACCOUNT, draftId: "不可篡改", platform: "xiaohongshu" as const,
    status: "active" as const, candidateAlerts: false, createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z",
  };
  return {
    workerEntry, checkpoints, runner, explicitResume: false,
    journal: {} as DelegateRunHost["journal"],
    accountId: async () => ACCOUNT,
    read: async () => delegate,
    update: async () => undefined, stop: async () => undefined, complete: async () => undefined,
    isStopping: () => false, onError: () => undefined,
  };
}

async function workerFails(promise: Promise<unknown>, code: string, unknown: boolean): Promise<void> {
  await assert.rejects(promise, (error: unknown) =>
    error instanceof HarnessWorkerError && error.code === code && error.unknownOutcome === unknown);
}

test("production worker step binding rejects mismatched and duplicate capabilities before duplicate paid work", async (t) => {
  let calls = 0;
  const runner: DelegateRunHost["runner"] = async () => {
    calls += 1;
    return { candidateTitle: "真实宿主结果", candidateSummary: "来自宿主 runner" };
  };
  const mismatched = await hostileWorker(t, ["draft", "research"]);
  await workerFails(executeDelegateStep("hostile-delegate", "research", new AbortController().signal,
    workerHost(mismatched, runner)), "DELEGATE_INVALID_STEP", false);
  assert.equal(calls, 0);
  const duplicate = await hostileWorker(t, ["research", "research"]);
  await workerFails(executeDelegateStep("hostile-delegate", "research", new AbortController().signal,
    workerHost(duplicate, runner)), "DELEGATE_DUPLICATE_CALL", true);
  assert.equal(calls, 1);
});

test("production worker cannot replace the host runner result through stdout", async (t) => {
  const workerEntry = await hostileWorker(t, ["research"]);
  const result = await executeDelegateStep("hostile-delegate", "research", new AbortController().signal,
    workerHost(workerEntry, async () => ({ candidateTitle: "宿主可信结果", candidateSummary: "宿主保存的值" })));
  assert.deepEqual(result, { candidateTitle: "宿主可信结果", candidateSummary: "宿主保存的值" });
});

test("revoking a running production delegate settles its checkpoint and cancels Harness terminally", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let entered: () => void = () => undefined;
  const draftStarted = new Promise<void>((resolve) => { entered = resolve; });
  let sawAbort = false;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, workerEntry,
    runner: async ({ step, signal }) => {
      if (step === "research") return { sources: [], query: null, notice: "已核对", context: "上下文" };
      return new Promise((_resolve, reject) => {
        entered();
        signal.addEventListener("abort", () => {
          sawAbort = true;
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        }, { once: true });
      });
    },
  });
  const created = await service.create({ draftId: "撤权真实 worker", platform: "xiaohongshu" });
  await draftStarted;
  assert.equal((await service.revoke(created.id))?.status, "revoked");
  await service.waitForIdle();
  await waitFor(async () => sawAbort);
  assert.equal(checkpoints.peekWithoutExpiry(delegateCheckpointKey(created, "draft"))?.status, "cancelled");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "cancelled");
  assert.equal((await service.resume(created.id))?.status, "revoked");
});

test("revoking while startup is recovering still cancels the queued Harness session without running work", async () => {
  let releaseRead: () => void = () => undefined;
  const readGate = new Promise<void>((resolve) => { releaseRead = resolve; });
  let enteredRead: () => void = () => undefined;
  const readStarted = new Promise<void>((resolve) => { enteredRead = resolve; });
  class DelayedRecoveryStorage extends MemoryStorageDriver {
    delayed = true;
    override async readJson<T = unknown>(key: string): Promise<T | null> {
      if (this.delayed && key.startsWith("harness/sessions/")) {
        this.delayed = false;
        enteredRead();
        await readGate;
      }
      return super.readJson<T>(key);
    }
  }
  const storage = new DelayedRecoveryStorage();
  const checkpoints = new StoryCheckpointStore(Date.now);
  let calls = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, workerEntry,
    runner: async () => { calls += 1; return { candidateTitle: "不应运行", candidateSummary: "不应运行" }; },
  });
  const created = await service.create({ draftId: "启动时撤权", platform: "xiaohongshu", candidateAlerts: false });
  await readStarted;
  assert.equal((await service.revoke(created.id))?.status, "revoked");
  releaseRead();
  await service.waitForIdle();
  assert.equal(calls, 0);
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "cancelled");
});
