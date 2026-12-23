import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  HarnessError,
  HarnessRuntime,
  HarnessSession,
  resolveSandboxPolicy,
  type HarnessSessionInput,
} from "../packages/core/src/harness/index.ts";

const workerEntry = fileURLToPath(new URL("./helpers/harness-worker-fixture.mjs", import.meta.url));

async function setup(t: TestContext, options: { mode?: "read-only" | "workspace-write" } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "md-harness-runtime-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const workspace = join(dir, "workspace");
  await mkdir(workspace);
  const storage = new FileStorageDriver({ rootDir: join(dir, "data") });
  const sandbox = await resolveSandboxPolicy({
    mode: options.mode ?? "workspace-write",
    workspaceRoot: workspace,
  });
  const runtime = new HarnessRuntime({ storage, workerEntry });
  return { dir, workspace, storage, sandbox, runtime };
}

function sessionInput(
  id: string,
  sandbox: HarnessSessionInput["sandbox"],
  steps: HarnessSessionInput["steps"],
): HarnessSessionInput {
  return { id, goal: `验证 ${id}`, sandbox, steps };
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("waitFor timed out");
}

test("runtime persists intent before each real worker call and completes two steps", async (t) => {
  const { workspace, storage, sandbox, runtime } = await setup(t);
  const id = "run-two";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "write", title: "写文件", action: "write", input: { path: "draft.txt", text: "草稿" } },
    { id: "read", title: "回读文件", action: "read", input: { path: "draft.txt" } },
  ]));
  const done = await runtime.run(id);
  assert.equal(done.status, "completed");
  assert.deepEqual(done.steps.map((step) => step.status), ["completed", "completed"]);
  assert.equal(done.steps[1]?.result, "草稿");
  assert.equal(await readFile(join(workspace, "draft.txt"), "utf8"), "草稿");
  const loaded = await HarnessSession.load(storage, id);
  assert.deepEqual(loaded.events().map((event) => event.type), [
    "session.created", "step.started", "step.completed", "step.started", "step.completed",
  ]);
  assert.ok(loaded.events().filter((event) => event.type === "step.started").every((event) => Boolean(event.operationId)));
});

test("recovery marks an interrupted running step unknown, blocks replay, and obeys explicit confirmation", async (t) => {
  const { workspace, storage, sandbox, runtime } = await setup(t);
  const id = "recover-one";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "only", title: "走一次副作用", action: "append", input: { path: "calls.log", text: "ran\n" } },
  ]));
  const logPath = join(workspace, "calls.log");
  const interrupted = await HarnessSession.load(storage, id);
  await interrupted.append({ type: "step.started", stepId: "only", operationId: "op-before-crash" });
  const blocked = await runtime.run(id);
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.steps[0]?.status, "unknown");
  assert.equal(blocked.steps[0]?.error?.code, "HARNESS_INTERRUPTED");
  assert.equal((await runtime.run(id)).status, "blocked");
  await assert.rejects(() => readFile(logPath, "utf8"), (error: NodeJS.ErrnoException) => error.code === "ENOENT");

  await assert.rejects(
    () => runtime.requeueStep(id, "only", { confirm: false }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_CONFIRM_REQUIRED",
  );
  const requeued = await runtime.requeueStep(id, "only", { confirm: true });
  assert.equal(requeued.status, "running");
  assert.equal(requeued.steps[0]?.status, "queued");
  const done = await runtime.run(id);
  assert.equal(done.status, "completed");
  assert.equal(await readFile(logPath, "utf8"), "ran\n");
});

test("concurrent run calls on the same runtime single-flight one worker dispatch", async (t) => {
  const { workspace, storage, sandbox, runtime } = await setup(t);
  const id = "single-flight";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "once", title: "只执行一次", action: "append", input: { path: "once.log", text: "ran\n" } },
  ]));
  const first = runtime.run(id);
  const second = runtime.run(id);
  assert.equal(first, second);
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.status, "completed");
  assert.equal(b.steps[0]?.attempts, 1);
  assert.equal(await readFile(join(workspace, "once.log"), "utf8"), "ran\n");
  assert.deepEqual((await HarnessSession.load(storage, id)).events().map((event) => event.type), [
    "session.created", "step.started", "step.completed",
  ]);
});

test("two runtimes sharing storage single-flight the same session and recover waits for active work", async (t) => {
  const { workspace, storage, sandbox, runtime } = await setup(t);
  const second = new HarnessRuntime({ storage, workerEntry });
  const id = "shared-storage-run";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "once", title: "跨实例一次", action: "append", input: { path: "once.log", text: "ran\n" } },
  ]));
  const firstRun = runtime.run(id);
  assert.equal(second.run(id), firstRun);
  const [done, recovered] = await Promise.all([firstRun, second.run(id), second.recover(id)]);
  assert.equal(done.status, "completed");
  assert.equal(recovered.status, "completed");
  assert.equal(done.steps[0]?.attempts, 1);
  assert.equal(await readFile(join(workspace, "once.log"), "utf8"), "ran\n");

  const slowId = "recover-active";
  await runtime.createSession(sessionInput(slowId, sandbox, [
    { id: "slow", title: "活动任务", action: "sleep", input: { ms: 180 } },
  ]));
  const active = runtime.run(slowId);
  await waitFor(async () => (await HarnessSession.load(storage, slowId)).snapshot().steps[0]?.status === "running");
  const recovering = runtime.recover(slowId);
  const [slowDone, recoveredSlow] = await Promise.all([active, recovering]);
  assert.equal(slowDone.status, "completed");
  assert.equal(recoveredSlow.status, "completed");
  assert.equal(slowDone.steps[0]?.attempts, 1);
});

test("worker crash becomes unknown while declared failure blocks without auto retry", async (t) => {
  const { storage, sandbox, runtime } = await setup(t);
  const crashId = "crash-one";
  await runtime.createSession(sessionInput(crashId, sandbox, [
    { id: "crash", title: "崩溃", action: "crash" },
  ]));
  const crashed = await runtime.run(crashId);
  assert.equal(crashed.status, "blocked");
  assert.equal(crashed.steps[0]?.status, "unknown");
  assert.equal(crashed.steps[0]?.error?.unknown, true);
  const events = (await HarnessSession.load(storage, crashId)).events();
  assert.equal((await runtime.run(crashId)).steps[0]?.attempts, 1);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map((event) => event.type), ["session.created", "step.started", "step.unknown"]);

  const failId = "fail-one";
  await runtime.createSession(sessionInput(failId, sandbox, [
    { id: "fail", title: "确定失败", action: "fail" },
  ]));
  const failed = await runtime.run(failId);
  assert.equal(failed.status, "blocked");
  assert.equal(failed.steps[0]?.status, "failed");
  assert.equal(failed.steps[0]?.error?.code, "FIXTURE_FAILED");
  assert.equal(failed.steps[0]?.error?.unknown, false);
  const requeuedFail = await runtime.requeueStep(failId, "fail", { confirm: true });
  assert.equal(requeuedFail.status, "running");
  assert.equal(requeuedFail.steps[0]?.status, "queued");
  const failedAgain = await runtime.run(failId);
  assert.equal(failedAgain.status, "blocked");
  assert.equal(failedAgain.steps[0]?.attempts, 2);
  assert.equal((await runtime.cancel(failId)).status, "cancelled");
});

test("pause during an in-flight step stops before the next dispatch; resume finishes it; cancel is terminal", async (t) => {
  const { storage, sandbox, runtime } = await setup(t);
  const id = "pause-two";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "slow", title: "等待", action: "sleep", input: { ms: 250, marker: "first" } },
    { id: "second", title: "第二步", action: "echo", input: { value: 2 } },
  ]));
  const active = runtime.run(id);
  await waitFor(async () => (await HarnessSession.load(storage, id)).snapshot().steps[0]?.status === "running");
  const paused = await runtime.pause(id);
  assert.equal(paused.status, "paused");
  const afterFirst = await active;
  assert.equal(afterFirst.status, "paused");
  assert.equal(afterFirst.steps[0]?.status, "completed");
  assert.equal(afterFirst.steps[1]?.status, "queued");
  assert.equal((await runtime.run(id)).status, "paused");
  assert.equal((await runtime.resume(id)).status, "running");
  const done = await runtime.run(id);
  assert.equal(done.status, "completed");
  assert.equal(done.steps[1]?.attempts, 1);

  const cancelId = "cancel-one";
  await runtime.createSession(sessionInput(cancelId, sandbox, [
    { id: "never", title: "不调用", action: "echo", input: 1 },
  ]));
  assert.equal((await runtime.cancel(cancelId)).status, "cancelled");
  assert.equal((await runtime.run(cancelId)).steps[0]?.status, "queued");
  assert.equal((await runtime.resume(cancelId)).status, "cancelled");
});

test("runtime fails closed before worker launch when the workspace root is replaced", async (t) => {
  const { dir, workspace, sandbox, runtime } = await setup(t, { mode: "read-only" });
  const id = "root-changed";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "echo", title: "不应启动", action: "echo", input: "no" },
  ]));
  const outside = join(dir, "outside");
  await mkdir(outside);
  await rename(workspace, join(dir, "workspace-real"));
  await symlink(outside, workspace, "dir");
  const stopped = await runtime.run(id);
  assert.equal(stopped.status, "blocked");
  assert.equal(stopped.steps[0]?.status, "failed");
  assert.equal(stopped.steps[0]?.error?.code, "SANDBOX_ROOT_CHANGED");
});

test("pausing a single final step completes the session instead of sticking running on resume", async (t) => {
  const { storage, sandbox, runtime } = await setup(t);
  const id = "pause-last";
  await runtime.createSession(sessionInput(id, sandbox, [
    { id: "only", title: "最后一步", action: "sleep", input: { ms: 180 } },
  ]));
  const active = runtime.run(id);
  await waitFor(async () => (await HarnessSession.load(storage, id)).snapshot().steps[0]?.status === "running");
  await runtime.pause(id);
  const after = await active;
  assert.equal(after.status, "completed");
  assert.equal(after.steps[0]?.status, "completed");
  const resumed = await runtime.resume(id);
  assert.equal(resumed.status, "completed");
  assert.equal((await runtime.run(id)).status, "completed");
});

test("runtime accepts an explicit host runner without a worker entry but rejects omitting both", async (t) => {
  const { storage, sandbox } = await setup(t);
  assert.throws(
    () => new HarnessRuntime({ storage }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_WORKER_REQUIRED",
  );
  const hostRuntime = new HarnessRuntime({ storage, runner: async ({ action }) => ({ handledBy: action }) });
  const id = "host-runner";
  await hostRuntime.createSession(sessionInput(id, sandbox, [
    { id: "host", title: "主机执行", action: "host-action", input: { ok: true } },
  ]));
  const done = await hostRuntime.run(id);
  assert.equal(done.status, "completed");
  assert.deepEqual(done.steps[0]?.result, { handledBy: "host-action" });
});
