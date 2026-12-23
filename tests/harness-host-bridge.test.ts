import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  HarnessRuntime, HarnessWorkerError, resolveSandboxPolicy, runHarnessWorker,
} from "../packages/core/src/harness/index.ts";

const workerEntry = fileURLToPath(new URL("./helpers/harness-bridge-fixture.mjs", import.meta.url));
const plainWorkerEntry = fileURLToPath(new URL("./helpers/harness-worker-fixture.mjs", import.meta.url));

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "md-harness-bridge-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const workspace = join(dir, "workspace");
  await mkdir(workspace);
  const policy = await resolveSandboxPolicy({ mode: "read-only", workspaceRoot: workspace });
  return { workspace, policy };
}

async function failsWith(promise: Promise<unknown>, code: string): Promise<HarnessWorkerError> {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  assert.ok(caught instanceof HarnessWorkerError, `expected HarnessWorkerError, got ${String(caught)}`);
  assert.equal(caught.code, code);
  return caught;
}

test("real worker calls allowlisted host capabilities while credentials stay in the host", async (t) => {
  const { policy } = await setup(t);
  const previous = process.env.MEDIADESK_BRIDGE_TEST_SECRET;
  process.env.MEDIADESK_BRIDGE_TEST_SECRET = "host-only-secret";
  t.after(() => {
    if (previous === undefined) delete process.env.MEDIADESK_BRIDGE_TEST_SECRET;
    else process.env.MEDIADESK_BRIDGE_TEST_SECRET = previous;
  });
  const calls: unknown[] = [];
  const result = await runHarnessWorker({
    policy, workerEntry, action: "bridge", input: { capability: "lookup", input: { query: "雨天" } },
    capabilities: {
      lookup: async (input) => {
        calls.push(input);
        return { text: `由宿主调用模型：${process.env.MEDIADESK_BRIDGE_TEST_SECRET}`, input };
      },
    },
  });
  assert.deepEqual(calls, [{ query: "雨天" }]);
  assert.deepEqual(result, {
    text: "由宿主调用模型：host-only-secret",
    input: { query: "雨天" },
  });
});

test("worker rejects unlisted capabilities and preserves typed unknown host failures", async (t) => {
  const { policy } = await setup(t);
  let called = 0;
  const unavailable = await failsWith(runHarnessWorker({
    policy, workerEntry, action: "bridge", input: { capability: "model.admin", input: null },
    capabilities: { lookup: () => { called += 1; return "no"; } },
  }), "CAPABILITY_UNAVAILABLE");
  assert.equal(unavailable.unknownOutcome, false);
  assert.equal(called, 0);
  const unknown = await failsWith(runHarnessWorker({
    policy, workerEntry, action: "bridge", input: { capability: "lookup", input: {} },
    capabilities: {
      lookup: () => { throw new HarnessWorkerError("UPSTREAM_UNKNOWN", "provider disconnected", true); },
    },
  }), "UPSTREAM_UNKNOWN");
  assert.equal(unknown.unknownOutcome, true);
});

test("worker abort cancels the in-flight host capability and oversized bridge input never reaches it", async (t) => {
  const { policy } = await setup(t);
  let entered: () => void = () => undefined;
  const started = new Promise<void>((resolve) => { entered = resolve; });
  let sawAbort = false;
  const controller = new AbortController();
  const running = runHarnessWorker({
    policy, workerEntry, action: "bridge", input: { capability: "slow", input: null }, signal: controller.signal,
    capabilities: {
      slow: (_input, { signal }) => new Promise((_resolve, reject) => {
        entered();
        signal.addEventListener("abort", () => {
          sawAbort = true;
          reject(new HarnessWorkerError("SLOW_ABORTED", "host capability observed abort", true));
        }, { once: true });
      }),
    },
  });
  await started;
  controller.abort();
  await failsWith(running, "WORKER_ABORTED");
  assert.equal(sawAbort, true);

  let oversizedCalls = 0;
  const oversized = await failsWith(runHarnessWorker({
    policy, workerEntry, action: "bridge-large", maxInputBytes: 64,
    input: { size: 200 },
    capabilities: { lookup: () => { oversizedCalls += 1; return null; } },
  }), "CAPABILITY_INPUT_LIMIT");
  assert.equal(oversized.unknownOutcome, false);
  assert.equal(oversizedCalls, 0);
});

test("synchronous abort while serializing input prevents the worker process from starting", async (t) => {
  const { workspace, policy } = await setup(t);
  const writable = await resolveSandboxPolicy({ mode: "workspace-write", workspaceRoot: policy.workspaceRoot });
  const controller = new AbortController();
  const input = {
    toJSON() {
      controller.abort();
      return { path: "must-not-exist.txt", text: "ran" };
    },
  };
  const rejected = await failsWith(runHarnessWorker({
    policy: writable, workerEntry: plainWorkerEntry, action: "append", input, signal: controller.signal,
  }), "WORKER_ABORTED");
  assert.equal(rejected.unknownOutcome, false);
  await assert.rejects(readFile(join(workspace, "must-not-exist.txt"), "utf8"), { code: "ENOENT" });
});

test("runtime default worker passes host capabilities and persists the real returned result", async (t) => {
  const { policy } = await setup(t);
  const storage = new MemoryStorageDriver();
  const calls: string[] = [];
  const runtime = new HarnessRuntime({
    storage, workerEntry,
    capabilities: {
      first: (input) => { calls.push(`first:${String((input as { n: number }).n)}`); return { n: (input as { n: number }).n + 1 }; },
      second: (input) => { calls.push(`second:${String((input as { n: number }).n)}`); return { answer: (input as { n: number }).n * 2 }; },
    },
  });
  await runtime.createSession({
    id: "bridge-session", goal: "宿主能力桥",
    sandbox: { mode: "read-only", workspaceRoot: policy.workspaceRoot },
    steps: [{ id: "work", title: "两步宿主调用", action: "bridge-two", input: { n: 20 } }],
  });
  const done = await runtime.run("bridge-session");
  assert.equal(done.status, "completed");
  assert.deepEqual(done.steps[0]?.result, { answer: 42 });
  assert.deepEqual(calls, ["first:20", "second:21"]);
});

test("bridge-enabled worker can run with workspace read disabled", async (t) => {
  const { policy } = await setup(t);
  let calls = 0;
  const result = await runHarnessWorker({
    policy, workerEntry, action: "bridge", allowWorkspaceRead: false,
    input: { capability: "lookup", input: { n: 7 } },
    capabilities: { lookup: (input) => { calls += 1; return { doubled: (input as { n: number }).n * 2 }; } },
  });
  assert.deepEqual(result, { doubled: 14 });
  assert.equal(calls, 1);
  await failsWith(runHarnessWorker({
    policy, workerEntry: plainWorkerEntry, action: "read", allowWorkspaceRead: false, input: { path: "inside.txt" },
  }), "ERR_ACCESS_DENIED");
  await writeFile(join(policy.workspaceRoot, "inside.txt"), "inside", "utf8");
  await failsWith(runHarnessWorker({
    policy, workerEntry: plainWorkerEntry, action: "read", allowWorkspaceRead: false, input: { path: "inside.txt" },
  }), "ERR_ACCESS_DENIED");
});
