import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HarnessWorkerError,
  resolveSandboxPolicy,
  runHarnessWorker,
} from "../packages/core/src/harness/index.ts";

const workerEntry = fileURLToPath(new URL("./helpers/harness-worker-fixture.mjs", import.meta.url));

async function setup(t: TestContext, mode: "read-only" | "workspace-write" = "read-only") {
  const dir = await mkdtemp(join(tmpdir(), "md-harness-worker-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const workspace = join(dir, "workspace");
  await mkdir(workspace);
  await writeFile(join(workspace, "inside.txt"), "inside", "utf8");
  await writeFile(join(dir, "outside.txt"), "outside", "utf8");
  const policy = await resolveSandboxPolicy({ mode, workspaceRoot: workspace });
  return { dir, workspace, policy };
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<HarnessWorkerError> {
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

test("read-only worker can read inside but cannot write or read outside", async (t) => {
  const { policy } = await setup(t, "read-only");
  const read = await runHarnessWorker({ policy, workerEntry, action: "read", input: { path: "inside.txt" } });
  assert.equal(read, "inside");
  const deniedWrite = await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "write", input: { path: "new.txt", text: "x" } }),
    "ERR_ACCESS_DENIED",
  );
  assert.equal(deniedWrite.unknownOutcome, false);
  const deniedRead = await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "read", input: { path: "../outside.txt" } }),
    "ERR_ACCESS_DENIED",
  );
  assert.equal(deniedRead.unknownOutcome, false);
});

test("workspace-write permits writes inside the root but still denies outside reads", async (t) => {
  const { workspace, policy } = await setup(t, "workspace-write");
  await runHarnessWorker({ policy, workerEntry, action: "write", input: { path: "out.txt", text: "written" } });
  assert.equal(await readFile(join(workspace, "out.txt"), "utf8"), "written");
  await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "read", input: { path: "../outside.txt" } }),
    "ERR_ACCESS_DENIED",
  );
});

test("worker receives minimal environment without host secrets", async (t) => {
  const { workspace, policy } = await setup(t);
  const previous = process.env.MEDIADESK_TEST_SECRET;
  process.env.MEDIADESK_TEST_SECRET = "must-not-leak";
  t.after(() => {
    if (previous === undefined) delete process.env.MEDIADESK_TEST_SECRET;
    else process.env.MEDIADESK_TEST_SECRET = previous;
  });
  const result = await runHarnessWorker({ policy, workerEntry, action: "env", input: null }) as {
    keys: string[];
    workspace: string;
    mode: string;
  };
  assert.equal(result.keys.includes("MEDIADESK_TEST_SECRET"), false);
  const allowed = ["LANG", "MEDIADESK_HARNESS_SANDBOX_MODE", "MEDIADESK_HARNESS_WORKSPACE", "NODE_ENV"];
  if (process.platform === "darwin") allowed.push("__CF_USER_TEXT_ENCODING");
  if (process.platform === "win32") allowed.push("SystemRoot");
  assert.deepEqual(result.keys, allowed.sort());
  assert.equal(result.mode, "read-only");
  const { realpath } = await import("node:fs/promises");
  assert.equal(result.workspace, await realpath(workspace));
});

test("timeouts, output caps and abort kill the worker and remain unknown outcomes", async (t) => {
  const { policy } = await setup(t);
  const started = Date.now();
  const timedOut = await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "sleep", input: { ms: 5000 }, timeoutMs: 150 }),
    "WORKER_TIMEOUT",
  );
  assert.equal(timedOut.unknownOutcome, true);
  assert.ok(Date.now() - started < 2000);
  await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "large", input: { size: 512 }, maxOutputBytes: 128 }),
    "WORKER_OUTPUT_LIMIT",
  );
  await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "echo", input: null, timeoutMs: 2_147_483_648 }),
    "WORKER_INVALID_TIMEOUT",
  );
  const controller = new AbortController();
  const aborting = runHarnessWorker({
    policy, workerEntry, action: "sleep", input: { ms: 5000 }, timeoutMs: 4000, signal: controller.signal,
  });
  setTimeout(() => controller.abort(), 80);
  await rejectsWith(aborting, "WORKER_ABORTED");
});

test("worker protocol rejects garbage, wrong ids and crashes; declared failure stays known", async (t) => {
  const { policy } = await setup(t);
  const garbage = await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "garbage", input: null }), "WORKER_INVALID_RESPONSE");
  assert.equal(garbage.unknownOutcome, true);
  await rejectsWith(runHarnessWorker({ policy, workerEntry, action: "wrong-id", input: null }), "WORKER_ID_MISMATCH");
  await rejectsWith(runHarnessWorker({ policy, workerEntry, action: "crash", input: null }), "WORKER_EXIT_NONZERO");
  const declared = await rejectsWith(runHarnessWorker({ policy, workerEntry, action: "fail", input: null }), "FIXTURE_FAILED");
  assert.equal(declared.unknownOutcome, false);
});

test("policy rejects invalid roots and worker refuses a workspace replaced by a symlink", async (t) => {
  const { dir, workspace, policy } = await setup(t, "workspace-write");
  await assert.rejects(() => resolveSandboxPolicy({ workspaceRoot: "relative/path" }), (error: unknown) =>
    error instanceof HarnessWorkerError && error.code === "SANDBOX_INVALID_ROOT");
  await assert.rejects(() => resolveSandboxPolicy({ workspaceRoot: `${workspace}\0bad` }), (error: unknown) =>
    error instanceof HarnessWorkerError && error.code === "SANDBOX_INVALID_ROOT");
  await assert.rejects(() => resolveSandboxPolicy({ workspaceRoot: join(dir, "work*") }), (error: unknown) =>
    error instanceof HarnessWorkerError && error.code === "SANDBOX_INVALID_ROOT");
  const copiedEntry = join(workspace, "worker-entry.mjs");
  await copyFile(workerEntry, copiedEntry);
  await rejectsWith(
    runHarnessWorker({ policy, workerEntry: copiedEntry, action: "echo", input: "no" }),
    "WORKER_INVALID_ENTRY",
  );
  const outside = join(dir, "outside-dir");
  await mkdir(outside);
  await rename(workspace, join(dir, "workspace-real"));
  await symlink(outside, workspace, "dir");
  await rejectsWith(
    runHarnessWorker({ policy, workerEntry, action: "echo", input: "should-not-run" }),
    "SANDBOX_ROOT_CHANGED",
  );
});
