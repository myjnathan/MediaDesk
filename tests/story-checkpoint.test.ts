import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { BriefingUpstreamError } from "../apps/desktop/src/core/briefing-engine.ts";

const scenes = await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8");
const fixturePages = JSON.parse(scenes) as Array<Record<string, unknown>>;
const quote = "留白引导读者的视线";
const sourceUrl = "https://example.org/source";
const goal = "搜索留白构图，做一篇小红书";
const secret = "brave-secret-key";

function groundedResponse() {
  return JSON.stringify(fixturePages.map(page => ({ ...page, source: 1, quote })));
}

function searchPayload() {
  return Response.json({
    web: { results: [{ title: "摄影", url: sourceUrl, description: quote, date: "2002-10-01" }] },
  });
}

async function tempDir(t: TestContext, prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

function goalRun(
  dataDir: string,
  llm: (prompt: string, call: number) => Promise<string> | string,
  settings: Record<string, unknown> = {},
) {
  let llmCalls = 0;
  const deps = {
    dataDir,
    storage: {
      readJson: async () => ({
        disabled: [], custom: [], searchMode: "auto", searchProvider: "brave", memoryEnabled: false, ...settings,
      }),
    },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : secret },
    llmClient: { complete: async (prompt: string) => llm(prompt, ++llmCalls) },
  } as unknown as DesktopIpcDependencies;
  return { run: storyTools(deps), calls: () => llmCalls };
}

test("re-running after a 429 reuses verified search sources without another external request", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-429-");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const { run, calls } = goalRun(dataDir, (_prompt, call) => {
    if (call === 1) throw new BriefingUpstreamError("http", 429, {});
    return groundedResponse();
  });
  const first = await run({ op: "story-create", goal });
  assert.equal(first.ok, false);
  assert.equal(requests, 1);
  assert.equal(calls(), 1);
  const second = await run({ op: "story-create", goal });
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(requests, 1);
  assert.equal(calls(), 2);
});

test("retry after a 429 reuses sources and keeps enabled skill and memory context in the prompt", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-context-");
  await mkdir(join(dataDir, "creator"), { recursive: true });
  await writeFile(join(dataDir, "creator", "memory.json"), JSON.stringify({
    version: 1,
    entries: [{
      id: "mem_context", kind: "profile",
      text: "构图偏好留白并保留真实场景", at: "2026-12-01T00:00:00.000Z",
    }],
  }));
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const prompts: string[] = [];
  const { run, calls } = goalRun(dataDir, (prompt, call) => {
    prompts.push(prompt);
    if (call === 1) throw new BriefingUpstreamError("http", 429, {});
    return groundedResponse();
  }, { memoryEnabled: true });
  const first = await run({ op: "story-create", goal });
  assert.equal(first.ok, false);
  assert.equal(requests, 1);
  assert.equal(calls(), 1);
  const second = await run({ op: "story-create", goal });
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(requests, 1);
  assert.equal(calls(), 2);
  for (const prompt of prompts) {
    assert.ok(prompt.includes("下列技能仅供内容风格参考"), prompt);
    assert.ok(prompt.includes("小红书图文 · 封面突出一个核心观点"), prompt);
    assert.ok(prompt.includes("构图偏好留白并保留真实场景"), prompt);
  }
});

test("re-running after a layout failure reuses verified search sources", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-layout-");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const { run, calls } = goalRun(dataDir, (_prompt, call) => call <= 2 ? "bad layout" : groundedResponse());
  const first = await run({ op: "story-create", goal });
  assert.equal(first.ok, false);
  assert.equal(requests, 1);
  assert.equal(calls(), 2);
  const second = await run({ op: "story-create", goal });
  assert.ok(second.ok, JSON.stringify(second));
  assert.equal(requests, 1);
  assert.equal(calls(), 3);
});

test("timeout and network model failures lock silent retries without new model or search calls", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  for (const reason of ["timeout", "network"] as const) {
    const dataDir = await tempDir(t, "story-checkpoint-unknown-");
    const before = requests;
    const { run, calls } = goalRun(dataDir, (_prompt, call) => {
      if (call === 1) throw new BriefingUpstreamError(reason, 0, {});
      return groundedResponse();
    });
    const first = await run({ op: "story-create", goal });
    assert.equal(first.ok, false);
    assert.equal(requests - before, 1);
    assert.equal(calls(), 1);
    const retry = await run({ op: "story-create", goal });
    assert.equal(retry.ok, false);
    assert.match(JSON.stringify(retry), /结果未知.*计费.*重试/);
    assert.equal(calls(), 1);
    assert.equal(requests - before, 1);
  }
});

test("confirmRetry reuses verified sources, succeeds, and clears the checkpoint", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-confirm-");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const { run, calls } = goalRun(dataDir, (_prompt, call) => {
    if (call === 1) throw new BriefingUpstreamError("timeout", 0, {});
    return groundedResponse();
  });
  assert.equal((await run({ op: "story-create", goal })).ok, false);
  assert.equal((await run({ op: "story-create", goal })).ok, false);
  assert.equal(calls(), 1);
  const retried = await run({ op: "story-create", goal, confirmRetry: true });
  assert.ok(retried.ok, JSON.stringify(retried));
  assert.equal(requests, 1);
  assert.equal(calls(), 2);
  const plan = (retried.data as { plan: { steps: Array<{ id: string; status: string; detail?: string }> } }).plan;
  const search = plan.steps.find(step => step.id === "search");
  assert.equal(search?.status, "done");
  assert.equal(search?.detail, "reused");
  const again = await run({ op: "story-create", goal });
  assert.ok(again.ok, JSON.stringify(again));
  assert.equal(requests, 2);
});

test("successful runs leave no checkpoint state and no extra files in dataDir", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-clean-");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  const { run } = goalRun(dataDir, () => groundedResponse());
  assert.ok((await run({ op: "story-create", goal })).ok);
  assert.equal(requests, 1);
  assert.deepEqual(await readdir(dataDir), []);
  assert.ok((await run({ op: "story-create", goal })).ok);
  assert.equal(requests, 2);
  assert.deepEqual(await readdir(dataDir), []);
});

test("different goal or changed attachment does not reuse another search checkpoint", async t => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  {
    const dataDir = await tempDir(t, "story-checkpoint-goal-");
    const { run } = goalRun(dataDir, (_prompt, call) => {
      if (call === 1) throw new BriefingUpstreamError("http", 429, {});
      return groundedResponse();
    });
    assert.equal((await run({ op: "story-create", goal })).ok, false);
    assert.equal(requests, 1);
    const other = await run({ op: "story-create", goal: "搜索雨后彩虹，做一篇小红书" });
    assert.ok(other.ok, JSON.stringify(other));
    assert.equal(requests, 2);
  }
  {
    const dataDir = await tempDir(t, "story-checkpoint-attachment-");
    const { run } = goalRun(dataDir, (_prompt, call) => {
      if (call === 1) throw new BriefingUpstreamError("http", 429, {});
      return groundedResponse();
    });
    const attached = "搜索留白构图，做四张图";
    assert.equal((await run({ op: "story-create", goal: attached, attachment: { localText: "第一份资料" } })).ok, false);
    assert.equal(requests, 3);
    const changed = await run({ op: "story-create", goal: attached, attachment: { localText: "第二份资料" } });
    assert.ok(changed.ok, JSON.stringify(changed));
    assert.equal(requests, 4);
  }
});

test("offline and private goals still perform zero search and zero model calls", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-offline-");
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return searchPayload(); });
  let llmCalls = 0;
  const deps = {
    dataDir,
    storage: { readJson: async () => ({ disabled: [], custom: [], searchMode: "on", searchProvider: "brave", memoryEnabled: false }) },
    vault: { getSecret: (key: string) => key === "llm:config" ? JSON.stringify({ model: "local" }) : secret },
    llmClient: { complete: async () => { llmCalls++; return groundedResponse(); } },
  } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);
  for (const local of ["只润色这段，不联网：海面如镜。", "离线整理本周新闻", "禁止联网，帮我做一篇小红书"]) {
    assert.equal((await run({ op: "story-create", goal: local })).ok, false);
  }
  assert.equal(requests, 0);
  assert.equal(llmCalls, 0);
  assert.deepEqual(await readdir(dataDir), []);
});

test("returned plan summarizes intent, searchNeed, query and completed steps without secrets", async t => {
  const dataDir = await tempDir(t, "story-checkpoint-plan-");
  t.mock.method(globalThis, "fetch", async () => searchPayload());
  const { run } = goalRun(dataDir, () => groundedResponse());
  const result = await run({ op: "story-create", goal });
  assert.ok(result.ok, JSON.stringify(result));
  const plan = (result.data as {
    plan: { intent: string; searchNeed: string; query: string; constraints: string[]; steps: Array<{ id: string; status: string }> };
  }).plan;
  assert.equal(plan.intent, "public");
  assert.equal(plan.searchNeed, "explicit");
  assert.equal(plan.query, "留白构图");
  assert.deepEqual(plan.steps.map(step => step.id), ["plan", "search", "compose", "verify"]);
  assert.ok(plan.steps.every(step => step.status === "done"));
  assert.ok(plan.constraints.length > 0);
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes(secret));
  assert.ok(!serialized.includes("only-in-vault"));
});
