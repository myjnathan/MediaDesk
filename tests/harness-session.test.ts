import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  HarnessError,
  HarnessSession,
  type HarnessSessionInput,
} from "../packages/core/src/harness/index.ts";
import { resolveSandboxPolicy } from "../packages/core/src/harness/sandbox-policy.ts";

async function setup(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "md-harness-session-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const storage = new FileStorageDriver({ rootDir: join(dir, "data") });
  const workspace = join(dir, "workspace");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(workspace);
  const sandbox = await resolveSandboxPolicy({ mode: "read-only", workspaceRoot: workspace });
  const input: HarnessSessionInput = {
    id: "session-one",
    goal: "验证会话事件日志",
    steps: [
      { id: "one", title: "第一步", action: "echo", input: { value: 1 } },
      { id: "two", title: "第二步", action: "echo", input: { value: 2 } },
    ],
    sandbox,
  };
  return { storage, sandbox, input };
}

test("new session appends ordered events, persists results and folds to completed", async (t) => {
  const { storage, input } = await setup(t);
  const session = await HarnessSession.create(storage, input);
  assert.equal(session.snapshot().status, "running");
  assert.deepEqual(session.snapshot().steps.map((step) => step.status), ["queued", "queued"]);
  await assert.rejects(() => HarnessSession.create(storage, input), (error: unknown) =>
    error instanceof HarnessError && error.code === "HARNESS_SESSION_EXISTS");

  await session.append({ type: "step.started", stepId: "one", operationId: "op-one" });
  await session.append({ type: "step.completed", stepId: "one", operationId: "op-one", data: { result: { value: 1 } } });
  await session.append({ type: "step.started", stepId: "two", operationId: "op-two" });
  await session.append({ type: "step.completed", stepId: "two", operationId: "op-two", data: { result: { value: 2 } } });
  const snapshot = session.snapshot();
  assert.equal(snapshot.status, "completed");
  assert.deepEqual(snapshot.steps.map((step) => step.status), ["completed", "completed"]);
  assert.deepEqual(snapshot.steps[1]?.result, { value: 2 });

  const loaded = await HarnessSession.load(storage, input.id);
  assert.deepEqual(loaded.events().map((event) => event.seq), [1, 2, 3, 4, 5]);
  assert.deepEqual(loaded.events().map((event) => event.type), [
    "session.created", "step.started", "step.completed", "step.started", "step.completed",
  ]);
  assert.deepEqual(loaded.snapshot(), snapshot);
  await assert.rejects(
    () => loaded.append({ type: "session.cancelled" }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_INVALID_EVENT",
  );
  assert.equal((await HarnessSession.load(storage, input.id)).events().length, 5);
});

test("invalid transitions, operation mismatch and duplicate step ids fail closed", async (t) => {
  const { storage, input } = await setup(t);
  await assert.rejects(
    () => HarnessSession.create(storage, { ...input, steps: [input.steps[0]!, input.steps[0]!] }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_INVALID_SESSION",
  );
  const session = await HarnessSession.create(storage, input);
  await assert.rejects(
    () => session.append({ type: "step.completed", stepId: "one", operationId: "op-one", data: { result: 1 } }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_INVALID_EVENT",
  );
  await session.append({ type: "step.started", stepId: "one", operationId: "op-one" });
  await assert.rejects(
    () => session.append({ type: "step.completed", stepId: "one", operationId: "other", data: { result: 1 } }),
    (error: unknown) => error instanceof HarnessError && error.code === "HARNESS_INVALID_EVENT",
  );
  assert.equal((await HarnessSession.load(storage, input.id)).events().length, 2);
});

test("corrupt, non-contiguous or unknown-version persisted logs are rejected without rewrite", async (t) => {
  const { storage, input } = await setup(t);
  const key = `harness/sessions/${input.id}.json`;
  const original = { version: 1, id: input.id, events: [{ seq: 2, at: new Date().toISOString(), type: "session.created" }] };
  await storage.writeJson(key, original);
  await assert.rejects(() => HarnessSession.load(storage, input.id), (error: unknown) =>
    error instanceof HarnessError && error.code === "HARNESS_CORRUPT_LOG");
  assert.deepEqual(await storage.readJson(key), original);

  await storage.writeJson(key, { version: 99, id: input.id, events: [] });
  await assert.rejects(() => HarnessSession.load(storage, input.id), (error: unknown) =>
    error instanceof HarnessError && error.code === "HARNESS_CORRUPT_LOG");
  await storage.writeText(key, "{truncated");
  await assert.rejects(() => HarnessSession.load(storage, input.id), (error: unknown) =>
    error instanceof HarnessError && error.code === "HARNESS_CORRUPT_LOG");
  assert.equal(await storage.readText(key), "{truncated");
  await assert.rejects(() => HarnessSession.load(storage, "missing-session"), (error: unknown) =>
    error instanceof HarnessError && error.code === "HARNESS_SESSION_NOT_FOUND");
});

test("concurrent appends from separate handles serialize without losing events", async (t) => {
  const { storage, input } = await setup(t);
  await HarnessSession.create(storage, input);
  const left = await HarnessSession.load(storage, input.id);
  const right = await HarnessSession.load(storage, input.id);
  await Promise.all([
    left.append({ type: "step.started", stepId: "one", operationId: "op-left" }),
    right.append({ type: "step.started", stepId: "two", operationId: "op-right" }),
  ]);
  const loaded = await HarnessSession.load(storage, input.id);
  assert.deepEqual(loaded.events().map((event) => event.seq), [1, 2, 3]);
  assert.deepEqual(loaded.snapshot().steps.map((step) => step.status), ["running", "running"]);
});
