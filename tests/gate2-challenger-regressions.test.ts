import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { bilingualWorks } from "../apps/desktop/src/main/bilingual-works.ts";
import { approveEdition, createBilingualDocument, parseGeneratedEdition } from "../apps/desktop/src/main/bilingual-editions.ts";
import {
  bilingualDocDir, listBilingualDocuments, loadBilingualDocument, saveBilingualDocument, withBilingualDocLock, writeDocFile,
} from "../apps/desktop/src/main/bilingual-store.ts";
import { readBilingualVideo, renderBilingualVideo } from "../apps/desktop/src/main/bilingual-video.ts";
import { createCreatorAccount, currentCreatorAccountId, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { creatorWiki } from "../apps/desktop/src/main/creator-wiki.ts";
import { loadDeepSeekLocalConfig } from "../apps/desktop/src/main/deepseek-local-config.ts";
import { createMcpHandlers } from "../apps/desktop/src/main/handlers-mcp.ts";
import { BackgroundDelegateService, DELEGATES_STORAGE_KEY } from "../apps/desktop/src/main/background-delegate.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { ScheduleScheduler, ScheduleStore } from "../packages/core/src/schedule/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";
import { offlineRe, wantsStory } from "../apps/desktop/src/shared/story-intent.ts";
import { wantsBilingualEdition } from "../apps/desktop/src/shared/bilingual.ts";

const fixturePages = JSON.parse(
  await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"),
) as unknown[];
const X_TEXT = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";

function generatedEdition() {
  return parseGeneratedEdition({
    xhs: {
      title: "雨天手机摄影避坑",
      body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。",
      tags: ["摄影", "手机摄影", "雨天"],
      pages: fixturePages,
    },
    x: { text: X_TEXT, posts: [X_TEXT] },
  });
}

function approvedDoc(goal: string) {
  const doc = createBilingualDocument(generatedEdition(), { goal });
  return approveEdition(approveEdition(doc, "xhs", 1), "x", 1);
}

async function tempDir(t: TestContext, prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

function pngHeader(seed: number): Buffer {
  const bytes = Buffer.alloc(128);
  Buffer.from("89504e470d0a1a0a", "hex").copy(bytes, 0);
  bytes.writeUInt32BE(1080, 16);
  bytes.writeUInt32BE(1440, 20);
  bytes[24] = seed;
  return bytes;
}

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

test("bilingual composer pins captured account across a mid-flight creator switch", async t => {
  const dataDir = await tempDir(t, "challenger-composer-");
  const a = await createCreatorAccount(dataDir, "甲号");
  const b = await createCreatorAccount(dataDir, "乙号");
  await selectCreatorAccount(dataDir, a.currentId);
  const doc = createBilingualDocument(generatedEdition(), { goal: "账号固定" });
  await saveBilingualDocument(dataDir, doc, a.currentId);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const held = withBilingualDocLock(dataDir, a.currentId, doc.id, () => gate);
  const works = bilingualWorks({ dataDir } as unknown as DesktopIpcDependencies);
  const pending = works({
    op: "bilingual-edit", id: doc.id, edition: "xhs",
    edit: { source: "manual", cardId: doc.xhs.cards[0]!.id, title: "切号后的标题" },
  });
  await pause(100);
  await selectCreatorAccount(dataDir, b.currentId);
  release();
  await held;
  const result = await pending;
  assert.ok(result.ok, JSON.stringify(result));
  const saved = await loadBilingualDocument(dataDir, doc.id, a.currentId);
  assert.equal(saved?.xhs.cards[0]?.title, "切号后的标题");
  assert.equal(await loadBilingualDocument(dataDir, doc.id, b.currentId), null);
  assert.equal((await listBilingualDocuments(dataDir, a.currentId)).length, 1);
  assert.deepEqual(await listBilingualDocuments(dataDir, b.currentId), []);
  assert.equal(await currentCreatorAccountId(dataDir), b.currentId);
});

test("bilingual delivery pins captured account inside the document lock", async t => {
  const dataDir = await tempDir(t, "challenger-delivery-");
  const a = await createCreatorAccount(dataDir, "甲号");
  const b = await createCreatorAccount(dataDir, "乙号");
  await selectCreatorAccount(dataDir, a.currentId);
  const doc = approvedDoc("账号固定交付");
  await saveBilingualDocument(dataDir, doc, a.currentId);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const held = withBilingualDocLock(dataDir, a.currentId, doc.id, () => gate);
  const works = bilingualWorks({ dataDir } as unknown as DesktopIpcDependencies);
  const pending = works({ op: "bilingual-deliver", id: doc.id, action: "status" });
  await pause(100);
  await selectCreatorAccount(dataDir, b.currentId);
  release();
  await held;
  const result = await pending;
  assert.ok(result.ok, JSON.stringify(result));
  assert.deepEqual((result.data as { journal: { targets: Record<string, unknown> } }).journal.targets, {});
  assert.equal(await loadBilingualDocument(dataDir, doc.id, b.currentId), null);
});

test("bilingual video render and read pin the starting account across a switch", async t => {
  const dataDir = await tempDir(t, "challenger-video-");
  const a = await createCreatorAccount(dataDir, "甲号");
  const b = await createCreatorAccount(dataDir, "乙号");
  await selectCreatorAccount(dataDir, a.currentId);
  const doc = approvedDoc("账号固定短片");
  await saveBilingualDocument(dataDir, doc, a.currentId);
  let started!: () => void;
  const encodeStarted = new Promise<void>(resolve => { started = resolve; });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const frames = [0, 1, 2, 3].map(pngHeader);
  const pending = renderBilingualVideo(dataDir, doc.id, doc.xhs.revision, frames, 3, {
    available: async () => true,
    encode: async () => { started(); await gate; return Buffer.from("not-a-real-mp4"); },
  });
  await encodeStarted;
  await selectCreatorAccount(dataDir, b.currentId);
  release();
  await assert.rejects(() => pending, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.doesNotMatch(error.message, /源稿已更新/);
    return true;
  });
  assert.equal(await loadBilingualDocument(dataDir, doc.id, b.currentId), null);
  assert.ok(await loadBilingualDocument(dataDir, doc.id, a.currentId));

  const dir = await bilingualDocDir(dataDir, doc.id, a.currentId);
  const mp4 = Buffer.from("stored-video-bytes");
  await writeDocFile(dir, "video.mp4", mp4);
  await writeDocFile(dir, "video.json", JSON.stringify({
    revision: doc.xhs.revision, seconds: 3, width: 1080, height: 1440, fps: 25, frames: 300,
    sha256: sha256(mp4), at: "2026-12-22T00:00:00.000Z",
  }));
  await selectCreatorAccount(dataDir, a.currentId);
  let releaseLock!: () => void;
  const lockGate = new Promise<void>(resolve => { releaseLock = resolve; });
  const held = withBilingualDocLock(dataDir, a.currentId, doc.id, () => lockGate);
  const read = readBilingualVideo(dataDir, doc.id);
  await pause(100);
  await selectCreatorAccount(dataDir, b.currentId);
  releaseLock();
  await held;
  const stored = await read;
  assert.equal(stored?.meta.revision, doc.xhs.revision);
  assert.equal(stored?.video.length, mp4.length);
});

test("resumeOnLaunch re-checks stopping inside the lock and never reactivates after stopAll", async () => {
  const storage = new MemoryStorageDriver();
  await storage.writeJson(DELEGATES_STORAGE_KEY, [{
    id: "dg-race", accountId: "acct_race", draftId: "退出竞态", platform: "xiaohongshu",
    status: "stopped", candidateAlerts: false,
    createdAt: "2026-12-22T00:00:00.000Z", updatedAt: "2026-12-22T00:00:00.000Z",
  }]);
  let releaseAccount!: () => void;
  const accountGate = new Promise<void>(resolve => { releaseAccount = resolve; });
  let firstLookup = true;
  let runnerCalls = 0;
  const service = new BackgroundDelegateService({
    storage,
    checkpoints: new StoryCheckpointStore(() => Date.now()),
    accountId: async () => {
      if (firstLookup) {
        firstLookup = false;
        await accountGate;
      }
      return "acct_race";
    },
    runner: async () => { runnerCalls += 1; return {}; },
  });
  const resuming = service.resumeOnLaunch();
  const stopping = service.stopAll();
  releaseAccount();
  await Promise.all([resuming, stopping]);
  const records = await storage.readJson<Array<{ status: string }>>(DELEGATES_STORAGE_KEY);
  assert.equal(records?.[0]?.status, "stopped");
  await service.waitForIdle();
  assert.equal(runnerCalls, 0);
});

test("ScheduleStore never stamps reminded state over a same-ms transition during tick", async () => {
  const now = new Date("2026-12-06T12:00:00.000Z");
  const plannedAt = "2026-12-06T11:00:00.000Z";
  for (const transition of ["complete", "ready", "attention"] as const) {
    const storage = new MemoryStorageDriver();
    let seq = 0;
    const store = new ScheduleStore(storage, { now: () => now, idFactory: () => `challenger-${++seq}` });
    const item = await store.create({ draftId: "竞态提醒", platform: "xiaohongshu", plannedAt });
    const scheduler = new ScheduleScheduler({
      store, now: () => now,
      notify: async () => {
        if (transition === "complete") await store.complete(item.id);
        else if (transition === "ready") await store.markReady(item.id, "remote-draft");
        else await store.markAttention(item.id, "需要人工确认");
      },
    });
    await scheduler.tick();
    const after = (await store.list())[0]!;
    const expected = transition === "complete" ? "completed"
      : transition === "ready" ? "ready_in_draftbox" : "attention_needed";
    assert.equal(after.status, expected, transition);
    assert.equal(after.remindedAt, undefined, transition);
    assert.equal(after.lastNotifiedDigest, undefined, transition);
  }
});

test("creatorWiki references skips a topic whose citations were all revoked", async t => {
  const root = await tempDir(t, "challenger-wiki-");
  const dataDir = join(root, "data");
  await mkdir(dataDir, { recursive: true });
  const folder = join(root, "资料");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
  const attached = (await creatorLibrary(dataDir, { op: "attach", path: folder })) as { folder: { id: string } };
  const created = (await creatorWiki(dataDir, {
    op: "create", title: "雨雾专题", sources: [{ folderId: attached.folder.id, relPath: "湖面.txt" }],
    manualOpinion: "只写现场观察",
  })) as { topic: { id: string } };
  const before = (await creatorWiki(dataDir, { op: "references", query: "雨雾" })) as {
    references: Array<{ kind: string; topicId?: string }>;
  };
  assert.ok(before.references.some(ref => ref.kind === "wiki" && ref.topicId === created.topic.id));
  await creatorLibrary(dataDir, { op: "revoke", folderId: attached.folder.id });
  const after = (await creatorWiki(dataDir, { op: "references", query: "雨雾" })) as {
    references: Array<{ kind: string; topicId?: string }>;
  };
  assert.equal(after.references.some(ref => ref.kind === "wiki" || ref.topicId === created.topic.id), false);
  assert.equal(after.references.length, 0);
});

test("deepseek local config rejects malformed URLs, multi-word values and malformed duplicates", async t => {
  const dir = await tempDir(t, "challenger-deepseek-");
  let index = 0;
  const load = async (text: string) => {
    const file = join(dir, `case-${++index}.yaml`);
    await writeFile(file, text, "utf8");
    return loadDeepSeekLocalConfig(file);
  };
  assert.deepEqual(
    await load("api_key: \"k\"\nmodel: deepseek-chat\nbase_url: 'https://api.example/v1'\n"),
    { apiKey: "k", baseUrl: "https://api.example/v1", model: "deepseek-chat" },
  );
  for (const text of [
    "api_key: k\nmodel: m1\nbase_url: http:///only-path\n",
    "api_key: k\nmodel: m1\nbase_url: https://api.example/v1 junk\n",
    "api_key: k\nmodel: m1\nbase_url: https://user:pass@api.example/v1\n",
    "api_key: k\nmodel: m1\nbase_url: https://user@api.example/v1\n",
    "api_key: k\nmodel: deepseek chat\n",
    "api_key: k\nmodel: m1\nbase_url: https://api.example/v1 extra\n",
    "api_key: valid-key\napi_key: \"unterminated\nmodel: m1\nbase_url: https://api.example/v1\n",
    "api_key: k\nmodel: m1\nbase_url: https://api.example/v1\nbase_url: not a url\n",
  ]) {
    assert.equal(await load(text), null, text);
  }
});

test("mcp:save-server rejects invalid ids and malformed args/env/headers with INVALID_PAYLOAD", async t => {
  const dataDir = await tempDir(t, "challenger-mcp-save-");
  const vault = new LocalCredentialVault("challenger-passphrase");
  const mcp = new McpClientManager({ vault });
  const handler = createMcpHandlers({ dataDir, mcp, vault } as unknown as DesktopIpcDependencies)["mcp:save-server"]!;
  const base = { name: "Bad", transport: "http", url: "https://example.test/mcp" };
  const invalidServers = [
    { ...base, id: "bad/id" },
    { ...base, id: "a\\b" },
    { ...base, id: ".." },
    { ...base, id: "bad\u0001id" },
    { ...base, id: "bad id" },
    { ...base, id: "env-array", env: ["A"] },
    { ...base, id: "env-value", env: { A: 1 } },
    { ...base, id: "headers-string", headers: "Authorization=secret" },
    { ...base, id: "headers-value", headers: { "X-Test": 2 } },
    { ...base, id: "args-string", transport: "stdio", command: "node", args: "not-array" },
    { ...base, id: "args-value", transport: "stdio", command: "node", args: ["ok", 3] },
  ];
  for (const server of invalidServers) {
    const result = await handler({ server });
    assert.equal(result.ok, false, server.id);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD", server.id);
  }
  assert.deepEqual(mcp.listServers(), []);
  const valid = await handler({
    server: {
      id: "valid-one", name: "Valid", transport: "http", url: "https://example.test/mcp",
      env: { PLAIN: "x" }, headers: { "X-Test": "y" },
    },
  });
  assert.equal(valid.ok, true, JSON.stringify(valid));
  assert.deepEqual(mcp.listServers().map(server => server.id), ["valid-one"]);
});

test("McpClientManager redacts non-sensitive vault fields and maps missing placeholders to auth_failed", async () => {
  const vault = new LocalCredentialVault("challenger-passphrase");
  const secret = "custom-endpoint-secret-sentinel-42";
  vault.setSecret("mcp:custom:CUSTOM_ENDPOINT", secret);
  const manager = new McpClientManager({
    vault,
    createTransport: (resolved) => {
      assert.equal(resolved.env?.CUSTOM_ENDPOINT, secret);
      return {
        request: async (method) => {
          if (method === "initialize") {
            throw new Error(`remote ${resolved.env?.CUSTOM_ENDPOINT} rejected`);
          }
          return {};
        },
        notify: () => undefined,
        close: () => undefined,
      };
    },
  });
  manager.registerServer({
    id: "custom", name: "Custom", transport: "http", url: "https://example.test/mcp",
    env: { CUSTOM_ENDPOINT: "${vault:mcp:custom:CUSTOM_ENDPOINT}" },
  });
  await assert.rejects(() => manager.listTools("custom"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.match(error.message, /\[redacted\]/);
    assert.equal(error.message.includes(secret), false);
    return true;
  });
  await manager.close();

  const missingManager = new McpClientManager({
    vault: { getSecret: () => null },
    createTransport: () => { throw new Error("transport must not be created for missing credentials"); },
  });
  missingManager.registerServer({
    id: "hdr", name: "Hdr", transport: "http", url: "https://example.test/mcp",
    headers: { Authorization: "${vault:mcp:hdr:Authorization}" },
  });
  missingManager.registerServer({
    id: "env", name: "Env", transport: "http", url: "https://example.test/mcp",
    env: { MCP_TOKEN: "${vault:mcp:env:MCP_TOKEN}" },
  });
  assert.equal((await missingManager.testConnection("hdr")).status, "auth_failed");
  assert.equal((await missingManager.testConnection("env")).status, "auth_failed");
  await missingManager.close();
});

test("adversarial story, bilingual and offline intent prompts stay rejected", () => {
  for (const text of [
    "别做一个小红书图文",
    "不要做一个小红书图文",
    "帮我写一个小红书图文，但是不要加图",
    "生成小红书，不做配图",
  ]) assert.equal(wantsStory(text), false, text);
  for (const text of [
    "不要把小红书转成英文 X",
    "别把这份材料做成小红书和英文 X",
    "不要把小红书做成双语版本",
    "做一篇小红书，介绍一下 X 光片",
    "做一篇小红书，解释 X 轴",
  ]) assert.equal(wantsBilingualEdition(text), false, text);
  for (const text of [
    "推荐本地咖啡店，做一篇小红书",
    "写一篇本地攻略和周末去处",
    "不要关闭联网，帮我搜索并做一篇小红书",
  ]) {
    assert.equal(offlineRe.test(text), false, text);
    assert.equal(offlineRe.test(text.replace(/\s/g, "")), false, text);
  }
  assert.equal(wantsStory("帮我写一篇小红书，讲解月食"), true);
  assert.equal(wantsBilingualEdition("用这份提纲做小红书中文四页和英文 X 纯文字版本"), true);
  assert.equal(offlineRe.test("本地整理今日新闻"), true);
  assert.equal(offlineRe.test("关闭联网，整理这段文字"), true);
});
