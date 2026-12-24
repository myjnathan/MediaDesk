import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { BriefingUpstreamError } from "../apps/desktop/src/core/briefing-engine.ts";
import { parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { officialStoryFixture } from "./helpers/official-story-fixture.ts";

const checkpointModule = new URL("../apps/desktop/src/main/story-checkpoint.ts", import.meta.url).href;
const sqliteModule = new URL("../packages/core/src/storage/sqlite-storage-driver.ts", import.meta.url).href;
const scenes = await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8");
const fixturePages = JSON.parse(scenes) as Array<Record<string, unknown>>;
const quote = "留白引导读者的视线";
const sourceUrl = "https://example.org/source";
const goal = "搜索留白构图，做一篇小红书";
const secret = "brave-secret-key";
const TTL_MS = 15 * 60 * 1000;

function bilingualResponse() {
  const xText = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
  return JSON.stringify({
    xhs: {
      title: "雨天手机摄影避坑",
      body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门，画面会干净很多。",
      tags: ["摄影", "手机摄影", "雨天"],
      pages: fixturePages,
    },
    x: { text: xText, posts: [xText] },
  });
}

function searchPayload() {
  return Response.json({
    web: { results: [{ title: "摄影", url: sourceUrl, description: quote, date: "2002-10-01" }] },
  });
}

const cleanupStacks = new WeakMap<TestContext, Array<() => void>>();

async function tempDir(t: TestContext, prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  const closers: Array<() => void> = [];
  cleanupStacks.set(t, closers);
  t.after(async () => {
    for (const close of closers.splice(0)) close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return dir;
}

function openSqlite(t: TestContext, rootDir: string) {
  const storage = new SqliteStorageDriver({ rootDir });
  cleanupStacks.get(t)?.push(() => storage.close());
  return storage;
}

function cachedSources() {
  return [{ title: "摄影", snippet: quote, url: sourceUrl, date: "2002-10-01" }];
}

test("pending and unknown operations survive a real process kill through SQLite", async t => {
  const root = await tempDir(t, "checkpoint-restart-");
  const dataDir = join(root, "data");
  await mkdir(dataDir, { recursive: true });
  const worker = join(root, "worker.mjs");
  await writeFile(worker, [
    `import { SqliteStorageDriver } from ${JSON.stringify(sqliteModule)};`,
    `import { StoryCheckpointStore } from ${JSON.stringify(checkpointModule)};`,
    `const storage = new SqliteStorageDriver({ rootDir: ${JSON.stringify(dataDir)} });`,
    "const store = new StoryCheckpointStore(() => 5000, storage);",
    "store.beginOperation('op-pending');",
    "store.markUnknown('op-unknown');",
    "storage.close();",
    "process.kill(process.pid, 'SIGKILL');",
    "process.stderr.write('DID_NOT_KILL');",
    "process.exit(0);",
  ].join("\n"));
  const child = spawnSync(process.execPath, [worker], { encoding: "utf8" });
  const childOutput = `${child.stdout ?? ""}${child.stderr ?? ""}`;
  assert.equal(childOutput.includes("DID_NOT_KILL"), false, childOutput);
  if (process.platform === "win32") {
    assert.ok(child.signal !== null || (child.status !== null && child.status !== 0), childOutput);
  } else {
    assert.equal(child.signal, "SIGKILL", childOutput);
  }

  const storage = openSqlite(t, dataDir);
  const reopened = new StoryCheckpointStore(() => 9000, storage);
  const pending = reopened.peek("op-pending");
  assert.equal(pending?.status, "pending");
  assert.ok(pending?.opId);
  assert.ok((pending?.revision ?? 0) > 0);
  const unknown = reopened.peek("op-unknown");
  assert.equal(unknown?.status, "unknown");
  assert.equal(unknown?.lastCallStatus, "unknown");
  assert.equal(new StoryCheckpointStore().peek("op-unknown"), undefined);

  reopened.resolveOperation("op-pending", { opId: pending.opId, revision: pending.revision }, { query: "留白构图" });
  storage.close();
  const second = openSqlite(t, dataDir);
  const reloaded = new StoryCheckpointStore(() => 10000, second);
  assert.equal(reloaded.peek("op-pending")?.status, "done");
  assert.equal(reloaded.peek("op-pending")?.query, "留白构图");
  assert.equal(reloaded.peek("op-unknown")?.status, "unknown");
});

test("TTL and capacity eviction skip unknown and pending entries", async t => {
  const dataDir = await tempDir(t, "checkpoint-evict-");
  const storage = openSqlite(t, dataDir);
  let now = 1_000_000;
  const store = new StoryCheckpointStore(() => now, storage);
  const pending = store.beginOperation("pending-key");
  store.markUnknown("unknown-key");
  for (let i = 0; i < 40; i++) {
    now += 1000;
    store.saveSources(`cache-${i}`, {
      sources: cachedSources(), query: "q" + i, notice: "n" + i, context: "c" + i,
    });
  }
  assert.equal(store.peek("pending-key")?.status, "pending");
  assert.equal(store.peek("pending-key")?.opId, pending.opId);
  assert.equal(store.peek("unknown-key")?.status, "unknown");
  assert.equal(store.peek("cache-0"), undefined);
  assert.ok(store.peek("cache-39"));
  assert.ok(store.size() <= 34, "at most 32 evictable entries plus protected pending/unknown");

  now += TTL_MS + 1;
  assert.equal(store.peek("pending-key")?.status, "pending");
  assert.equal(store.peek("unknown-key")?.status, "unknown");
  assert.equal(store.peek("cache-39"), undefined);

  storage.close();
  const reopened = openSqlite(t, dataDir);
  const restarted = new StoryCheckpointStore(() => now, reopened);
  assert.equal(restarted.peek("pending-key")?.status, "pending");
  assert.equal(restarted.peek("unknown-key")?.status, "unknown");
});

test("late resolution after cancel or manual edit is discarded and never persisted over edits", async t => {
  const dataDir = await tempDir(t, "checkpoint-late-");
  const storage = openSqlite(t, dataDir);
  let now = 2_000_000;
  const store = new StoryCheckpointStore(() => now, storage);

  const cancelledOp = store.beginOperation("cancelled-key");
  assert.equal(store.cancelOperation("cancelled-key", cancelledOp.opId), true);
  assert.equal(store.peek("cancelled-key")?.status, "cancelled");
  assert.equal(
    store.resolveOperation("cancelled-key", cancelledOp, { notice: "late cancelled payload", sources: cachedSources() }),
    false,
  );
  const afterCancel = store.peek("cancelled-key");
  assert.equal(afterCancel?.status, "cancelled");
  assert.equal(afterCancel?.notice, undefined);

  const editedOp = store.beginOperation("edited-key");
  now += 50;
  store.saveSources("edited-key", { sources: cachedSources(), query: "manual", notice: "manual edit", context: "hand" });
  const manualRevision = store.recordManualEdit("edited-key");
  assert.notEqual(manualRevision, editedOp.revision);
  assert.equal(store.resolveOperation("edited-key", editedOp, { notice: "late overwrite", query: "stale" }), false);
  const afterEdit = store.peek("edited-key");
  assert.equal(afterEdit?.notice, "manual edit");
  assert.equal(afterEdit?.query, "manual");
  assert.equal(afterEdit?.revision, manualRevision);

  store.cancelOperation("edited-key");
  storage.close();
  const reopened = openSqlite(t, dataDir);
  const restarted = new StoryCheckpointStore(() => now, reopened);
  assert.equal(restarted.peek("cancelled-key")?.status, "cancelled");
  assert.equal(restarted.peek("edited-key")?.status, "cancelled");
  assert.equal(restarted.peek("edited-key")?.notice, "manual edit");
});

test("partial mock storage and default constructor stay cleanly in memory", async t => {
  const dataDir = await tempDir(t, "checkpoint-memory-");
  const partialStorage = { readJson: async () => ({ disabled: [] }) };
  const store = new StoryCheckpointStore(() => 3_000_000, partialStorage);
  const op = store.beginOperation("memory-key");
  assert.equal(store.peek("memory-key")?.status, "pending");
  assert.equal(store.resolveOperation("memory-key", op), true);
  assert.equal(store.peek("memory-key")?.status, "done");
  assert.deepEqual(await readdir(dataDir), []);

  const scratch = new StoryCheckpointStore();
  scratch.markUnknown("job");
  assert.equal(scratch.peek("job")?.lastCallStatus, "unknown");
  assert.equal(new StoryCheckpointStore().peek("job"), undefined);
});

test("storyTools persists unknown across restart and blocks automatic re-execution", async t => {
  const dataDir = await tempDir(t, "checkpoint-tools-");
  const settings = { disabled: [], custom: [], searchMode: "auto", searchProvider: "brave", memoryEnabled: false };
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const edition = parseBilingualEdition(bilingualResponse());

  let firstCalls = 0;
  const firstFixture = officialStoryFixture(edition, async () => {
    firstCalls += 1;
    throw new BriefingUpstreamError("timeout", 0, {});
  });
  const firstStorage = openSqlite(t, dataDir);
  await firstStorage.writeJson("creator/extensions-v1.json", settings);
  const firstDeps = {
    dataDir,
    storage: firstStorage,
    checkpoints: new StoryCheckpointStore(Date.now, firstStorage),
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : secret },
    officialStory: firstFixture.config,
  } as unknown as DesktopIpcDependencies;
  const firstRun = storyTools(firstDeps);
  const first = await firstRun({ op: "story-bilingual", goal });
  assert.equal(first.ok, false);
  assert.equal(first.error.code, "CONFIRM_RETRY_REQUIRED");
  assert.equal(requests, 1);
  assert.equal(firstCalls, 1);
  assert.deepEqual(firstFixture.counts(), { opened: 1, generated: 1, closed: 1 });
  firstStorage.close();

  let retryCalls = 0;
  const secondFixture = officialStoryFixture(edition, async () => { retryCalls += 1; return edition; });
  const secondStorage = openSqlite(t, dataDir);
  const secondDeps = {
    dataDir,
    storage: secondStorage,
    checkpoints: new StoryCheckpointStore(Date.now, secondStorage),
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : secret },
    officialStory: secondFixture.config,
  } as unknown as DesktopIpcDependencies;
  const secondRun = storyTools(secondDeps);
  const blocked = await secondRun({ op: "story-bilingual", goal });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "CONFIRM_RETRY_REQUIRED");
  assert.match(JSON.stringify(blocked), /结果未知.*计费.*重试/);
  assert.equal(retryCalls, 0);
  assert.deepEqual(secondFixture.counts(), { opened: 0, generated: 0, closed: 0 });
  assert.equal(requests, 1);

  const confirmed = await secondRun({ op: "story-bilingual", goal, confirmRetry: true });
  assert.ok(confirmed.ok, JSON.stringify(confirmed));
  assert.equal(retryCalls, 1);
  assert.deepEqual(secondFixture.counts(), { opened: 1, generated: 1, closed: 1 });
  assert.equal(requests, 2);
  assert.equal((await secondRun({ op: "story-bilingual", goal })).ok, true);
  assert.equal(retryCalls, 2);
  assert.deepEqual(secondFixture.counts(), { opened: 2, generated: 2, closed: 2 });
});

test("storyTools persists cancelled on stop and allows a fresh run after restart", async t => {
  const dataDir = await tempDir(t, "checkpoint-stop-");
  const storage = openSqlite(t, dataDir);
  await storage.writeJson("creator/extensions-v1.json", {
    disabled: [], custom: [], searchMode: "auto", searchProvider: "brave", memoryEnabled: false,
  });
  const edition = parseBilingualEdition(bilingualResponse());
  let calls = 0;
  let entered!: () => void;
  const enteredComplete = new Promise<void>(resolve => { entered = resolve; });
  t.mock.method(globalThis, "fetch", async () => searchPayload());
  const fixture = officialStoryFixture(edition, async (_session, input) => {
    calls += 1;
    entered();
    return await new Promise((_resolve, reject) => {
      input.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  });
  const deps = {
    dataDir,
    storage,
    checkpoints: new StoryCheckpointStore(Date.now, storage),
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : secret },
    officialStory: fixture.config,
  } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);
  const pending = run({ op: "story-bilingual", goal });
  await enteredComplete;
  assert.equal(calls, 1);
  await run({ op: "story-stop" });
  assert.equal((await pending).ok, false);
  assert.equal(calls, 1);
  assert.deepEqual(fixture.counts(), { opened: 1, generated: 1, closed: 1 });
  const cancelled = [...deps.checkpoints.entries.values()].filter(entry => entry.status === "cancelled");
  assert.equal(cancelled.length, 1);
  storage.close();

  const reopened = openSqlite(t, dataDir);
  const restartedFixture = officialStoryFixture(edition);
  const restartedRun = storyTools({
    dataDir,
    storage: reopened,
    checkpoints: new StoryCheckpointStore(Date.now, reopened),
    vault: deps.vault,
    officialStory: restartedFixture.config,
  } as unknown as DesktopIpcDependencies);
  const retried = await restartedRun({ op: "story-bilingual", goal });
  assert.ok(retried.ok, JSON.stringify(retried));
  assert.deepEqual(restartedFixture.counts(), { opened: 1, generated: 1, closed: 1 });
});

test("packages/core sources never import electron", async () => {
  const root = fileURLToPath(new URL("../packages/core/src", import.meta.url));
  const files = await readdir(root, { recursive: true });
  const pattern = /from\s+["']electron["']|import\(["']electron["']\)/;
  for (const name of files) {
    if (!String(name).endsWith(".ts")) continue;
    const content = await readFile(join(root, String(name)), "utf8");
    assert.doesNotMatch(content, pattern, String(name));
  }
});
