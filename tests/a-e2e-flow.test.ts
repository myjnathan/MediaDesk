// Cross-module A-E2E regression harness: deterministic, offline, temp-dir only.
// Exercises the real main-process modules without any external model or platform.
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { checkedStoryFiles, storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { saveWork, workHandlers } from "../apps/desktop/src/main/works.ts";
import { creatorMemory, recallCreatorMemory } from "../apps/desktop/src/main/creator-memory.ts";
import { readingPage } from "../apps/desktop/src/main/reading-page.ts";
import { BriefingUpstreamError } from "../apps/desktop/src/core/briefing-engine.ts";

const FIXTURE = JSON.parse(
  await fs.readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"),
) as Array<Record<string, unknown>>;
const FIXTURE_TITLES = ["留白构图入门", "压低地平线", "视线前方留白", "纯色背景留白"];

const QUOTE = "留白引导读者的视线";
const SOURCE_URL = "https://example.org/source";
const SEARCH_GOAL = "搜索留白构图，做一篇小红书";
const PAGE_TWO_V1 = "压低地平线";
const PAGE_TWO_V2 = "压低地平线留白";
const WORK_TEXT_V1 = [
  "留白构图入门", "缩小主体留出大块素底，让视线一眼锁定焦点。", PAGE_TWO_V1,
  "把地平线压至底部，用开阔素色天空衬托孤树。", "视线前方留白", "在小鸟面朝侧留出空白，让视线自然延伸。",
  "纯色背景留白", "选大面纯色墙做背景，剔除干扰让小主体跳出来。",
].join("\n");
const WORK_TEXT_V2 = WORK_TEXT_V1.replace(PAGE_TWO_V1, PAGE_TWO_V2);
const NOTICE = "查询 · 留白构图\n第2页 · 摄影 2002-10-01\n" + QUOTE + "\n" + SOURCE_URL;
const WORK_NAMES = ["01-封面.png", "02-图文.png", "03-图文.png", "04-图文.png", "作品.json", "正文.md", "资料来源.txt"];

function groundedResponse() {
  return JSON.stringify(FIXTURE.map(page => ({ ...page, source: 1, quote: QUOTE })));
}

function searchPayload() {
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
const PAGES_V1 = [0x11, 0x22, 0x33, 0x44].map(pageImage);
const EDITED_PAGE = pageImage(0x55);

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function tempDir(t: TestContext, prefix: string) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function listFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) files.push(...(await listFiles(path.join(dir, entry.name))).map(name => entry.name + "/" + name));
    else files.push(entry.name);
  }
  return files.sort();
}

function storyDeps(dataDir: string, llm?: (prompt: string, call: number) => Promise<string> | string) {
  let modelCalls = 0;
  const deps = {
    dataDir,
    storage: { readJson: async () => ({ disabled: [], custom: [], searchMode: "auto", searchProvider: "brave", memoryEnabled: false }) },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : "test-key" },
    llmClient: { complete: async (prompt: string) => { modelCalls += 1; return llm ? llm(prompt, modelCalls) : groundedResponse(); } },
  } as unknown as DesktopIpcDependencies;
  return { deps, modelCalls: () => modelCalls };
}

test("A-E2E missing photo and invalid story-save payloads fail closed without temp leftovers", async t => {
  const dataDir = await tempDir(t, "a-e2e-closed-");
  const run = workHandlers({ dataDir } as unknown as DesktopIpcDependencies)["studio:works"]!;
  assert.throws(() => checkedStoryFiles(PAGES_V1.slice(0, 3), WORK_TEXT_V1));
  const invalidPayloads: Record<string, unknown>[] = [
    { op: "story-save", title: "留白构图入门", text: WORK_TEXT_V1, pages: PAGES_V1.slice(0, 3), notice: NOTICE },
    { op: "story-save", title: "留白构图入门", text: WORK_TEXT_V1, pages: [PAGES_V1[0], PAGES_V1[1], PAGES_V1[2], PAGES_V1[0]], notice: NOTICE },
    { op: "story-save", title: "留白构图入门", text: "字".repeat(181), pages: PAGES_V1, notice: NOTICE },
    { op: "story-save", title: "留白构图入门", text: WORK_TEXT_V1, pages: [...PAGES_V1.slice(0, 3), new Uint8Array(64)], notice: NOTICE },
  ];
  for (const payload of invalidPayloads) {
    const result = await run(payload);
    assert.equal(result.ok, false, JSON.stringify(payload));
    assert.equal(result.error.code, "INTERNAL_ERROR");
  }
  assert.deepEqual(await listFiles(dataDir), []);
  assert.deepEqual((await fs.readdir(dataDir)).filter(name => name.startsWith(".work-")), []);

  await assert.rejects(saveWork(dataDir, "bad", WORK_TEXT_V1, new Map([["../escape", "x"]])));
  assert.deepEqual(await listFiles(dataDir), []);
  assert.deepEqual((await fs.readdir(dataDir)).filter(name => name.startsWith(".work-")), []);
});

test("A-E2E offline and rewrite-only goals make zero network and zero model calls", async t => {
  const dataDir = await tempDir(t, "a-e2e-offline-");
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline request must not reach fetch");
  });
  const { deps, modelCalls } = storyDeps(dataDir);
  const run = storyTools(deps);
  for (const goal of [
    "只润色这段，不联网：海面如镜。",
    "离线整理本周新闻",
    "禁止联网，帮我做一篇小红书",
    "请勿联网，只润色这段原文",
  ]) {
    const result = await run({ op: "story-create", goal });
    assert.equal(result.ok, false, goal);
    assert.equal(result.error.code, "EDIT_FAILED", goal);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(modelCalls(), 0);
  assert.deepEqual(await fs.readdir(dataDir), []);
});

test("A-E2E four-page creation keeps search sources and reopens through a fresh handler", async t => {
  const dataDir = await tempDir(t, "a-e2e-create-");
  let searches = 0;
  t.mock.method(globalThis, "fetch", async () => {
    searches += 1;
    return searchPayload();
  });
  const { deps, modelCalls } = storyDeps(dataDir);
  const created = await storyTools(deps)({ op: "story-create", goal: SEARCH_GOAL });
  assert.ok(created.ok, JSON.stringify(created));
  assert.equal(searches, 1);
  assert.equal(modelCalls(), 1);
  const data = created.data as {
    pages: Array<{ title: string; caption: string }>;
    notice: string;
    plan: { steps: Array<{ id: string; status: string }> };
  };
  assert.equal(data.pages.length, 4);
  assert.deepEqual(data.pages.map(page => page.title), FIXTURE_TITLES);
  assert.ok(data.notice.includes("查询 · 留白构图"));
  assert.ok(data.notice.includes(QUOTE));
  assert.ok(data.notice.includes(SOURCE_URL));
  assert.ok(data.plan.steps.every(step => step.status === "done"));
  assert.deepEqual(await fs.readdir(dataDir), []);

  const files = checkedStoryFiles(PAGES_V1, WORK_TEXT_V1);
  assert.deepEqual([...files.keys()], WORK_NAMES.slice(0, 4));
  const saved = await saveWork(dataDir, "留白构图入门", WORK_TEXT_V1, files, data.notice);
  const id = path.basename(saved.directory);

  const reopened = workHandlers({ dataDir } as unknown as DesktopIpcDependencies)["studio:works"]!;
  const listed = await reopened({ op: "list" });
  assert.ok(listed.ok);
  const rows = listed.data as Array<{ id: string; title: string; count: number }>;
  assert.deepEqual(rows.map(row => [row.id, row.title, row.count]), [[id, "留白构图入门", 4]]);
  const copy = await reopened({ op: "read", id, part: "copy" });
  assert.ok(copy.ok);
  assert.deepEqual(copy.data, { text: WORK_TEXT_V1, notice: data.notice });
  for (let index = 0; index < 4; index += 1) {
    const page = await reopened({ op: "read", id, page: index });
    assert.ok(page.ok);
    const { image } = page.data as { image: string };
    const bytes = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
    assert.equal(sha256(bytes), sha256(PAGES_V1[index]!), String(index));
  }
});

test("A-E2E editing page two saves v2 with untouched pages and sources byte-identical", async t => {
  const dataDir = await tempDir(t, "a-e2e-revision-");
  const v1Files = checkedStoryFiles(PAGES_V1, WORK_TEXT_V1);
  const v1 = path.basename((await saveWork(dataDir, "留白构图入门", WORK_TEXT_V1, v1Files, NOTICE)).directory);

  const deps = { dataDir } as unknown as DesktopIpcDependencies;
  const writer = workHandlers(deps)["studio:works"]!;
  const pagesV2 = PAGES_V1.map((bytes, index) => index === 1 ? EDITED_PAGE : bytes);
  const savedV2 = await writer({ op: "story-save", title: "留白构图入门", text: WORK_TEXT_V2, pages: pagesV2, notice: NOTICE });
  assert.ok(savedV2.ok, JSON.stringify(savedV2));
  const v2 = String(savedV2.data);
  assert.notEqual(v1, v2);

  const reopened = workHandlers(deps)["studio:works"]!;
  const listed = await reopened({ op: "list" });
  assert.ok(listed.ok);
  const rows = listed.data as Array<{ id: string; title: string; count: number }>;
  assert.deepEqual(rows.map(row => row.id).sort(), [v1, v2].sort());
  assert.ok(rows.every(row => row.title === "留白构图入门" && row.count === 4));

  const readPages = async (id: string) => {
    const pages: Uint8Array[] = [];
    for (let index = 0; index < 4; index += 1) {
      const result = await reopened({ op: "read", id, page: index });
      assert.ok(result.ok);
      const { image } = result.data as { image: string };
      pages.push(Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));
    }
    return pages;
  };
  const v1Digests = (await readPages(v1)).map(sha256);
  const v2Digests = (await readPages(v2)).map(sha256);
  assert.deepEqual(v1Digests, PAGES_V1.map(sha256));
  assert.equal(v2Digests[0], v1Digests[0]);
  assert.equal(v2Digests[2], v1Digests[2]);
  assert.equal(v2Digests[3], v1Digests[3]);
  assert.notEqual(v2Digests[1], v1Digests[1]);
  assert.equal(v2Digests[1], sha256(EDITED_PAGE));

  const readCopy = async (id: string) => {
    const result = await reopened({ op: "read", id, part: "copy" });
    assert.ok(result.ok);
    return result.data;
  };
  assert.deepEqual(await readCopy(v1), { text: WORK_TEXT_V1, notice: NOTICE });
  assert.deepEqual(await readCopy(v2), { text: WORK_TEXT_V2, notice: NOTICE });
  for (const id of [v1, v2]) {
    const folder = path.join(dataDir, "作品", id);
    assert.deepEqual((await fs.readdir(folder)).sort(), [...WORK_NAMES].sort());
    assert.equal(await fs.readFile(path.join(folder, "资料来源.txt"), "utf8"), NOTICE);
    assert.equal(await fs.readFile(path.join(folder, "正文.md"), "utf8"), id === v1 ? WORK_TEXT_V1 : WORK_TEXT_V2);
    if (process.platform !== "win32") {
      for (const name of WORK_NAMES) {
        assert.equal((await fs.stat(path.join(folder, name))).mode & 0o777, 0o600, name);
      }
    }
  }
});

test("A-E2E creator memory isolates photo and knowledge accounts under one dataDir", async t => {
  const dataDir = await tempDir(t, "a-e2e-memory-");
  await creatorMemory(dataDir, { op: "remember", accountId: "photo", text: "我喜欢短句开头，不要标题党", kind: "profile" });
  await creatorMemory(dataDir, { op: "remember", accountId: "photo", text: "我每周三更新摄影号", kind: "note" });
  await creatorMemory(dataDir, { op: "remember", accountId: "knowledge", text: "我喜欢长句铺陈和完整论证", kind: "profile" });
  await creatorMemory(dataDir, { op: "remember", accountId: "knowledge", text: "我每周五更新知识号", kind: "note" });

  const photo = await creatorMemory(dataDir, { op: "read", accountId: "photo" });
  const knowledge = await creatorMemory(dataDir, { op: "read", accountId: "knowledge" });
  assert.equal(photo.length, 2);
  assert.ok(photo.some(row => row.text === "我喜欢短句开头，不要标题党" && row.kind === "profile"));
  assert.ok(photo.some(row => row.text === "我每周三更新摄影号" && row.kind === "note"));
  assert.ok(photo.every(row => !row.text.includes("长句铺陈")));
  assert.equal(knowledge.length, 2);
  assert.ok(knowledge.some(row => row.text === "我喜欢长句铺陈和完整论证" && row.kind === "profile"));
  assert.ok(knowledge.some(row => row.text === "我每周五更新知识号" && row.kind === "note"));
  assert.ok(knowledge.every(row => !row.text.includes("短句开头")));

  const photoRecall = recallCreatorMemory(photo, "我喜欢什么");
  const knowledgeRecall = recallCreatorMemory(knowledge, "我喜欢什么");
  assert.ok(photoRecall.includes("短句开头") && !photoRecall.includes("长句铺陈"));
  assert.ok(knowledgeRecall.includes("长句铺陈") && !knowledgeRecall.includes("短句开头"));

  const photoFile = path.join(dataDir, "creator", "accounts", "photo", "memory.json");
  const knowledgeFile = path.join(dataDir, "creator", "accounts", "knowledge", "memory.json");
  const photoRaw = await fs.readFile(photoFile, "utf8");
  const knowledgeRaw = await fs.readFile(knowledgeFile, "utf8");
  assert.ok(photoRaw.includes("短句开头") && !photoRaw.includes("长句铺陈"));
  assert.ok(knowledgeRaw.includes("长句铺陈") && !knowledgeRaw.includes("短句开头"));
  assert.deepEqual(await creatorMemory(dataDir, { op: "read" }), []);
  assert.deepEqual(await fs.readdir(path.join(dataDir, "creator")), ["accounts"]);
  if (process.platform !== "win32") {
    assert.equal((await fs.stat(photoFile)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(knowledgeFile)).mode & 0o777, 0o600);
  }
});

test("A-E2E offline reading preview keeps strict CSP and exact text after reopen", async t => {
  const dataDir = await tempDir(t, "a-e2e-preview-");
  const files = checkedStoryFiles(PAGES_V1, WORK_TEXT_V1);
  const id = path.basename((await saveWork(dataDir, "留白构图入门", WORK_TEXT_V1, files, NOTICE)).directory);
  const reopened = workHandlers({ dataDir } as unknown as DesktopIpcDependencies)["studio:works"]!;
  const copy = await reopened({ op: "read", id, part: "copy" });
  assert.ok(copy.ok);
  const { text } = copy.data as { text: string };
  assert.equal(text, WORK_TEXT_V1);

  const html = readingPage(text);
  assert.match(html, /^<!doctype html>/i);
  assert.match(html, /<html lang="zh-CN">/);
  for (const directive of [
    "default-src 'none'", "script-src 'none'", "connect-src 'none'", "img-src 'none'",
    "media-src 'none'", "frame-src 'none'", "object-src 'none'", "font-src 'none'",
    "style-src 'unsafe-inline'", "base-uri 'none'", "form-action 'none'",
  ]) {
    assert.ok(html.includes(directive), directive);
  }
  assert.ok(!/<(?:script|link|iframe|img|object|embed|form)\b/i.test(html));
  assert.ok(!/https?:\/\//i.test(html));
  assert.ok(!/\burl\s*\(/i.test(html));
  assert.ok(html.includes('<span class="path-count">4 页</span>'));
  assert.ok(html.includes("本地离线"));
  const article = html.slice(html.indexOf("<article"), html.indexOf("</article>"));
  assert.equal((article.match(/<section class="page"/g) ?? []).length, 4);
  assert.equal((article.match(/<h1[\s>]/g) ?? []).length, 1);
  assert.equal((article.match(/<h2[\s>]/g) ?? []).length, 3);
  const readable = [...article.matchAll(/<(?:h1|h2|p)>([^<]*)<\/(?:h1|h2|p)>/g)].map(match => match[1]);
  assert.deepEqual(readable, WORK_TEXT_V1.split("\n"));
});

test("A-E2E timeout guard blocks silent retry and confirmRetry reuses verified sources", async t => {
  const dataDir = await tempDir(t, "a-e2e-billing-");
  let searches = 0;
  t.mock.method(globalThis, "fetch", async () => {
    searches += 1;
    return searchPayload();
  });
  const { deps, modelCalls } = storyDeps(dataDir, (_prompt, call) => {
    if (call === 1) throw new BriefingUpstreamError("timeout", 0, {});
    return groundedResponse();
  });
  const run = storyTools(deps);
  const first = await run({ op: "story-create", goal: SEARCH_GOAL });
  assert.equal(first.ok, false);
  assert.equal(first.error.code, "EDIT_FAILED");
  assert.equal(searches, 1);
  assert.equal(modelCalls(), 1);

  const retry = await run({ op: "story-create", goal: SEARCH_GOAL });
  assert.equal(retry.ok, false);
  assert.equal(retry.error.code, "EDIT_FAILED");
  assert.match(retry.error.message, /结果未知/);
  assert.match(retry.error.message, /计费/);
  assert.equal(searches, 1);
  assert.equal(modelCalls(), 1);

  const confirmed = await run({ op: "story-create", goal: SEARCH_GOAL, confirmRetry: true });
  assert.ok(confirmed.ok, JSON.stringify(confirmed));
  assert.equal(searches, 1);
  assert.equal(modelCalls(), 2);
  const data = confirmed.data as {
    notice: string;
    plan: { steps: Array<{ id: string; status: string; detail?: string }> };
  };
  const search = data.plan.steps.find(step => step.id === "search");
  assert.equal(search?.status, "done");
  assert.equal(search?.detail, "reused");
  assert.ok(data.notice.includes(SOURCE_URL));
});
