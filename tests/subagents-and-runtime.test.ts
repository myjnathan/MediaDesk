import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  SubagentCoordinator,
  SubagentError,
} from "../packages/core/src/subagents/subagent-coordinator.ts";
import {
  MediaDeskRuntime,
  MediaDeskRuntimeError,
} from "../packages/core/src/facade/media-desk-runtime.ts";
import {
  FileStorageDriver,
  MemoryStorageDriver,
} from "../packages/core/src/storage/storage-driver.ts";
import type {
  DraftPushInput,
  DraftPushTransport,
} from "../packages/core/src/studio/draft-first.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";
import type {
  McpContentSource,
  McpDraft,
  McpDraftRequest,
} from "../packages/core/src/mcp-client/index.ts";

const NOW = new Date("2026-12-06T12:00:00.000Z");

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolveFn: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    resolveFn = resolve;
  });
  return { promise, resolve: resolveFn };
}

test("coordinator runs a subagent and emits queued/running/succeeded states", async () => {
  const coordinator = new SubagentCoordinator({ now: () => NOW });
  coordinator.register("echo", async (input) => input);
  const states: string[] = [];
  coordinator.on("state", (record) => {
    states.push(record.state);
  });

  const handle = coordinator.submit("echo", { ok: true });
  const record = await handle.done;

  assert.equal(record.id, handle.id);
  assert.equal(record.type, "echo");
  assert.equal(record.state, "succeeded");
  assert.deepEqual(record.result, { ok: true });
  assert.equal(record.createdAt, NOW.toISOString());
  assert.equal(record.startedAt, NOW.toISOString());
  assert.equal(record.finishedAt, NOW.toISOString());
  assert.deepEqual(states, ["queued", "running", "succeeded"]);
  assert.equal(coordinator.get(handle.id)?.state, "succeeded");
  assert.equal(coordinator.list().length, 1);
  await coordinator.close();
});

test("coordinator enforces maxConcurrent and queues the rest", async () => {
  const gate = deferred<void>();
  const started = deferred<void>();
  let invocations = 0;
  const coordinator = new SubagentCoordinator({ now: () => NOW, maxConcurrent: 1 });
  coordinator.register("gated", async (input) => {
    invocations += 1;
    started.resolve();
    await gate.promise;
    return input;
  });

  const first = coordinator.submit("gated", "a");
  await started.promise;
  const second = coordinator.submit("gated", "b");

  assert.equal(coordinator.get(first.id)?.state, "running");
  assert.equal(coordinator.get(second.id)?.state, "queued");
  assert.equal(invocations, 1);

  gate.resolve();
  const [firstRecord, secondRecord] = await Promise.all([first.done, second.done]);
  assert.equal(firstRecord.state, "succeeded");
  assert.equal(secondRecord.state, "succeeded");
  assert.equal(invocations, 2);
  await coordinator.close();
});

test("coordinator records failures and reports progress without rejecting done", async () => {
  const coordinator = new SubagentCoordinator({ now: () => NOW });
  coordinator.register("fail", async () => {
    throw new Error("handler boom");
  });
  coordinator.register("progress", async (_input, context) => {
    context.emit("phase-1");
    context.emit("phase-2");
    return "done";
  });

  const failed = await coordinator.submit("fail").done;
  assert.equal(failed.state, "failed");
  assert.equal(failed.error, "handler boom");

  const messages: string[] = [];
  coordinator.on("progress", (_record, message) => {
    if (message) messages.push(message);
  });
  const handle = coordinator.submit("progress");
  const finished = await handle.done;
  assert.deepEqual(finished.progress, ["phase-1", "phase-2"]);
  assert.deepEqual(messages, ["phase-1", "phase-2"]);
  assert.equal(finished.result, "done");
  await coordinator.close();
});

test("coordinator cancels queued and running subagents", async () => {
  const gate = deferred<void>();
  const started = deferred<void>();
  let aborted = false;
  const coordinator = new SubagentCoordinator({ now: () => NOW, maxConcurrent: 1 });
  coordinator.register("slow", async (_input, context) => {
    started.resolve();
    await gate.promise;
    return "released";
  });
  coordinator.register("abortable", async (_input, context) => {
    context.signal.addEventListener("abort", () => {
      aborted = true;
    });
    started.resolve();
    await new Promise<void>((resolve) => context.signal.addEventListener("abort", () => resolve()));
    throw new Error("aborted by signal");
  });

  const running = coordinator.submit("slow", null);
  await started.promise;
  const queued = coordinator.submit("slow", null);
  assert.equal(coordinator.cancel(queued.id), true);
  assert.equal((await queued.done).state, "cancelled");

  gate.resolve();
  assert.equal((await running.done).state, "succeeded");

  const abortStarted = deferred<void>();
  started.promise.then(() => abortStarted.resolve());
  const abortable = coordinator.submit("abortable", null);
  await abortStarted.promise;
  assert.equal(coordinator.cancel(abortable.id), true);
  const cancelled = await abortable.done;
  assert.equal(cancelled.state, "cancelled");
  assert.equal(aborted, true);
  assert.equal(coordinator.cancel(abortable.id), false);
  await coordinator.close();
});

test("coordinator rejects unknown types and duplicate registration", async () => {
  const coordinator = new SubagentCoordinator();
  assert.throws(() => coordinator.submit("missing"), SubagentError);
  coordinator.register("once", async () => undefined);
  assert.throws(() => coordinator.register("once", async () => undefined), SubagentError);
  await coordinator.close();
});

function fakeMcp(draft: McpDraft): McpContentSource {
  return {
    listServers: () => [],
    fetchDocumentAsDraft: async (input: McpDraftRequest): Promise<McpDraft> => ({
      ...draft,
      serverId: input.serverId,
      sourceDocumentId: input.documentId,
    }),
  };
}

test("runtime persists briefings, drafts, snapshots, and subagent results", async () => {
  const storage = new MemoryStorageDriver();
  const vault = new LocalCredentialVault("runtime-passphrase");
  const source = fakeMcp({
    id: "notion:page-1",
    serverId: "notion",
    source: "notion",
    sourceDocumentId: "page-1",
    title: "Imported",
    markdown: "# Imported",
    fetchedAt: NOW.toISOString(),
  });
  const runtime = await MediaDeskRuntime.create({
    storage,
    vault,
    mcp: source,
    now: () => NOW,
    generateBriefing: async () => ({
      status: "generated",
      generatedAt: NOW.toISOString(),
      summary: "今日简报",
      model: "gpt-test",
      sourceCount: 2,
    }),
    syncPlatforms: async (platforms) =>
      (platforms ?? []).map((platform) => ({
        platform,
        accountName: `${platform}-account`,
        followers: 1,
        viewsLast7d: 2,
        syncedAt: NOW.toISOString(),
      })),
  });

  const briefing = await runtime.generateBriefing();
  assert.ok(briefing.id.startsWith("brief_"));
  assert.equal(briefing.summary, "今日简报");
  assert.equal((await runtime.listBriefings()).length, 1);
  assert.equal((await runtime.latestBriefing())?.id, briefing.id);

  const snapshots = await runtime.syncPlatforms(["x", "douyin"]);
  assert.equal(snapshots.length, 2);
  assert.equal((await runtime.listSnapshots()).length, 2);

  const draft = await runtime.importMcpDraft({ serverId: "notion", documentId: "page-1" });
  assert.ok(draft.id.startsWith("draft_"));
  assert.equal(draft.title, "Imported");
  assert.equal(draft.status, "draft");
  assert.equal((await runtime.listDrafts()).length, 1);

  const pushed = await runtime.pushDraft(draft.id);
  assert.equal(pushed.status, "pushed");
  assert.equal((await runtime.listDrafts())[0].status, "pushed");

  runtime.subagents.register("echo", async (input) => input);
  assert.deepEqual(await runtime.runSubagent("echo", { value: 7 }), { value: 7 });
  const records = await runtime.listSubagents();
  assert.equal(records.length, 1);
  assert.equal(records[0].state, "succeeded");

  const started = await runtime.startSubagent("echo", "again");
  assert.equal(started.type, "echo");
  assert.ok(["queued", "running", "succeeded"].includes(started.state));

  const reopened = await MediaDeskRuntime.create({ storage, vault, now: () => NOW });
  assert.equal((await reopened.listDrafts())[0].status, "pushed");
  assert.equal((await reopened.listBriefings()).length, 1);
  assert.equal((await reopened.listSnapshots()).length, 2);

  await reopened.close();
  await runtime.close();
});

test("runtime reports unconfigured capabilities and missing drafts", async () => {
  const runtime = await MediaDeskRuntime.create({
    storage: new MemoryStorageDriver(),
    vault: new LocalCredentialVault("runtime-passphrase"),
    now: () => NOW,
  });

  await assert.rejects(runtime.generateBriefing(), (error: unknown) => {
    assert.ok(error instanceof MediaDeskRuntimeError);
    assert.equal(error.code, "briefing_not_configured");
    return true;
  });
  await assert.rejects(runtime.syncPlatforms(["x"]), (error: unknown) => {
    assert.ok(error instanceof MediaDeskRuntimeError);
    assert.equal(error.code, "sync_not_configured");
    return true;
  });
  await assert.rejects(
    runtime.importMcpDraft({ serverId: "notion", documentId: "x" }),
    (error: unknown) => {
      assert.ok(error instanceof MediaDeskRuntimeError);
      assert.equal(error.code, "mcp_not_configured");
      return true;
    },
  );
  await assert.rejects(runtime.pushDraft("missing"), (error: unknown) => {
    assert.ok(error instanceof MediaDeskRuntimeError);
    assert.equal(error.code, "draft_not_found");
    return true;
  });
  await runtime.close();
});

// --- Slice 3: draft editing & Draft-First push --------------------------------

async function makeDraftRuntime(options: {
  dir?: string;
  transport?: DraftPushTransport;
  now?: () => Date;
} = {}): Promise<{ runtime: MediaDeskRuntime; dir: string; storage: FileStorageDriver }> {
  const dir = options.dir ?? (await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-drafts-")));
  const storage = new FileStorageDriver({ rootDir: dir });
  const source = fakeMcp({
    id: "notion:page-1",
    serverId: "notion",
    source: "notion",
    sourceDocumentId: "page-1",
    title: "Imported",
    markdown: "# Imported",
    fetchedAt: NOW.toISOString(),
  });
  const runtime = new MediaDeskRuntime({
    storage,
    vault: new LocalCredentialVault("runtime-passphrase"),
    mcp: source,
    now: options.now ?? (() => NOW),
    draftTransport: options.transport,
  });
  return { runtime, dir, storage };
}

test("getDraft and saveDraft update persisted drafts with a fresh updatedAt", async () => {
  let now = new Date("2026-12-06T12:00:00.000Z");
  const { runtime, dir } = await makeDraftRuntime({ now: () => now });
  const draft = await runtime.importMcpDraft({ serverId: "notion", documentId: "page-1" });
  assert.equal((await runtime.getDraft(draft.id)).title, "Imported");

  now = new Date("2026-12-06T13:00:00.000Z");
  const saved = await runtime.saveDraft(draft.id, { title: "新标题", markdown: "# 新正文" });
  assert.equal(saved.title, "新标题");
  assert.equal(saved.markdown, "# 新正文");
  assert.equal(saved.updatedAt, now.toISOString());

  const partial = await runtime.saveDraft(draft.id, { markdown: "# 只改正文" });
  assert.equal(partial.title, "新标题");
  assert.equal(partial.markdown, "# 只改正文");

  const reopened = new FileStorageDriver({ rootDir: dir });
  const reread = (await reopened.readJson<Array<Record<string, unknown>>>("runtime/drafts.json"))!;
  assert.equal(reread[0]!.title, "新标题");

  await assert.rejects(runtime.getDraft("draft_missing"), (error: unknown) => {
    assert.ok(error instanceof MediaDeskRuntimeError);
    assert.equal(error.code, "draft_not_found");
    return true;
  });
  await runtime.close();
});

test("pushDraftToDrafts pushes once, records drafts mode, and survives a reopen", async () => {
  const calls: DraftPushInput[] = [];
  const transport: DraftPushTransport = {
    async pushToDraftBox(input) {
      calls.push(input);
      return { remoteDraftId: "remote-1", url: "https://drafts.example/1" };
    },
  };
  const { runtime, dir } = await makeDraftRuntime({ transport });
  const draft = await runtime.importMcpDraft({ serverId: "notion", documentId: "page-1" });

  const pushed = await runtime.pushDraftToDrafts(draft.id, "xiaohongshu");
  assert.equal(pushed.status, "pushed");
  assert.equal(pushed.pushMode, "drafts");
  assert.equal(pushed.platform, "xiaohongshu");
  assert.equal(pushed.remoteDraftId, "remote-1");
  assert.equal(pushed.url, "https://drafts.example/1");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.platform, "xiaohongshu");
  assert.equal(calls[0]!.draftId, draft.id);

  const reopenedRuntime = new MediaDeskRuntime({ storage: new FileStorageDriver({ rootDir: dir }) });
  const reread = await reopenedRuntime.getDraft(draft.id);
  assert.equal(reread.status, "pushed");
  assert.equal(reread.pushMode, "drafts");
  assert.equal(reread.platform, "xiaohongshu");
  await reopenedRuntime.close();
  await runtime.close();
});

test("pushDraftToDrafts maps missing transport, unknown platform, and missing draft", async () => {
  const { runtime } = await makeDraftRuntime();
  const draft = await runtime.importMcpDraft({ serverId: "notion", documentId: "page-1" });

  await assert.rejects(runtime.pushDraftToDrafts(draft.id, "douyin"), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal((error as { code?: string }).code, "push_not_configured");
    return true;
  });
  await assert.rejects(
    runtime.pushDraftToDrafts(draft.id, "myspace" as "douyin"),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "unsupported_platform");
      return true;
    },
  );
  await assert.rejects(runtime.pushDraftToDrafts("draft_missing", "douyin"), (error: unknown) => {
    assert.ok(error instanceof MediaDeskRuntimeError);
    assert.equal(error.code, "draft_not_found");
    return true;
  });
  await runtime.close();
});

test("legacy pushDraft keeps local-only semantics without pushMode", async () => {
  const { runtime } = await makeDraftRuntime();
  const draft = await runtime.importMcpDraft({ serverId: "notion", documentId: "page-1" });
  const pushed = await runtime.pushDraft(draft.id);
  assert.equal(pushed.status, "pushed");
  assert.equal(pushed.pushMode, undefined);
  assert.equal(pushed.platform, undefined);
  await runtime.close();
});

test("createDraft writes a local draft with default title and timestamp", async () => {
  const { runtime, dir } = await makeDraftRuntime();
  const draft = await runtime.createDraft();
  assert.ok(draft.id.startsWith("draft_"));
  assert.equal(draft.title, "未命名草稿");
  assert.equal(draft.markdown, "");
  assert.equal(draft.source, "local");
  assert.equal(draft.serverId, "");
  assert.equal(draft.sourceDocumentId, "");
  assert.equal(draft.status, "draft");
  assert.equal(draft.createdAt, NOW.toISOString());
  assert.equal(draft.fetchedAt, NOW.toISOString());
  assert.equal(draft.importedAt, NOW.toISOString());

  const blank = await runtime.createDraft({ title: "   ", markdown: "# 正文" });
  assert.equal(blank.title, "未命名草稿");
  assert.equal(blank.markdown, "# 正文");
  assert.notEqual(blank.id, draft.id);

  const reopened = new FileStorageDriver({ rootDir: dir });
  const stored = (await reopened.readJson<Array<Record<string, unknown>>>("runtime/drafts.json"))!;
  assert.equal(stored.length, 2);
  assert.equal(stored[1]!.source, "local");

  await runtime.close();
});

test("createDraft rejects markdown above 20000 characters", async () => {
  const { runtime } = await makeDraftRuntime();
  await assert.rejects(
    runtime.createDraft({ title: "长文", markdown: "x".repeat(20001) }),
    (error: unknown) => {
      assert.ok(error instanceof MediaDeskRuntimeError);
      assert.equal(error.code, "invalid_payload");
      return true;
    },
  );
  assert.equal((await runtime.listDrafts()).length, 0);
  await runtime.close();
});

test("saveBriefing persists an externally generated briefing", async () => {
  const { runtime, dir } = await makeDraftRuntime();
  const saved = await runtime.saveBriefing({
    status: "generated",
    generatedAt: NOW.toISOString(),
    summary: "外部简报",
    model: "gpt-test",
    sourceCount: 1,
  });
  assert.ok(saved.id.startsWith("brief_"));
  assert.equal((await runtime.latestBriefing())?.summary, "外部简报");

  const reopened = new MediaDeskRuntime({ storage: new FileStorageDriver({ rootDir: dir }) });
  assert.equal((await reopened.listBriefings()).length, 1);
  assert.equal((await reopened.latestBriefing())?.id, saved.id);
  await reopened.close();
  await runtime.close();
});
