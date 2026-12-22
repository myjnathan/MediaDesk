import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";
import {
  loadDeepSeekLocalConfig,
  maskApiKey,
} from "../apps/desktop/src/main/deepseek-local-config.ts";
import {
  editLocalizedXhsEdition,
  parseBilingualEdition,
  type BilingualEdition,
} from "../apps/desktop/src/main/story-bilingual.ts";
import {
  BriefingUpstreamError,
  completeWithTools,
  createOpenAiCompatibleClient,
} from "../apps/desktop/src/core/briefing-engine.ts";
import { readLlmSettings } from "../apps/desktop/src/main/studio-support.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { renderLesson } from "../apps/desktop/src/main/render-lesson.ts";

const scenes = await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8");
const fixturePages = JSON.parse(scenes) as Array<Record<string, unknown>>;
const fixtureTitles = fixturePages.map(page => page.title);
const FAKE_KEY = ["sk", "local", "mask", "fixture"].join("-");
const SEARCH_KEY = "search-secret-sentinel";
const SOURCE_URL = "https://example.org/source";
const QUOTE = "留白引导读者的视线";
const RESEARCH_TOOL = {
  type: "function" as const,
  function: {
    name: "research",
    description: "read-only research",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
};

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

const XHS_COPY = {
  title: "雨天手机摄影避坑",
  body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门，画面会干净很多。",
  tags: ["摄影", "手机摄影", "雨天"],
  pages: fixturePages,
};
function xhsJson() {
  return JSON.stringify(XHS_COPY);
}
function xJson(xText = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.") {
  return JSON.stringify({ text: xText, posts: [xText] });
}
function bilingualJson(xText = "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.") {
  return JSON.stringify({ xhs: XHS_COPY, x: { text: xText, posts: [xText] } });
}

function toolCallResponse(args = '{"query":"留白构图"}') {
  return Response.json({
    choices: [{
      message: {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "call_1", type: "function", function: { name: "research", arguments: args } }],
      },
    }],
  });
}

function chatReply(content: string) {
  return Response.json({ choices: [{ message: { role: "assistant", content } }] });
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
  let modelCalls = 0;
  try {
    process.chdir(root);
    process.env.MEDIADESK_E2E = "1";
    assert.equal(readLlmSettings({ getSecret: () => null }), null);
    const run = storyTools({
      dataDir,
      storage: { readJson: async () => ({ disabled: [], custom: [], searchMode: "auto", searchProvider: "wiki", memoryEnabled: false }) },
      vault: { getSecret: () => null },
      llmClient: { complete: async () => { modelCalls += 1; return bilingualJson(); } },
    } as unknown as DesktopIpcDependencies);
    const result = await run({ op: "story-bilingual", goal: "做一套雨天摄影小红书和英文 X" });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "MISSING_API_KEY");
    assert.equal(fetchMock.mock.callCount(), 0);
    assert.equal(modelCalls, 0);
  } finally {
    process.chdir(previousCwd);
    if (previousE2e === undefined) delete process.env.MEDIADESK_E2E;
    else process.env.MEDIADESK_E2E = previousE2e;
  }
});

test("completeWithTools runs OpenAI tools/tool_calls round-trip with bounds, failures and abort", async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    if (bodies.length === 1) return toolCallResponse();
    return chatReply("final answer");
  };
  const client = createOpenAiCompatibleClient(fetchImpl);
  const handled: string[] = [];
  const result = await completeWithTools(client, [
    { role: "system", content: "system" },
    { role: "user", content: "prompt" },
  ], { apiKey: FAKE_KEY, model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" }, async call => {
    handled.push(call.function.name + ":" + call.function.arguments);
    return JSON.stringify({ sources: [{ url: SOURCE_URL }] });
  }, { tools: [RESEARCH_TOOL], maxTurns: 3 });
  assert.equal(result.content, "final answer");
  assert.equal(result.toolCalls.length, 1);
  assert.equal(result.toolCalls[0]?.name, "research");
  assert.match(result.toolCalls[0]?.result ?? "", /example\.org/);
  assert.deepEqual(handled, ['research:{"query":"留白构图"}']);
  assert.equal(bodies.length, 2);
  const tools = bodies[0]?.tools as Array<{ function: { name: string } }>;
  assert.equal(tools[0]?.function.name, "research");
  const second = bodies[1]?.messages as Array<{ role: string; tool_call_id?: string; content?: string; tool_calls?: unknown[] }>;
  assert.equal(second.some(m => m.role === "assistant" && Array.isArray(m.tool_calls)), true);
  assert.equal(second.some(m => m.role === "tool" && m.tool_call_id === "call_1" && String(m.content).includes("example.org")), true);
  assert.equal(JSON.stringify(result).includes(FAKE_KEY), false);

  let endlessRequests = 0;
  let endlessTools = 0;
  const endless = createOpenAiCompatibleClient(async () => {
    endlessRequests += 1;
    return toolCallResponse();
  });
  await assert.rejects(
    completeWithTools(endless, [{ role: "user", content: "x" }], { apiKey: FAKE_KEY, model: "m" }, () => {
      endlessTools += 1;
      return "ok";
    }, { tools: [RESEARCH_TOOL], maxTurns: 2 }),
    (error: unknown) => error instanceof BriefingUpstreamError,
  );
  assert.equal(endlessRequests, 2);
  assert.equal(endlessTools, 1);

  const httpError = createOpenAiCompatibleClient(async () => new Response("boom", { status: 500 }));
  await assert.rejects(
    httpError.completeToolChat!([{ role: "user", content: "x" }], { apiKey: FAKE_KEY, model: "m" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "http" && error.status === 500,
  );
  const malformed = createOpenAiCompatibleClient(async () => new Response("not-json", { status: 200 }));
  await assert.rejects(
    malformed.completeToolChat!([{ role: "user", content: "x" }], { apiKey: FAKE_KEY, model: "m" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "malformed",
  );
  const timedOut = createOpenAiCompatibleClient(async () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    throw error;
  });
  await assert.rejects(
    timedOut.completeToolChat!([{ role: "user", content: "x" }], { apiKey: FAKE_KEY, model: "m" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "timeout",
  );

  let abortRequests = 0;
  const controller = new AbortController();
  controller.abort();
  const aborted = createOpenAiCompatibleClient(async () => {
    abortRequests += 1;
    return chatReply("never");
  });
  await assert.rejects(
    completeWithTools(aborted, [{ role: "user", content: "x" }], { apiKey: FAKE_KEY, model: "m" }, () => "no", {
      signal: controller.signal,
    }),
    (error: unknown) => error instanceof Error && error.name === "AbortError",
  );
  assert.equal(abortRequests, 0);
});

test("story-bilingual produces Chinese XHS cards plus English X text with a research tool trace", async t => {
  const dataDir = await tempDir(t, "bilingual-");
  let searchCalls = 0;
  const chatBodies: Array<Record<string, unknown>> = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("https://api.search.brave.com/")) {
      searchCalls += 1;
      return Response.json({
        web: { results: [{ title: "摄影", url: SOURCE_URL, description: QUOTE, date: "2002-10-01" }] },
      });
    }
    chatBodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    if (chatBodies.length === 1) return toolCallResponse('{"query":"留白构图"}');
    if (chatBodies.length === 2) return chatReply(xhsJson());
    return chatReply(xJson());
  });
  const deps = {
    dataDir,
    storage: {
      readJson: async () => ({ disabled: [], custom: [], searchMode: "on", searchProvider: "brave", memoryEnabled: false }),
    },
    vault: {
      getSecret: (key: string) => key === "llm:config"
        ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" })
        : key === "creator.search.brave" ? SEARCH_KEY : "vault-key",
    },
  } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);
  const result = await run({ op: "story-bilingual", goal: "搜索留白构图，做一篇小红书和英文 X" });
  assert.ok(result.ok, JSON.stringify(result));
  const data = result.data as {
    edition: BilingualEdition;
    toolCalls: Array<{ name: string; arguments: string; result: string }>;
    sources: Array<{ url: string; title: string; snippet: string; date?: string }>;
    notice: string;
    plan: { steps: Array<{ id: string; status: string }> };
  };
  assert.equal(data.edition.xhs.pages.length, 4);
  assert.deepEqual(data.edition.xhs.pages.map(page => page.title), fixtureTitles);
  assert.equal(data.edition.xhs.title, "雨天手机摄影避坑");
  assert.match(data.edition.xhs.body, /[㐀-鿿]/);
  assert.deepEqual(data.edition.xhs.tags, ["摄影", "手机摄影", "雨天"]);
  assert.match(data.edition.x.text, /rain photos/i);
  assert.equal(/[㐀-鿿]/.test(data.edition.x.text), false);
  assert.equal(data.toolCalls.length, 1);
  assert.equal(data.toolCalls[0]?.name, "research");
  assert.match(data.toolCalls[0]?.arguments ?? "", /留白构图/);
  assert.match(data.toolCalls[0]?.result ?? "", /example\.org\/source/);
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0]?.url, SOURCE_URL);
  assert.equal(data.sources[0]?.date, "2002-10-01");
  assert.ok(data.notice.includes(SOURCE_URL));
  assert.equal(searchCalls, 1);
  assert.equal(chatBodies.length, 3);
  const firstTools = chatBodies[0]?.tools as Array<{ function: { name: string } }>;
  assert.equal(firstTools[0]?.function.name, "research");
  assert.deepEqual(chatBodies[0]?.tool_choice, { type: "function", function: { name: "research" } });
  const secondMessages = chatBodies[1]?.messages as Array<{ role: string; tool_call_id?: string }>;
  assert.equal(secondMessages.some(message => message.role === "tool" && message.tool_call_id === "call_1"), true);
  const thirdMessages = chatBodies[2]?.messages as Array<{ role: string; content?: string }>;
  assert.match(String(thirdMessages[1]?.content), /已确认的小红书要点/);
  assert.equal(chatBodies[2]?.tools, undefined);
  assert.equal(JSON.stringify(result).includes(SEARCH_KEY), false);
  assert.equal(JSON.stringify(result).includes("vault-key"), false);
  assert.equal(data.plan.steps.every(step => step.status === "done"), true);
});

test("story-bilingual refuses searchMode off and private/offline goals with zero egress", async t => {
  const dataDir = await tempDir(t, "bilingual-off-");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline request must not reach fetch");
  });
  let modelCalls = 0;
  const makeRun = (searchMode: string) => storyTools({
    dataDir,
    storage: {
      readJson: async () => ({ disabled: [], custom: [], searchMode, searchProvider: "brave", memoryEnabled: false }),
    },
    vault: {
      getSecret: (key: string) => key === "llm:config"
        ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" })
        : "vault-key",
    },
    llmClient: {
      complete: async () => { modelCalls += 1; return bilingualJson(); },
      completeChat: async () => { modelCalls += 1; return bilingualJson(); },
    },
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
  assert.equal(modelCalls, 0);
  assert.deepEqual(await readdir(dataDir), []);
});

test("story-bilingual stop cancels in-flight requests; unknown failure blocks auto-retry", async t => {
  const dataDir = await tempDir(t, "bilingual-checkpoint-");
  const storage = new SqliteStorageDriver({ rootDir: dataDir });
  closeHooks.get(t)?.push(() => storage.close());
  const checkpoints = new StoryCheckpointStore(Date.now, storage);
  let mode: "hang" | "fail" | "ok" = "hang";
  let chatCalls = 0;
  let markStarted!: () => void;
  let fetchStarted = new Promise<void>(resolve => { markStarted = resolve; });
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).endsWith("/chat/completions")) throw new Error("unexpected search request");
    chatCalls += 1;
    if (mode === "hang") {
      markStarted();
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        }, { once: true });
      });
    }
    if (mode === "fail") throw new TypeError("socket hang up");
    if (chatCalls % 3 === 1) return toolCallResponse('{"query":"雨天"}');
    return chatCalls % 3 === 2 ? chatReply(xhsJson()) : chatReply(xJson());
  });
  const deps = {
    dataDir,
    storage,
    checkpoints,
    vault: {
      getSecret: (key: string) => key === "llm:config"
        ? JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com/v1" })
        : "vault-key",
    },
  } as unknown as DesktopIpcDependencies;
  const cancelRun = storyTools(deps);
  const pending = cancelRun({
    op: "story-bilingual",
    goal: "先取消的雨天摄影图文",
    attachment: { localText: "雨天手机摄影提纲" },
  });
  await fetchStarted;
  assert.equal((await cancelRun({ op: "story-stop" })).ok, true);
  const cancelled = await pending;
  assert.equal(cancelled.ok, false);
  assert.match(cancelled.error.message, /已停止/);
  const cancelledEntry = [...checkpoints.entries.values()].find(entry => entry.status === "cancelled");
  assert.ok(cancelledEntry);
  assert.equal(new StoryCheckpointStore(Date.now, storage).peek(cancelledEntry.key)?.status, "cancelled");

  mode = "fail";
  chatCalls = 0;
  fetchStarted = new Promise<void>(resolve => { markStarted = resolve; });
  const failRun = storyTools(deps);
  const failure = await failRun({
    op: "story-bilingual",
    goal: "未知失败的雨天摄影图文",
    attachment: { localText: "雨天手机摄影提纲" },
  });
  assert.equal(failure.ok, false);
  assert.match(failure.error.message, /无法连接模型/);
  const unknownEntry = [...checkpoints.entries.values()].find(entry => entry.status === "unknown");
  assert.ok(unknownEntry);
  assert.equal(unknownEntry.lastCallStatus, "unknown");
  const reopened = new StoryCheckpointStore(Date.now, storage);
  assert.equal(reopened.peek(unknownEntry.key)?.status, "unknown");
  const blocked = await failRun({
    op: "story-bilingual",
    goal: "未知失败的雨天摄影图文",
    attachment: { localText: "雨天手机摄影提纲" },
  });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error.message, /结果未知/);
  assert.equal(chatCalls, 1);
  mode = "ok";
  chatCalls = 0;
  const confirmed = await failRun({
    op: "story-bilingual",
    goal: "未知失败的雨天摄影图文",
    attachment: { localText: "雨天手机摄影提纲" },
    confirmRetry: true,
  });
  assert.ok(confirmed.ok, JSON.stringify(confirmed));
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

const liveYamlPath = process.env.MEDIADESK_DEEPSEEK_YAML;
const liveConfig = liveYamlPath ? loadDeepSeekLocalConfig(liveYamlPath) : null;

test("live DeepSeek generates bilingual XHS and X drafts with a tool-call trace", {
  skip: liveConfig ? false : "MEDIADESK_DEEPSEEK_YAML not set or local config unreadable",
  timeout: 240_000,
}, async t => {
  const config = liveConfig!;
  const dataDir = await tempDir(t, "bilingual-live-");
  const deps = {
    dataDir,
    storage: {
      readJson: async () => ({ disabled: [], custom: [], searchMode: "auto", searchProvider: "wiki", memoryEnabled: false }),
    },
    vault: {
      getSecret: (key: string) => key === "llm:config"
        ? JSON.stringify({ model: config.model, baseUrl: config.baseUrl })
        : config.apiKey,
    },
  } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);
  const result = await run({
    op: "story-bilingual",
    goal: "把下面的雨天手机摄影提纲做成小红书四页图文和英文 X 纯文字版本",
    attachment: { localText: "雨天手机摄影：1. 雨停后找侧光；2. 蹲低拍倒影；3. 擦干镜头再拍。" },
  });
  if (!result.ok) {
    const message = String(result.error.message ?? "").split(config.apiKey).join("***");
    assert.fail(`live bilingual call failed: ${result.error.code} ${message}`);
  }
  assert.equal(JSON.stringify(result).includes(config.apiKey), false, "live result must not contain the API key");
  const data = result.data as {
    edition: BilingualEdition;
    toolCalls: Array<{ name: string; arguments: string; result: string }>;
  };
  assert.equal(data.edition.xhs.pages.length, 4);
  assert.equal(renderLesson(data.edition.xhs.pages).length, 4);
  assert.match(data.edition.xhs.title, /[㐀-鿿]/);
  assert.ok(data.edition.xhs.body.length > 0);
  assert.ok(data.edition.xhs.tags.length > 0);
  assert.equal(/[㐀-鿿]/.test(data.edition.x.text), false);
  assert.ok(data.edition.x.text.length > 10);
  assert.ok(data.toolCalls.length >= 1);
  assert.equal(data.toolCalls.some(call => call.name === "research"), true);
});
