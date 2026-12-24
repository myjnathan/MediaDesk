import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import { loadDeepSeekLocalConfig, maskApiKey } from "../apps/desktop/src/main/deepseek-local-config.ts";
import { editLocalizedXhsEdition, parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { BriefingUpstreamError } from "../apps/desktop/src/core/briefing-engine.ts";
import { readLlmSettings } from "../apps/desktop/src/main/studio-support.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { renderLesson } from "../apps/desktop/src/main/render-lesson.ts";
import { officialStoryFixture } from "./helpers/official-story-fixture.ts";

const scenes = await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8");
const fixturePages = JSON.parse(scenes) as Array<Record<string, unknown>>;
const fixtureTitles = fixturePages.map(page => page.title);
const FAKE_KEY = ["sk", "local", "mask", "fixture"].join("-");
const SOURCE_URL = "https://example.org/source";
const QUOTE = "留白引导读者的视线";
const XHS_COPY = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门，画面会干净很多。",
  tags: ["摄影", "手机摄影", "雨天"],
  pages: fixturePages,
};
function bilingualJson() {
  const xText = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.";
  return JSON.stringify({ xhs: XHS_COPY, x: { text: xText, posts: [xText] } });
}

const closeHooks = new WeakMap<TestContext, Array<() => void>>();
async function tempDir(t: TestContext, prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  const closers = closeHooks.get(t) ?? [];
  closeHooks.set(t, closers);
  t.after(async () => {
    for (const close of closers.splice(0)) close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  return dir;
}

test("loadDeepSeekLocalConfig parses local YAML with quotes/comments, masks keys and stays silent", async t => {
  const dir = await tempDir(t, "deepseek-yaml-");
  const file = join(dir, ".deepseek.local.yaml");
  await writeFile(file, [
    "# local DeepSeek config",
    `api_key: "${FAKE_KEY}" # inline comment`,
    "base_url: 'https://api.deepseek.com/v1'",
    "model: deepseek-chat",
    "",
  ].join("\n"));
  const logs = t.mock.method(console, "log");
  const warns = t.mock.method(console, "warn");
  const errors = t.mock.method(console, "error");
  const config = loadDeepSeekLocalConfig(file);
  assert.ok(config);
  assert.equal(config.apiKey, FAKE_KEY);
  assert.equal(config.baseUrl, "https://api.deepseek.com/v1");
  assert.equal(config.model, "deepseek-chat");
  const masked = maskApiKey(config.apiKey);
  assert.equal(masked, "sk-l****");
  assert.equal(masked.includes(FAKE_KEY), false);
  assert.equal(maskApiKey(""), "");
  assert.equal(logs.mock.callCount() + warns.mock.callCount() + errors.mock.callCount(), 0);
  assert.equal(loadDeepSeekLocalConfig(join(dir, "missing.yaml")), null);
  await writeFile(file, "model: deepseek-chat\n");
  assert.equal(loadDeepSeekLocalConfig(file), null);
  await writeFile(file, "apiKey: plain-key\nbaseUrl: https://example.test/v1\nmodel: m1\n");
  assert.deepEqual(loadDeepSeekLocalConfig(file), {
    apiKey: "plain-key",
    baseUrl: "https://example.test/v1",
    model: "m1",
  });
});

test("production settings never auto-load .deepseek.local.yaml and empty vaults fail closed", async t => {
  const root = await tempDir(t, "deepseek-explicit-");
  const dataDir = join(root, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(
    join(root, ".deepseek.local.yaml"),
    `api_key: "${FAKE_KEY}"\nbase_url: https://api.deepseek.com/v1\nmodel: deepseek-chat\n`,
  );
  const previousCwd = process.cwd();
  const previousE2e = process.env.MEDIADESK_E2E;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("empty vault must not reach the network");
  });
  const fixture = officialStoryFixture(parseBilingualEdition(bilingualJson()));
  try {
    process.chdir(root);
    process.env.MEDIADESK_E2E = "1";
    assert.equal(readLlmSettings({ getSecret: () => null }), null);
    const run = storyTools({
      dataDir,
      storage: { readJson: async () => ({ disabled: [], custom: [], searchMode: "auto", searchProvider: "wiki", memoryEnabled: false }) },
      vault: { getSecret: () => null },
      officialStory: fixture.config,
    } as unknown as DesktopIpcDependencies);
    const result = await run({ op: "story-bilingual", goal: "做一套雨天摄影小红书和英文 X" });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "MISSING_API_KEY");
    assert.equal(fetchMock.mock.callCount(), 0);
    assert.deepEqual(fixture.counts(), { opened: 0, generated: 0, closed: 0 });
  } finally {
    process.chdir(previousCwd);
    if (previousE2e === undefined) delete process.env.MEDIADESK_E2E;
    else process.env.MEDIADESK_E2E = previousE2e;
  }
});

test("story-bilingual 默认走官方故事协议并保留已授权来源，不调用旧模型循环", async t => {
  const dataDir = await tempDir(t, "bilingual-official-");
  let searchCalls = 0;
  let chatCalls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    if (String(input).startsWith("https://api.search.brave.com/")) {
      searchCalls += 1;
      return Response.json({ web: { results: [{ title: "摄影", url: SOURCE_URL, description: QUOTE, date: "2002-10-01" }] } });
    }
    chatCalls += 1;
    throw new Error("legacy chat loop must not be called");
  });
  const edition = parseBilingualEdition(bilingualJson());
  const fixture = officialStoryFixture(edition);
  const deps = {
    dataDir,
    storage: { readJson: async () => ({ disabled: [], custom: [], searchMode: "on", searchProvider: "brave", memoryEnabled: false }) },
    vault: {
      getSecret: (key: string) => key === "llm:config"
        ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" })
        : key === "creator.search.brave" ? "search-secret" : "vault-key",
    },
    officialStory: fixture.config,
  } as unknown as DesktopIpcDependencies;
  const result = await storyTools(deps)({ op: "story-bilingual", goal: "搜索留白构图，做一篇小红书和英文 X" });
  assert.ok(result.ok, JSON.stringify(result));
  const data = result.data as { edition: ReturnType<typeof parseBilingualEdition>; toolCalls: unknown[]; sources: Array<{ url: string }>; notice: string };
  assert.equal(data.edition.xhs.pages.length, 4);
  assert.deepEqual(data.toolCalls, []);
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0]?.url, SOURCE_URL);
  assert.ok(data.notice.includes(SOURCE_URL));
  assert.equal(searchCalls, 1);
  assert.equal(chatCalls, 0);
  assert.deepEqual(fixture.counts(), { opened: 1, generated: 1, closed: 1 });
  assert.equal(JSON.stringify(result).includes("search-secret"), false);
});

test("story-bilingual refuses searchMode off and private/offline goals with zero egress", async t => {
  const dataDir = await tempDir(t, "bilingual-off-");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => { throw new Error("offline request must not reach fetch"); });
  const fixture = officialStoryFixture(parseBilingualEdition(bilingualJson()));
  const makeRun = (searchMode: string) => storyTools({
    dataDir,
    storage: { readJson: async () => ({ disabled: [], custom: [], searchMode, searchProvider: "brave", memoryEnabled: false }) },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" }) : "vault-key" },
    officialStory: fixture.config,
  } as unknown as DesktopIpcDependencies);
  const cases = [
    { mode: "off", goal: "搜索留白构图，做一篇小红书和英文 X" },
    { mode: "auto", goal: "请润色我的私人合同原文并做一篇小红书和英文 X" },
    { mode: "auto", goal: "不要联网，做一篇小红书和英文 X" },
  ];
  for (const item of cases) {
    const result = await makeRun(item.mode)({ op: "story-bilingual", goal: item.goal });
    assert.equal(result.ok, false, item.goal);
    assert.equal(result.error.code, "EDIT_FAILED", item.goal);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.deepEqual(fixture.counts(), { opened: 0, generated: 0, closed: 0 });
});

test("官方故事 stop closes session and unknown model failure requires explicit retry", async t => {
  const dataDir = await tempDir(t, "bilingual-official-checkpoint-");
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  closeHooks.get(t)?.push(() => storage.close());
  const checkpoints = new StoryCheckpointStore(Date.now, storage);
  t.mock.method(globalThis, "fetch", async () => Response.json({ web: { results: [] } }));
  let markStarted!: () => void;
  const started = new Promise<void>(resolve => { markStarted = resolve; });
  const cancelling = officialStoryFixture(parseBilingualEdition(bilingualJson()), async (_session, input) => {
    markStarted();
    return await new Promise((_resolve, reject) => {
      input.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
  });
  const base = {
    dataDir, storage, checkpoints,
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" }) : "vault-key" },
  };
  const cancelRun = storyTools({ ...base, officialStory: cancelling.config } as unknown as DesktopIpcDependencies);
  const pending = cancelRun({ op: "story-bilingual", goal: "先取消的雨天摄影图文", attachment: { localText: "雨天手机摄影提纲" } });
  await started;
  assert.equal((await cancelRun({ op: "story-stop" })).ok, true);
  const cancelled = await pending;
  assert.equal(cancelled.ok, false);
  assert.match(cancelled.error.message, /已停止/);
  assert.deepEqual(cancelling.counts(), { opened: 1, generated: 1, closed: 1 });
  const cancelledEntry = [...checkpoints.entries.values()].find(entry => entry.status === "cancelled");
  assert.ok(cancelledEntry);
  assert.equal(new StoryCheckpointStore(Date.now, storage).peek(cancelledEntry.key)?.status, "cancelled");

  let generateCalls = 0;
  const edition = parseBilingualEdition(bilingualJson());
  const failing = officialStoryFixture(edition, async () => {
    generateCalls += 1;
    if (generateCalls === 1) throw new BriefingUpstreamError("network", 0, {});
    return edition;
  });
  const failRun = storyTools({ ...base, officialStory: failing.config } as unknown as DesktopIpcDependencies);
  const first = await failRun({ op: "story-bilingual", goal: "未知失败的雨天摄影图文", attachment: { localText: "雨天手机摄影提纲" } });
  assert.equal(first.ok, false);
  assert.equal(first.error.code, "CONFIRM_RETRY_REQUIRED");
  const unknownEntry = [...checkpoints.entries.values()].find(entry => entry.status === "unknown");
  assert.ok(unknownEntry);
  assert.equal(unknownEntry.lastCallStatus, "unknown");
  assert.equal(new StoryCheckpointStore(Date.now, storage).peek(unknownEntry.key)?.status, "unknown");
  const blocked = await failRun({ op: "story-bilingual", goal: "未知失败的雨天摄影图文", attachment: { localText: "雨天手机摄影提纲" } });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, "CONFIRM_RETRY_REQUIRED");
  assert.equal(generateCalls, 1);
  assert.equal(failing.counts().opened, 1);
  const confirmed = await failRun({ op: "story-bilingual", goal: "未知失败的雨天摄影图文", attachment: { localText: "雨天手机摄影提纲" }, confirmRetry: true });
  assert.ok(confirmed.ok, JSON.stringify(confirmed));
  assert.equal(generateCalls, 2);
  assert.deepEqual(failing.counts(), { opened: 2, generated: 2, closed: 2 });
  assert.equal(new StoryCheckpointStore(Date.now, storage).peek(unknownEntry.key), undefined);
});

test("localized Chinese edit changes only XHS page/copy and leaves English X draft untouched", () => {
  const edition = parseBilingualEdition(bilingualJson());
  edition.x.verification = "verified";
  edition.xhs.verification = "verified";
  const edited = editLocalizedXhsEdition(edition, {
    pageIndex: 1,
    title: "新的标题",
    caption: "新的中文配文长度需要足够八个字。",
  });
  assert.equal(edited.xhs.pages[1]?.title, "新的标题");
  assert.equal(edited.xhs.pages[1]?.caption, "新的中文配文长度需要足够八个字。");
  assert.equal(edited.xhs.pages[0]?.title, edition.xhs.pages[0]?.title);
  assert.equal(edited.xhs.revision, edition.xhs.revision + 1);
  assert.equal(edited.xhs.verification, "unverified");
  assert.deepEqual(edited.x, edition.x);
  assert.equal(edited.x.verification, "verified");
  assert.equal(edited.x.revision, edition.x.revision);
  assert.equal(edited.x.text, edition.x.text);
  assert.deepEqual(edited.x.posts, edition.x.posts);
  assert.equal(edition.xhs.pages[1]?.title, fixtureTitles[1]);
  assert.equal(renderLesson(edited.xhs.pages).length, 4);
});
