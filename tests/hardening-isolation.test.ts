import assert from "node:assert/strict";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  SCHEDULE_STORAGE_KEY, ScheduleError, ScheduleScheduler, ScheduleStore, scheduleItemDigest,
} from "../packages/core/src/schedule/index.ts";
import { StoryCheckpointStore, storyFingerprint } from "../apps/desktop/src/main/story-checkpoint.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { BriefingUpstreamError } from "../apps/desktop/src/core/briefing-engine.ts";
import { createCreatorAccount, currentCreatorAccountId, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import { creatorMemory } from "../apps/desktop/src/main/creator-memory.ts";
import { creatorTurn } from "../apps/desktop/src/main/creator-tools.ts";
import { createBackgroundDelegateRunner } from "../apps/desktop/src/main/background-delegate-runner.ts";
import {
  BackgroundDelegateService, delegateCheckpointKey,
  type BackgroundDelegate, type DelegateAlert, type DelegateRunner,
} from "../apps/desktop/src/main/background-delegate.ts";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { creatorWiki } from "../apps/desktop/src/main/creator-wiki.ts";
import { pinnedRootReal, validateFolderPath } from "../apps/desktop/src/main/creator-library-store.ts";
import { saveXhsDraft } from "../apps/desktop/src/main/xhs-draft.ts";
import { workHandlers } from "../apps/desktop/src/main/works.ts";
import { loadDeepSeekLocalConfig } from "../apps/desktop/src/main/deepseek-local-config.ts";
import { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { SessionWindow } from "../apps/desktop/src/main/session-types.ts";
import { makeFakeTransport } from "./helpers/mcp-config-harness.ts";

const fixturePages = JSON.parse(
  await fsp.readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"),
) as Array<Record<string, unknown>>;
const QUOTE = "留白引导读者的视线";
const SOURCE_URL = "https://example.org/source";
const GOAL = "搜索留白构图，做一篇小红书";
const sha = (value: string | Buffer) => crypto.createHash("sha256").update(value).digest("hex");

async function tempDir(t: TestContext, prefix = "md-hardening-"): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

function groundedResponse(): string {
  return JSON.stringify(fixturePages.map((page) => ({ ...page, source: 1, quote: QUOTE })));
}

function searchPayload(): Response {
  return Response.json({
    web: { results: [{ title: "摄影", url: SOURCE_URL, description: QUOTE, date: "2002-10-01" }] },
  });
}

function pageImage(marker: number): Uint8Array {
  const buffer = Buffer.alloc(96, marker);
  Buffer.from("89504e470d0a1a0a", "hex").copy(buffer);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1440, 20);
  return new Uint8Array(buffer);
}

function abortable(signal: AbortSignal): Promise<void> {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"));
      return;
    }
    signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  });
}

test("checkpoint keys are account-scoped; pruning preserves pending/unknown and bounds done entries", async (t) => {
  assert.notEqual(storyFingerprint(GOAL, undefined, "acct_a"), storyFingerprint(GOAL, undefined, "acct_b"));
  assert.notEqual(storyFingerprint(GOAL, undefined, "acct_a"), storyFingerprint(GOAL, undefined));

  const root = await tempDir(t, "hardening-checkpoint-");
  const dataDir = path.join(root, "data");
  const accountA = await createCreatorAccount(dataDir, "甲账号");
  await creatorMemory(dataDir, { op: "remember", accountId: accountA.currentId, text: "留白构图甲账号私有记录", kind: "profile" });
  const accountB = await createCreatorAccount(dataDir, "乙账号");
  await creatorMemory(dataDir, { op: "remember", accountId: accountB.currentId, text: "留白构图乙账号私有记录", kind: "profile" });

  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests += 1; return searchPayload(); });
  const prompts: string[] = [];
  let calls = 0;
  const deps = {
    dataDir,
    storage: {
      readJson: async () => ({
        disabled: [], custom: [], searchMode: "auto", searchProvider: "brave", memoryEnabled: true,
      }),
    },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : "test-key" },
    llmClient: {
      complete: async (prompt: string) => {
        calls += 1;
        prompts.push(prompt);
        if (calls === 1) throw new BriefingUpstreamError("timeout", 0, {});
        return groundedResponse();
      },
    },
  } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);

  await selectCreatorAccount(dataDir, accountA.currentId);
  assert.equal((await run({ op: "story-create", goal: GOAL })).ok, false);
  assert.equal(requests, 1);
  await selectCreatorAccount(dataDir, accountB.currentId);
  const second = await run({ op: "story-create", goal: GOAL });
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(requests, 2, "account B must not reuse account A checkpoint");
  assert.equal(calls, 2);
  assert.equal(prompts[1]!.includes("留白构图乙账号私有记录"), true);
  assert.equal(prompts[1]!.includes("留白构图甲账号私有记录"), false);

  const store = new StoryCheckpointStore(() => 1_000_000);
  store.beginOperation("protected-pending");
  store.markUnknown("protected-unknown");
  for (let index = 0; index < 40; index += 1) {
    const op = store.beginOperation(`done-${index}`);
    assert.equal(store.resolveOperation(`done-${index}`, op), true);
  }
  assert.equal(store.peek("protected-pending")?.status, "pending");
  assert.equal(store.peek("protected-unknown")?.status, "unknown");
  assert.equal(store.peek("done-39")?.status, "done");
  assert.equal(store.peek("done-0"), undefined);
  assert.ok(store.size() <= 34, "done entries stay within 32 plus protected entries");
});

test("background runner pins delegate account and service stops on mid-flight switch", async (t) => {
  const root = await tempDir(t, "hardening-delegate-");
  const dataDir = path.join(root, "data");
  const accountA = await createCreatorAccount(dataDir, "甲号");
  await creatorMemory(dataDir, { op: "remember", accountId: accountA.currentId, text: "雨雾题材甲号资料上下文", kind: "profile" });
  const accountB = await createCreatorAccount(dataDir, "乙号");
  await creatorMemory(dataDir, { op: "remember", accountId: accountB.currentId, text: "雨雾题材乙号资料上下文", kind: "profile" });
  await selectCreatorAccount(dataDir, accountB.currentId);

  let observed = "";
  const deps = {
    dataDir,
    storage: {
      readJson: async () => ({
        disabled: [], custom: [], searchMode: "auto", searchProvider: "wiki", memoryEnabled: true,
      }),
    },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : "test-key" },
    llmClient: {
      completeChat: async (messages: Array<{ role: string; content: string }>) => {
        observed = messages.map((message) => message.content).join("\n");
        return "候选摘要内容";
      },
    },
  } as unknown as DesktopIpcDependencies;
  const delegate: BackgroundDelegate = {
    id: "dg-1", accountId: accountA.currentId, draftId: "雨雾题材", platform: "xiaohongshu",
    status: "active", candidateAlerts: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  const runner = createBackgroundDelegateRunner(deps);
  const result = await runner({ delegate, step: "draft", signal: new AbortController().signal, prior: undefined });
  assert.equal((result as { candidateSummary?: string }).candidateSummary, "候选摘要内容");
  assert.equal(observed.includes("甲号资料上下文"), true);
  assert.equal(observed.includes("乙号资料上下文"), false);
  assert.equal((await currentCreatorAccountId(dataDir)), accountB.currentId);

  let account: string | null = "acct_a";
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore();
  const calls: string[] = [];
  const alerts: DelegateAlert[] = [];
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => account, notify: (alert) => { alerts.push(alert); },
    runner: async ({ step }) => {
      calls.push(step);
      if (step === "research") return { sources: [], query: null, notice: "", context: "" };
      account = "acct_b";
      return { candidateTitle: "甲候选", candidateSummary: "甲摘要" };
    },
  });
  const created = await service.create({ draftId: "身份切换主题", platform: "xiaohongshu", candidateAlerts: true });
  await service.waitForIdle();
  account = "acct_a";
  const record = (await service.list())[0]!;
  assert.equal(record.status, "stopped");
  assert.match(record.lastError ?? "", /身份已切换/);
  assert.equal(alerts.length, 0);
  assert.deepEqual(calls, ["research", "draft"]);
  assert.equal(checkpoints.peek(delegateCheckpointKey(created, "draft"))?.status, "cancelled");
});

test("stopAll blocks late create/resume and no runner starts after shutdown resolves", async () => {
  const storage = new MemoryStorageDriver();
  const checkpoints = new StoryCheckpointStore();
  let started!: () => void;
  const entered = new Promise<void>((resolve) => { started = resolve; });
  let calls = 0;
  const runner: DelegateRunner = async ({ signal }) => {
    calls += 1;
    started();
    await abortable(signal);
    return {};
  };
  const service = new BackgroundDelegateService({
    storage, checkpoints, accountId: async () => "acct_stop", runner,
  });
  const created = await service.create({ draftId: "退出竞态", platform: "xiaohongshu" });
  await entered;
  const lateCreate = service.create({ draftId: "迟到创建", platform: "x" });
  await service.stopAll();
  await assert.rejects(lateCreate);
  await assert.rejects(() => service.create({ draftId: "退出后创建", platform: "x" }));
  await assert.rejects(() => service.resume(created.id));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(calls, 1);
  assert.equal((await service.list())[0]!.status, "stopped");
});

test("schedule scan is account-scoped; mutators reject other accounts; reschedule mid-tick is not stamped", async () => {
  const storage = new MemoryStorageDriver();
  const now = new Date("2026-12-06T12:00:00.000Z");
  let seq = 0;
  const store = new ScheduleStore(storage, { now: () => now, idFactory: () => `sch-${++seq}` });
  const plannedAt = "2026-12-06T11:00:00.000Z";
  const defaultItem = await store.create({ draftId: "默认", platform: "xiaohongshu", plannedAt });
  const itemA = await store.create({ draftId: "甲", platform: "xiaohongshu", plannedAt, accountId: "acct_a" });
  const itemB = await store.create({ draftId: "乙", platform: "xiaohongshu", plannedAt, accountId: "acct_b" });

  assert.deepEqual((await store.scan(now, "acct_a")).catchUp.map((item) => item.id), [itemA.id]);
  assert.equal((await store.scan(now)).catchUp.length, 3);
  const notified: string[][] = [];
  const scheduler = new ScheduleScheduler({
    store, now: () => now, accountId: async () => "acct_a",
    notify: (notification) => { notified.push(notification.itemIds); },
  });
  await scheduler.tick();
  assert.deepEqual(notified, [[itemA.id]]);
  assert.equal((await store.list("acct_a"))[0]!.remindedAt, now.toISOString());
  assert.equal((await store.list("acct_b"))[0]!.remindedAt, undefined);
  assert.equal((await store.list(null))[0]!.remindedAt, undefined);

  const nextTime = "2026-12-07T09:00:00.000Z";
  await assert.rejects(() => store.reschedule(itemB.id, nextTime, "acct_a"), (error) => error instanceof ScheduleError && error.code === "not_found");
  assert.equal(await store.remove(itemB.id, "acct_a"), false);
  await assert.rejects(() => store.markReady(itemB.id, "r1", "acct_a"), /not_found/);
  await assert.rejects(() => store.markAttention(itemB.id, "原因", "acct_a"), /not_found/);
  await assert.rejects(() => store.applyPlannedAt([{ id: itemB.id, plannedAt: nextTime }], "acct_a"), /not_found/);
  assert.deepEqual(await store.markReadyForDraft("乙", "xiaohongshu", "r1", "acct_a"), []);
  assert.deepEqual(await store.markAttentionForDraft("乙", "xiaohongshu", "原因", "acct_a"), []);

  const raceStore = new ScheduleStore(new MemoryStorageDriver(), { now: () => now, idFactory: () => "race-1" });
  const raced = await raceStore.create({ draftId: "改期竞态", platform: "xiaohongshu", plannedAt });
  const raceScheduler = new ScheduleScheduler({
    store: raceStore, now: () => now,
    notify: async () => {
      await raceStore.reschedule(raced.id, "2026-12-08T09:00:00.000Z");
    },
  });
  await raceScheduler.tick();
  const afterReschedule = (await raceStore.list())[0]!;
  assert.equal(afterReschedule.plannedAt, "2026-12-08T09:00:00.000Z");
  assert.equal(afterReschedule.remindedAt, undefined);
  assert.equal(afterReschedule.lastNotifiedDigest, undefined);

  const clearedStorage = new MemoryStorageDriver();
  const clearedStore = new ScheduleStore(clearedStorage, { now: () => now, idFactory: () => "cleared-1" });
  const cleared = await clearedStore.create({ draftId: "提醒清除", platform: "xiaohongshu", plannedAt });
  const seeded = (await clearedStorage.readJson<Array<Record<string, unknown>>>(SCHEDULE_STORAGE_KEY))!;
  await clearedStorage.writeJson(
    SCHEDULE_STORAGE_KEY,
    seeded.map((item) => ({ ...item, remindedAt: "2026-12-06T11:01:00.000Z", lastNotifiedDigest: "stale-digest" })),
  );
  const clearedScheduler = new ScheduleScheduler({
    store: clearedStore, now: () => now,
    notify: async () => {
      await clearedStore.reschedule(cleared.id, plannedAt);
    },
  });
  await clearedScheduler.tick();
  const afterCleared = (await clearedStore.list())[0]!;
  assert.equal(afterCleared.remindedAt, undefined);
  assert.equal(afterCleared.lastNotifiedDigest, undefined);
  assert.equal(scheduleItemDigest(afterCleared), scheduleItemDigest({ ...afterCleared }));
  assert.equal(defaultItem.accountId, null);
});

test("creator library rejects ancestor symlinks, pinned root swaps, hardlinked JSON stores and revoked wiki recall", async (t) => {
  const dirLinkType = process.platform === "win32" ? "junction" : "dir";
  const root = await tempDir(t, "hardening-library-");
  const dataDir = path.join(root, "data");
  const realParent = path.join(root, "real-parent");
  const folder = path.join(realParent, "folder");
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(path.join(folder, "资料.txt"), "已授权内容", "utf8");
  const linkParent = path.join(root, "link-parent");
  await fsp.symlink(realParent, linkParent, dirLinkType);
  await assert.rejects(
    () => creatorLibrary(dataDir, { op: "attach", path: path.join(linkParent, "folder") }),
    /软链接/,
  );

  const attached = (await creatorLibrary(dataDir, { op: "attach", path: folder })) as { folder: { id: string } };
  const topic = (await creatorWiki(dataDir, {
    op: "create", title: "雨雾专题", sources: [{ folderId: attached.folder.id, relPath: "资料.txt" }],
    manualOpinion: "我的私人观点只写现场",
  })) as { topic: { id: string } };
  const outsideParent = path.join(root, "outside-parent");
  const outsideFolder = path.join(outsideParent, "folder");
  await fsp.mkdir(outsideFolder, { recursive: true });
  await fsp.writeFile(path.join(outsideFolder, "外部.txt"), "外部秘密词 HARDENZQX", "utf8");
  await fsp.rename(realParent, path.join(root, "real-parent-moved"));
  await fsp.symlink(outsideParent, realParent, dirLinkType);
  const search = (await creatorLibrary(dataDir, { op: "search", query: "HARDENZQX" })) as { hits: unknown[] };
  assert.equal(search.hits.length, 0);
  await assert.rejects(
    () => creatorLibrary(dataDir, { op: "read", folderId: attached.folder.id, relPath: "资料.txt" }),
    /路径已变化|不可用/,
  );
  const organized = (await creatorLibrary(dataDir, { op: "organize", folderId: attached.folder.id })) as { total: number };
  assert.equal(organized.total, 0);

  await creatorLibrary(dataDir, { op: "revoke", folderId: attached.folder.id });
  for (const query of ["雨雾", "现场"]) {
    const recalled = (await creatorWiki(dataDir, { op: "recall", query })) as { text: string; citations: unknown[] };
    assert.equal(recalled.text, "");
    assert.deepEqual(recalled.citations, []);
  }
  assert.ok(topic.topic.id);

  const storeRoot = path.join(root, "stores");
  const creatorDir = path.join(storeRoot, "creator");
  await fsp.mkdir(creatorDir, { recursive: true });
  const outside = path.join(root, "outside-store.json");
  await fsp.writeFile(outside, JSON.stringify({ version: 1, folders: [], notes: {}, files: {}, alerts: {} }));
  await fsp.link(outside, path.join(creatorDir, "library.json"));
  await assert.rejects(() => creatorLibrary(storeRoot, { op: "state" }), /硬链接/);
  await fsp.writeFile(outside, JSON.stringify({ version: 1, currentId: null, accounts: [] }));
  await fsp.link(outside, path.join(creatorDir, "accounts.json"));
  await assert.rejects(() => currentCreatorAccountId(storeRoot), /硬链接/);
  await fsp.writeFile(outside, JSON.stringify({ version: 1, topics: [] }));
  await fsp.link(outside, path.join(creatorDir, "wiki.json"));
  await assert.rejects(() => creatorWiki(storeRoot, { op: "list" }), /硬链接/);
  await fsp.writeFile(outside, JSON.stringify([{ id: "m1", kind: "note", text: "x", at: "2026-01-01T00:00:00.000Z" }]));
  await fsp.link(outside, path.join(creatorDir, "memory.json"));
  await assert.rejects(() => creatorMemory(storeRoot, { op: "read" }), /硬链接/);
});

test("validateFolderPath stores realRoot across platform aliases and pinnedRootReal enforces it", async (t) => {
  const dirLinkType = process.platform === "win32" ? "junction" : "dir";
  const root = await tempDir(t, "hardening-alias-");
  const parent = path.join(root, "parent");
  const folder = path.join(parent, "folder");
  await fsp.mkdir(folder, { recursive: true });
  const validated = await validateFolderPath(folder);
  assert.equal(validated.path, path.resolve(folder));
  const real = await fsp.realpath(folder);
  assert.equal(validated.realRoot, real);
  const stored = {
    id: "alias-1", name: "folder", path: validated.path, realRoot: validated.realRoot,
    addedAt: "", readOnly: true as const, organize: false,
  };
  assert.equal(await pinnedRootReal(stored), real);
  assert.equal(await pinnedRootReal({ ...stored, realRoot: `${real}-stale` }), null);

  const relocated = path.join(root, "relocated");
  await fsp.rename(parent, relocated);
  await fsp.symlink(relocated, parent, dirLinkType);
  assert.equal(await pinnedRootReal(stored), null);
});

test("pinnedRootReal accepts legacy realRoot-less folders but rejects symlink ancestors", async (t) => {
  const dirLinkType = process.platform === "win32" ? "junction" : "dir";
  const root = await tempDir(t, "hardening-legacy-root-");
  const realParent = path.join(root, "real-parent");
  const folder = path.join(realParent, "folder");
  await fsp.mkdir(folder, { recursive: true });
  const legacy = {
    id: "legacy-1", name: "folder", path: path.resolve(folder),
    addedAt: "", readOnly: true as const, organize: false,
  };
  assert.equal(await pinnedRootReal(legacy), await fsp.realpath(folder));
  const linkParent = path.join(root, "link-parent");
  await fsp.symlink(realParent, linkParent, dirLinkType);
  assert.equal(await pinnedRootReal({ ...legacy, path: path.join(linkParent, "folder") }), null);
});

test("xhs draft verification recovers past a stale .tmp remnant", async (t) => {
  const folder = await tempDir(t, "hardening-xhs-");
  const work = {
    title: "雨天手机摄影", text: "第一行\n第二行\n第三行\n第四行", version: "v2",
    media: [1, 2, 3, 4].map((marker) => Buffer.from(pageImage(marker))),
  };
  const user = sha("id:acct-a");
  const key = sha([user, work.version, "images"].join("|"));
  const journal = path.join(folder, `.xhs-${key}.json`);
  await fsp.writeFile(journal, JSON.stringify({ state: "saving", version: work.version, format: "images", at: "t0" }));
  await fsp.writeFile(`${journal}.tmp`, "stale crash remnant");
  const readback = {
    accountId: user, version: work.version, title: work.title, body: work.text,
    media: work.media.map((bytes, index) => ({
      index, sha256: sha(bytes), size: bytes.length, name: `${index + 1}.png`,
    })),
  };
  const win = {
    isDestroyed: () => false,
    currentUrl: () => "https://creator.xiaohongshu.com/publish/publish?from=menu_left&target=image",
    evaluate: async (script: string) => {
      if (script.includes("personal_info")) return "id:acct-a";
      if (script.includes("data-xhs-draft-readback")) return readback;
      throw new Error("unexpected script");
    },
  } as unknown as SessionWindow;
  const result = await saveXhsDraft(async () => win, folder, work as never, "images");
  assert.match(result, /草稿/);
  assert.equal(JSON.parse(await fsp.readFile(journal, "utf8")).state, "verified");
});

test("works reject empty or whitespace-only titles for story-save and media", async (t) => {
  const dataDir = await tempDir(t, "hardening-works-");
  const run = workHandlers({ dataDir } as unknown as DesktopIpcDependencies)["studio:works"]!;
  const pages = [1, 2, 3, 4].map(pageImage);
  const story = await run({ op: "story-save", title: "   \t ", text: "一\n二\n三\n四", pages });
  assert.equal(story.ok, false);
  if (!story.ok) assert.equal(story.error.code, "INVALID_PAYLOAD");
  const media = await run({ op: "media", bytes: pageImage(5), title: " \n ", video: false });
  assert.equal(media.ok, false);
  if (!media.ok) assert.equal(media.error.code, "INVALID_PAYLOAD");
  const valid = await run({ op: "story-save", title: "正常标题", text: "一\n二\n三\n四", pages });
  assert.ok(valid.ok, JSON.stringify(valid));
});

test("deepseek local config rejects bad URL schemes and malformed quotes", async (t) => {
  const dir = await tempDir(t, "hardening-deepseek-");
  const load = async (name: string, text: string) => {
    const file = path.join(dir, name);
    await fsp.writeFile(file, text, "utf8");
    return loadDeepSeekLocalConfig(file);
  };
  assert.deepEqual(
    await load("escaped.yaml", 'api_key: "escaped\\"key" # note\nmodel: m1\nbase_url: \'https://api.example/v1\'\n'),
    { apiKey: 'escaped"key', baseUrl: "https://api.example/v1", model: "m1" },
  );
  assert.equal(await load("unclosed.yaml", 'api_key: "unclosed\nmodel: m1\n'), null);
  assert.equal(await load("js.yaml", "api_key: k\nmodel: m1\nbase_url: javascript:alert(1)\n"), null);
  assert.equal(await load("file.yaml", "api_key: k\nmodel: m1\nbase_url: file:///etc/passwd\n"), null);
  assert.equal(await load("invalid.yaml", 'api_key: k\nmodel: m1\nbase_url: "not a url"\n'), null);
  assert.equal(await load("trailing.yaml", 'api_key: k\nmodel: m1\nbase_url: "https://api.example/v1" junk\n'), null);
});

test("mcp manager closes cached transport when vault secret changes or is deleted", async () => {
  let stored: string | null = "first-token";
  const vault = { getSecret: (key: string) => key === "mcp:s:MCP_TOKEN" ? stored : null };
  const transports: Array<ReturnType<typeof makeFakeTransport>> = [];
  const createdTokens: string[] = [];
  const manager = new McpClientManager({
    vault,
    createTransport: (_config, secret) => {
      createdTokens.push(secret.token ?? "");
      const fake = makeFakeTransport();
      transports.push(fake);
      return fake.transport;
    },
  });
  manager.registerServer({
    id: "s", name: "S", transport: "stdio", command: "node",
    args: ["-e", ""], env: { MCP_TOKEN: "${vault:mcp:s:MCP_TOKEN}" },
  });
  await manager.listTools("s");
  assert.deepEqual(createdTokens, ["first-token"]);
  assert.equal(transports[0]!.state.closed, false);

  stored = "second-token";
  await manager.listTools("s");
  assert.deepEqual(createdTokens, ["first-token", "second-token"]);
  assert.equal(transports[0]!.state.closed, true);
  assert.equal(transports[1]!.state.closed, false);

  stored = null;
  await assert.rejects(manager.listTools("s"), (error: unknown) =>
    error instanceof McpClientError && error.code === "missing_credential");
  assert.equal(transports[1]!.state.closed, true);
  await manager.close();
});
