import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { HarnessSession } from "../packages/core/src/harness/index.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService,
  DELEGATES_STORAGE_KEY,
  delegateCheckpointKey,
  type DelegateAlert,
  type DelegateRunner,
} from "../apps/desktop/src/main/background-delegate.ts";
import { delegateHarnessSessionId } from "../apps/desktop/src/main/background-delegate-session.ts";
import { DelegateHarnessJournal } from "../apps/desktop/src/main/background-delegate-session.ts";
import { runBackgroundDelegate } from "../apps/desktop/src/main/background-delegate-runtime.ts";

const NOW = "2026-12-23T01:30:00.000Z";
const ACCOUNT = "acct_h2";

function researchResult() {
  return {
    sources: [{ title: "来源", snippet: "有效摘要", url: "https://example.org/source" }],
    query: "留白", notice: "已核对", context: "授权上下文",
  };
}

function delegateRecord(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id, accountId: ACCOUNT, draftId: "旧委托主题", platform: "xiaohongshu", status: "stopped",
    candidateAlerts: false, createdAt: NOW, updatedAt: NOW, ...overrides,
  };
}

test("real background delegate persists ordered Harness session events and results", async () => {
  const storage = new MemoryStorageDriver();
  const calls: string[] = [];
  const service = new BackgroundDelegateService({
    storage,
    checkpoints: new StoryCheckpointStore(() => Date.now()),
    accountId: async () => ACCOUNT,
    runner: async ({ step }) => {
      calls.push(step);
      return step === "research"
        ? researchResult()
        : { candidateTitle: "持久候选", candidateSummary: "持久摘要" };
    },
    now: () => new Date(NOW),
  });
  const created = await service.create({ draftId: "留白构图", platform: "xiaohongshu" });
  await service.waitForIdle();
  assert.deepEqual(calls, ["research", "draft"]);
  const done = (await service.list())[0]!;
  assert.equal(done.status, "completed");
  assert.equal(done.candidateTitle, "持久候选");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "completed");
  assert.deepEqual(session.snapshot().steps.map((step) => step.status), ["completed", "completed"]);
  assert.deepEqual(session.events().map((event) => event.type), [
    "session.created", "step.started", "step.completed", "step.started", "step.completed",
  ]);
  const draftResult = session.snapshot().steps[1]?.result as { candidateTitle?: string } | undefined;
  assert.equal(draftResult?.candidateTitle, "持久候选");
});

test("legacy completed checkpoint maps to a reused Harness event without rerunning research", async () => {
  const storage = new MemoryStorageDriver();
  let clock = Date.now();
  const checkpoints = new StoryCheckpointStore(() => clock);
  const record = delegateRecord("legacy-delegate-1");
  await storage.writeJson(DELEGATES_STORAGE_KEY, [record]);
  const key = delegateCheckpointKey(record, "research");
  const operation = checkpoints.beginOperation(key);
  assert.equal(checkpoints.resolveOperation(key, operation, {
    sources: researchResult().sources, query: "留白", notice: "旧", context: "旧上下文",
  }), true);
  clock += 15 * 60 * 1000 + 1;
  const calls: string[] = [];
  let priorContext: string | undefined;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step, prior }) => {
      calls.push(step);
      if (step === "draft") priorContext = prior?.context;
      return { candidateTitle: "迁移候选", candidateSummary: "迁移摘要" };
    },
  });
  await service.resumeOnLaunch();
  await service.waitForIdle();
  assert.deepEqual(calls, ["draft"]);
  assert.equal(priorContext, "旧上下文");
  assert.equal((await service.list())[0]!.status, "completed");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(record));
  assert.deepEqual(session.events().map((event) => event.type), [
    "session.created", "step.started", "step.completed", "step.started", "step.completed",
  ]);
  assert.deepEqual(session.snapshot().steps[0]?.result, { reusedFromCheckpoint: true });
});

test("unknown draft failure blocks Harness, restart does not replay until explicit resume", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  let draftCalls = 0;
  const makeRunner = (): DelegateRunner => async ({ step }) => {
    if (step === "research") return researchResult();
    draftCalls += 1;
    if (draftCalls === 1) throw new Error("upstream timeout");
    return { candidateTitle: "重试候选", candidateSummary: "重试摘要" };
  };
  const common = { storage, checkpoints, accountId: async () => ACCOUNT, runner: makeRunner() };
  const first = new BackgroundDelegateService(common);
  const created = await first.create({ draftId: "恢复主题", platform: "xiaohongshu" });
  await first.waitForIdle();
  assert.equal(draftCalls, 1);
  const stopped = (await first.list())[0]!;
  assert.equal(stopped.status, "stopped");
  assert.match(stopped.lastError ?? "", /避免重复扣费/);
  const sessionId = delegateHarnessSessionId(created);
  const blocked = await HarnessSession.load(storage, sessionId);
  assert.equal(blocked.snapshot().status, "blocked");
  assert.equal(blocked.snapshot().steps[1]?.status, "unknown");
  assert.equal(blocked.snapshot().steps[1]?.error?.unknown, true);
  const eventsBefore = blocked.events().length;

  const second = new BackgroundDelegateService(common);
  await second.resumeOnLaunch();
  await second.waitForIdle();
  assert.equal(draftCalls, 1, "automatic restart must not replay unknown draft");
  assert.equal((await second.list())[0]!.status, "stopped");
  assert.equal((await HarnessSession.load(storage, sessionId)).events().length, eventsBefore);

  await second.resume(created.id);
  await second.waitForIdle();
  assert.equal(draftCalls, 2);
  assert.equal((await second.list())[0]!.status, "completed");
  const completed = await HarnessSession.load(storage, sessionId);
  assert.equal(completed.snapshot().status, "completed");
  assert.deepEqual(completed.events().map((event) => event.type), [
    "session.created", "step.started", "step.completed", "step.started", "step.unknown",
    "step.requeued", "step.started", "step.completed",
  ]);
});

test("pause during draft records native paused, settles the paid step once and resumes without requeue", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const alerts: DelegateAlert[] = [];
  let draftAttempts = 0;
  let releaseDraft: () => void = () => undefined;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const runner: DelegateRunner = async ({ step, signal }) => {
    if (step === "research") return researchResult();
    draftAttempts += 1;
    if (draftAttempts === 1) {
      markStarted();
      await new Promise<void>((resolve) => { releaseDraft = resolve; });
    }
    return { candidateTitle: "暂停候选", candidateSummary: "暂停摘要" };
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, runner,
    notify: (alert) => { alerts.push(alert); },
  });
  const created = await service.create({ draftId: "暂停主题", platform: "xiaohongshu" });
  await started;
  await service.pause(created.id);
  const native = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(native.snapshot().status, "paused");
  assert.equal(native.snapshot().steps[1]?.status, "running");
  assert.equal((await service.list())[0]!.status, "paused");
  releaseDraft();
  await service.waitForIdle();
  const paused = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(paused.snapshot().status, "completed");
  assert.equal(paused.snapshot().steps[1]?.status, "completed");
  assert.equal(checkpoints.peekWithoutExpiry(delegateCheckpointKey(created, "draft"))?.status, "done");

  await service.resume(created.id);
  await service.waitForIdle();
  assert.equal(draftAttempts, 1);
  assert.equal((await service.list())[0]!.status, "completed");
  const completed = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(completed.snapshot().status, "completed");
  assert.equal(completed.events().some((event) => event.type === "step.requeued"), false);
  assert.equal(alerts.length, 1);
});

test("corrupt Harness journal blocks delegate before runner and preserves corrupt bytes", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const id = "broken-delegate-1";
  const record = delegateRecord(id);
  const key = `harness/sessions/${delegateHarnessSessionId(record)}.json`;
  await storage.writeText(key, "{corrupt");
  let calls = 0;
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT, idFactory: () => id,
    runner: async () => { calls += 1; return researchResult(); },
  });
  await service.create({ draftId: "损坏日志主题", platform: "xiaohongshu" });
  await service.waitForIdle();
  assert.equal(calls, 0);
  const stopped = (await service.list())[0]!;
  assert.equal(stopped.status, "stopped");
  assert.match(stopped.lastError ?? "", /corrupt/);
  assert.equal(await storage.readText(key), "{corrupt");
});

test("stopping during result commit treats the returned paid result as unknown, never cancellable", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const delegate = {
    id: "quit-race", accountId: ACCOUNT, draftId: "退出竞态", platform: "xiaohongshu", status: "active",
    candidateAlerts: false, createdAt: NOW, updatedAt: NOW,
  } as const;
  const journal = new DelegateHarnessJournal(storage);
  let runnerCalls = 0;
  await runBackgroundDelegate(delegate.id, new AbortController(), { reason: "none" }, {
    explicitResume: false, checkpoints, journal,
    runner: async () => {
      runnerCalls += 1;
      return researchResult();
    },
    accountId: async () => ACCOUNT,
    read: async () => ({ ...delegate, status: delegate.status as "active" }),
    update: async () => undefined,
    stop: async () => undefined,
    complete: async () => undefined,
    isStopping: () => true,
    onError: (error) => { throw error; },
  });
  assert.equal(runnerCalls, 1);
  assert.equal(checkpoints.peekWithoutExpiry(delegateCheckpointKey(delegate, "research"))?.status, "unknown");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(delegate));
  assert.equal(session.snapshot().status, "blocked");
  assert.equal(session.snapshot().steps[0]?.status, "unknown");
  assert.equal(session.snapshot().steps[0]?.error?.unknown, true);
});

test("pause before the Harness session exists is applied at run entry and resuming starts the queued work once", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const calls: string[] = [];
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => ACCOUNT,
    runner: async ({ step }) => {
      calls.push(step);
      return step === "research" ? researchResult() : { candidateTitle: "恢复候选", candidateSummary: "恢复摘要" };
    },
  });
  const created = await service.create({ draftId: "早到暂停", platform: "xiaohongshu" });
  const paused = await service.pause(created.id);
  assert.equal(paused?.status, "paused");
  await service.waitForIdle();
  assert.deepEqual(calls, [], "a pause before run entry must prevent the queued research from starting");
  const session = await HarnessSession.load(storage, delegateHarnessSessionId(created));
  assert.equal(session.snapshot().status, "paused");
  assert.equal(session.snapshot().steps[0]?.status, "queued");
  assert.equal(checkpoints.peekWithoutExpiry(delegateCheckpointKey(created, "research")), undefined);
  await service.resume(created.id);
  await service.waitForIdle();
  assert.deepEqual(calls, ["research", "draft"]);
  assert.equal((await service.list())[0]!.status, "completed");
});
