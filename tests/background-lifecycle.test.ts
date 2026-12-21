import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { ScheduleStore } from "../packages/core/src/schedule/schedule-store.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  BackgroundDelegateService,
  DELEGATES_STORAGE_KEY,
  delegateCheckpointKey,
  type DelegateAlert,
  type DelegateRunner,
} from "../apps/desktop/src/main/background-delegate.ts";
import {
  DesktopLifecycle,
  type LifecycleWindow,
} from "../apps/desktop/src/main/lifecycle-policy.ts";

async function createSqliteEnv(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "mediadesk-bg-"));
  const handles: SqliteStorageDriver[] = [];
  t.after(async () => {
    for (const handle of handles) handle.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return {
    open() {
      const storage = new SqliteStorageDriver({ rootDir: dir });
      handles.push(storage);
      return storage;
    },
  };
}

function lifecycleHarness(options: { e2e?: boolean } = {}) {
  const calls: string[] = [];
  const state = { visible: true, focused: true, minimized: false, destroyed: false };
  let lifecycle: DesktopLifecycle | null = null;
  const window: LifecycleWindow = {
    isDestroyed: () => state.destroyed,
    isVisible: () => state.visible,
    isFocused: () => state.focused,
    isMinimized: () => state.minimized,
    hide: () => {
      state.visible = false;
      state.focused = false;
      lifecycle!.interrupt();
    },
    show: () => {
      state.visible = true;
    },
    focus: () => {
      state.focused = true;
    },
  };
  lifecycle = new DesktopLifecycle({
    e2e: options.e2e,
    window,
    saveBounds: () => calls.push("bounds"),
    teardown: {
      stopScheduler: () => calls.push("scheduler"),
      stopDelegates: async () => {
        calls.push("delegates");
      },
      closeServices: async () => {
        calls.push("services");
      },
      exit: () => calls.push("exit"),
    },
  });
  return { lifecycle, calls, state };
}

function closeEvent() {
  return {
    prevented: false,
    preventDefault() {
      this.prevented = true;
    },
  };
}

test("non-E2E window close hides, interrupts focus and restores from dock or tray", () => {
  const { lifecycle, calls, state } = lifecycleHarness();
  const initialToken = lifecycle.focusToken();
  assert.ok(initialToken !== null);

  const first = closeEvent();
  assert.equal(lifecycle.onWindowClose(first), "hidden");
  assert.equal(first.prevented, true);
  assert.equal(state.visible, false);
  assert.equal(lifecycle.focusToken(), null);
  assert.ok(lifecycle.focusEpoch > 0);
  assert.deepEqual(calls, ["bounds"], "scheduler and delegated work must stay alive while hidden");
  assert.equal(lifecycle.teardownComplete, false);

  assert.equal(lifecycle.onActivate(), true);
  assert.equal(state.visible, true);
  assert.equal(state.focused, true);
  const restoredToken = lifecycle.focusToken();
  assert.ok(restoredToken !== null && restoredToken !== initialToken);

  assert.equal(lifecycle.onTrayRestore(), true);
  state.minimized = true;
  assert.equal(lifecycle.focusToken(), null);
  state.minimized = false;
  assert.equal(lifecycle.focusToken(), lifecycle.focusEpoch);

  const second = closeEvent();
  assert.equal(lifecycle.onWindowClose(second), "hidden");
  assert.equal(second.prevented, true);
  assert.deepEqual(calls, ["bounds", "bounds"]);
});

test("explicit quit and tray quit tear down once without hiding the window", async () => {
  const { lifecycle, calls, state } = lifecycleHarness();
  lifecycle.onTrayQuit();
  assert.equal(lifecycle.quitting, true);
  const event = closeEvent();
  assert.equal(lifecycle.onWindowClose(event), "closing");
  assert.equal(event.prevented, false);
  assert.equal(state.visible, true);
  assert.deepEqual(calls, ["bounds", "scheduler"]);

  await Promise.all([lifecycle.onWindowClosed(), lifecycle.onWindowClosed()]);
  await lifecycle.onWindowClosed();
  assert.deepEqual(calls, ["bounds", "scheduler", "delegates", "services", "exit"]);
  assert.equal(lifecycle.teardownComplete, true);

  lifecycle.onBeforeQuit();
  assert.equal(lifecycle.onActivate(), true);
});

test("E2E close proceeds straight to teardown and stops background services", async () => {
  const { lifecycle, calls, state } = lifecycleHarness({ e2e: true });
  const event = closeEvent();
  assert.equal(lifecycle.onWindowClose(event), "closing");
  assert.equal(event.prevented, false);
  assert.equal(state.visible, true);
  assert.deepEqual(calls, ["bounds", "scheduler"]);
  await lifecycle.onWindowClosed();
  assert.deepEqual(calls, ["bounds", "scheduler", "delegates", "services", "exit"]);
});

test("pause aborts in-flight delegated calls and resume skips done checkpoints", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const calls: string[] = [];
  const alerts: DelegateAlert[] = [];
  let draftAttempts = 0;
  let markStarted!: () => void;
  const draftStarted = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const runner: DelegateRunner = async ({ step, signal }) => {
    calls.push(step);
    if (step === "research") {
      return {
        sources: [{ title: "来源", snippet: "有效摘要内容", url: "https://example.org/source" }],
        query: "留白", notice: "已核对来源", context: "整理后的授权上下文",
      };
    }
    draftAttempts += 1;
    if (draftAttempts === 1) {
      markStarted();
      await new Promise<void>((_resolve, reject) => {
        if (signal.aborted) {
          reject(new Error("aborted"));
          return;
        }
        signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    }
    return { candidateTitle: "候选标题", candidateSummary: "候选摘要" };
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_pause",
    runner, notify: (alert) => { alerts.push(alert); },
  });
  const created = await service.create({ draftId: "留白构图", platform: "xiaohongshu" });
  await draftStarted;
  const paused = await service.pause(created.id);
  assert.equal(paused?.status, "paused");
  await service.waitForIdle();
  assert.deepEqual(calls, ["research", "draft"]);
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "research"))?.status, "done");
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "cancelled");
  assert.equal(alerts.length, 0);

  await service.resume(created.id);
  await service.waitForIdle();
  assert.deepEqual(calls, ["research", "draft", "draft"]);
  const done = (await service.list())[0]!;
  assert.equal(done.status, "completed");
  assert.equal(done.candidateTitle, "候选标题");
  assert.equal(done.candidateSummary, "候选摘要");
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0]!.delegate.id, created.id);

  await service.resume(created.id);
  await service.waitForIdle();
  assert.equal(alerts.length, 1);
});

test("revoke aborts in-flight calls, suppresses tools and blocks resume", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const calls: string[] = [];
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const runner: DelegateRunner = async ({ step, signal }) => {
    calls.push(step);
    markStarted();
    await new Promise<void>((_resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("aborted"));
        return;
      }
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_revoke", runner,
  });
  const created = await service.create({ draftId: "撤权主题", platform: "x", candidateAlerts: true });
  await started;
  const revoked = await service.revoke(created.id);
  assert.equal(revoked?.status, "revoked");
  await service.waitForIdle();
  assert.deepEqual(calls, ["research"]);
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "research"))?.status, "cancelled");

  const afterResume = await service.resume(created.id);
  assert.equal(afterResume?.status, "revoked");
  await service.waitForIdle();
  assert.deepEqual(calls, ["research"]);
});

test("delegated tasks are isolated per creator account", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  let account: string | null = "acct_a";
  const runner: DelegateRunner = async ({ step }) => step === "research"
    ? { sources: [], query: null, notice: "", context: "" }
    : { candidateTitle: "甲候选", candidateSummary: "摘要" };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => account, runner,
  });
  const created = await service.create({
    draftId: "甲账号主题", platform: "xiaohongshu", candidateAlerts: false,
  });
  await service.waitForIdle();
  assert.equal((await service.list()).length, 1);

  account = "acct_b";
  assert.deepEqual(await service.list(), []);
  assert.equal(await service.pause(created.id), null);
  assert.equal(await service.revoke(created.id), null);
  assert.equal(await service.setCandidateAlerts(created.id, true), null);
  const raw = (await storage.readJson<Array<Record<string, unknown>>>(DELEGATES_STORAGE_KEY))!;
  assert.equal(raw.length, 1);
  assert.equal(raw[0]!.accountId, "acct_a");

  account = "acct_a";
  assert.equal((await service.list())[0]!.status, "completed");
});

test("candidate alerts can be muted and toggled without duplicate notifications", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  const alerts: DelegateAlert[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const runner: DelegateRunner = async ({ step }) => {
    if (step === "research") return { sources: [], query: null, notice: "", context: "" };
    await gate;
    return { candidateTitle: "候选", candidateSummary: "摘要" };
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_alert", runner,
    notify: (alert) => { alerts.push(alert); },
  });
  const muted = await service.create({
    draftId: "静音主题", platform: "xiaohongshu", candidateAlerts: false,
  });
  const loud = await service.create({
    draftId: "提醒主题", platform: "xiaohongshu", candidateAlerts: true,
  });
  const toggled = await service.setCandidateAlerts(muted.id, true);
  assert.equal(toggled?.candidateAlerts, true);
  release();
  await service.waitForIdle();
  assert.equal(alerts.length, 2);
  assert.deepEqual(alerts.map((alert) => alert.delegate.draftId).sort(), ["提醒主题", "静音主题"].sort());
  const again = await service.resume(loud.id);
  assert.equal(again?.status, "completed");
  await service.waitForIdle();
  assert.equal(alerts.length, 2);
});

test("stopAll on quit stops active work and marks in-flight calls unknown", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore(() => Date.now());
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const calls: string[] = [];
  const runner: DelegateRunner = async ({ step, signal }) => {
    calls.push(step);
    markStarted();
    await new Promise<void>((_resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("aborted"));
        return;
      }
      signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
    return { candidateTitle: "不应完成", candidateSummary: "不应保存" };
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_quit", runner,
  });
  const created = await service.create({ draftId: "退出主题", platform: "xiaohongshu" });
  await started;
  await service.stopAll();
  assert.equal((await service.list())[0]!.status, "stopped");
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "research"))?.status, "unknown");

  let restartedCalls = 0;
  const restarted = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_quit",
    runner: async () => {
      restartedCalls += 1;
      return { candidateTitle: "x", candidateSummary: "y" };
    },
  });
  await restarted.resumeOnLaunch();
  assert.equal(restartedCalls, 0);
  assert.equal((await restarted.list())[0]!.status, "stopped");
  assert.equal(calls.length, 1);
});

test("desktop shell wires close hide, tray restore, quit teardown and delegate controls", () => {
  const shell = readFileSync(
    fileURLToPath(new URL("../apps/desktop/src/main/electron-shell.ts", import.meta.url)),
    "utf8",
  );
  assert.match(shell, /app\.on\("before-quit"/);
  assert.match(shell, /event\.preventDefault\(\)/);
  assert.match(shell, /app\.on\("activate"/);
  assert.match(shell, /createTray\(/);
  assert.match(shell, /win\.on\("close",event=>\{lifecycle\.onWindowClose\(event\)\}\)/);
  assert.match(shell, /win\.on\("closed",\(\)=>\{void lifecycle\.onWindowClosed\(\)\}\)/);
  assert.match(shell, /stopDelegates:\(\)=>delegates\.stopAll\(\)/);
  for (const op of ["delegate-create", "delegate-pause", "delegate-resume", "delegate-revoke", "delegate-alerts"]) {
    assert.ok(shell.includes(`"${op}"`), `missing ${op}`);
  }
  const delegateSource = readFileSync(
    fileURLToPath(new URL("../apps/desktop/src/main/background-delegate.ts", import.meta.url)),
    "utf8",
  );
  assert.doesNotMatch(delegateSource, /publish|upload/i, "delegated work must never auto-publish or upload");
});

test("SQLite restart resumes scheduled delegation without re-billing done or unknown steps", async (t) => {
  const env = await createSqliteEnv(t);
  const firstStorage = env.open();
  const firstSchedule = new ScheduleStore(firstStorage, { idFactory: () => "sched-1" });
  const scheduleItem = await firstSchedule.create({
    draftId: "恢复主题", platform: "xiaohongshu", plannedAt: "2026-12-22T01:00:00.000Z",
  });
  const firstCheckpoints = new StoryCheckpointStore(Date.now, firstStorage);
  let researchA = 0;
  let draftA = 0;
  const serviceA = new BackgroundDelegateService({
    storage: firstStorage, checkpoints: firstCheckpoints, accountId: async () => "acct_restart",
    runner: async ({ step }) => {
      if (step === "research") {
        researchA += 1;
        return {
          sources: [{ title: "来源", snippet: "有效摘要内容", url: "https://example.org/source" }],
          query: "查询", notice: "提示", context: "上下文",
        };
      }
      draftA += 1;
      throw new Error("upstream timeout");
    },
  });
  const created = await serviceA.create({
    draftId: "恢复主题", platform: "xiaohongshu", scheduleItemId: scheduleItem.id, candidateAlerts: false,
  });
  await serviceA.waitForIdle();
  assert.equal(researchA, 1);
  assert.equal(draftA, 1);
  const firstState = (await serviceA.list())[0]!;
  assert.equal(firstState.status, "stopped");
  assert.match(firstState.lastError ?? "", /避免重复扣费/);
  assert.equal(firstCheckpoints.peek(delegateCheckpointKey(created, "research"))?.status, "done");
  assert.equal(firstCheckpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "unknown");
  firstStorage.close();

  const secondStorage = env.open();
  const secondSchedule = new ScheduleStore(secondStorage);
  assert.equal((await secondSchedule.list())[0]!.id, scheduleItem.id);
  const secondCheckpoints = new StoryCheckpointStore(Date.now, secondStorage);
  let researchB = 0;
  let draftB = 0;
  const serviceB = new BackgroundDelegateService({
    storage: secondStorage, checkpoints: secondCheckpoints, accountId: async () => "acct_restart",
    runner: async ({ step }) => {
      if (step === "research") {
        researchB += 1;
        return { sources: [], query: null, notice: "", context: "" };
      }
      draftB += 1;
      return { candidateTitle: "恢复候选", candidateSummary: "恢复摘要" };
    },
  });
  await serviceB.resumeOnLaunch();
  assert.equal(researchB, 0, "done research checkpoint must be reused");
  assert.equal(draftB, 0, "unknown draft checkpoint must not be re-billed");
  const blocked = (await serviceB.list())[0]!;
  assert.equal(blocked.status, "stopped");
  assert.match(blocked.lastError ?? "", /避免重复扣费/);

  secondCheckpoints.clear(delegateCheckpointKey(created, "draft"));
  await serviceB.resume(created.id);
  await serviceB.waitForIdle();
  assert.equal(researchB, 0, "done research checkpoint stays reused after resume");
  assert.equal(draftB, 1);
  const completed = (await serviceB.list())[0]!;
  assert.equal(completed.status, "completed");
  assert.equal(completed.candidateTitle, "恢复候选");
  assert.equal(completed.scheduleItemId, scheduleItem.id);
  secondStorage.close();
});
