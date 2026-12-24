import test from "node:test";
import assert from "node:assert/strict";
import { DshHostBridge } from "../apps/desktop/src/main/dsh-host-bridge.ts";

test("host bridge serves only an authenticated bounded read-only works projection on loopback", async (t) => {
  let calls = 0;
  const bridge = new DshHostBridge({
    recentWorks: async (limit) => {
      calls += 1;
      return [{ id: "work-real", goal: "真实作品目标", updatedAt: "2026-12-23T00:00:00.000Z", xhs: { title: "标题", revision: 2, approval: "approved" as const, cards: 3 }, x: { text: "正文", revision: 1, approval: "unapproved" as const, posts: 1 } }].slice(0, limit);
    },
    listDelegates: async (limit) => [
      { id: "delegate-real", draftId: "真实委托主题", platform: "xiaohongshu", status: "active", updatedAt: "2026-12-23T00:00:01.000Z" },
      { id: "delegate-extra", draftId: "不应超出限额", platform: "x", status: "paused", updatedAt: "2026-12-23T00:00:02.000Z" },
    ].slice(0, limit),
  });
  await bridge.ready();
  t.after(() => bridge.close());
  assert.ok(bridge.endpoint.startsWith("http://127.0.0.1:"));
  assert.ok(bridge.token.length >= 40);
  const response = await fetch(`${bridge.endpoint}/v1/works/recent`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${bridge.token}` }, body: JSON.stringify({ limit: 3 }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(calls, 1);
  const delegates = await fetch(`${bridge.endpoint}/v1/delegates/list`, {
    method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: JSON.stringify({ limit: 1 }),
  });
  assert.equal(delegates.status, 200);
  assert.deepEqual(await delegates.json(), { delegates: [{ id: "delegate-real", draftId: "真实委托主题", platform: "xiaohongshu", status: "active", updatedAt: "2026-12-23T00:00:01.000Z" }] });
  assert.equal((await fetch(`${bridge.endpoint}/v1/delegates/list`, { method: "POST", body: "{}" })).status, 401);
  assert.deepEqual(data, { works: [{ id: "work-real", goal: "真实作品目标", updatedAt: "2026-12-23T00:00:00.000Z", xhs: { title: "标题", revision: 2, approval: "approved", cards: 3 }, x: { text: "正文", revision: 1, approval: "unapproved", posts: 1 } }] });
  const unauthorized = await fetch(`${bridge.endpoint}/v1/works/recent`, { method: "POST", body: "{}" });
  assert.equal(unauthorized.status, 401);
  const forbidden = await fetch(`${bridge.endpoint}/v1/shell`, { method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: "{}" });
  assert.equal(forbidden.status, 404);
  const bad = await fetch(`${bridge.endpoint}/v1/works/recent`, { method: "POST", headers: { authorization: `Bearer ${bridge.token}`, "content-type": "application/json" }, body: JSON.stringify({ limit: 500 }) });
  assert.equal(bad.status, 400);
  assert.equal(calls, 1);
});

test("closed host bridge rejects requests and cannot be reused", async () => {
  const bridge = new DshHostBridge({ recentWorks: async () => [] });
  await bridge.ready();
  const endpoint = bridge.endpoint;
  await bridge.close();
  await bridge.close();
  await assert.rejects(() => fetch(`${endpoint}/v1/works/recent`, { method: "POST", body: "{}" }));
});

test("story_generate 仅接受受信桥上有界的创作目标并返回持久候选引用", async (t) => {
  const goals: string[] = [];
  const bridge = new DshHostBridge({
    recentWorks: async () => [],
    generateStory: async (input) => {
      const goal = (input as { goal: string }).goal;
      goals.push(goal);
      return { status: "candidate_saved", candidateId: "a".repeat(64), title: "原生故事候选", reviewRequired: true };
    },
  });
  await bridge.ready();
  t.after(() => bridge.close());
  const post = (body: unknown) => fetch(`${bridge.endpoint}/v1/story/generate`, {
    method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: JSON.stringify(body),
  });
  const response = await post({ goal: "  雨夜摄影的三步练习  " });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "candidate_saved", candidateId: "a".repeat(64), title: "原生故事候选", reviewRequired: true });
  assert.deepEqual(goals, ["雨夜摄影的三步练习"]);
  for (const goal of ["", "   ", "x".repeat(501), 7, null]) {
    assert.equal((await post({ goal })).status, 400);
  }
  assert.equal(goals.length, 1);
});

test("host bridge exposes bounded work/candidate reads and maps known story failures without leaking unknown errors", async (t) => {
  let candidateReads = 0;
  const bridge = new DshHostBridge({
    recentWorks: async () => [],
    readWork: async (id) => id === "work-full" ? { id, xhs: { title: "全文标题", body: "完整正文" } } : null,
    listCandidates: async (limit) => Array.from({ length: limit }, (_, i) => ({ candidateId: `candidate-${i}` })),
    readCandidate: async (id) => { candidateReads += 1; return id === "candidate-1" ? { candidateId: id, payload: { title: "待审阅" } } : null; },
    generateStory: async () => { const error = new Error("候选中 title 字段缺失"); Object.assign(error, { code: "STORY_CANDIDATE_INVALID" }); throw error; },
  });
  await bridge.ready();
  t.after(() => bridge.close());
  const post = (route: string, body: unknown) => fetch(`${bridge.endpoint}${route}`, {
    method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: JSON.stringify(body),
  });
  const work = await post("/v1/works/get", { workId: "work-full" });
  assert.equal(work.status, 200);
  assert.equal(((await work.json()) as { work: { xhs: { body: string } } }).work.xhs.body, "完整正文");
  assert.equal((await post("/v1/works/get", { workId: "../escape" })).status, 400);
  assert.equal((await post("/v1/works/get", { workId: "missing" })).status, 404);
  const candidates = await post("/v1/candidates/list", { limit: 2 });
  assert.equal(candidates.status, 200);
  assert.equal(((await candidates.json()) as { candidates: unknown[] }).candidates.length, 2);
  assert.equal((await post("/v1/candidates/get", { candidateId: "candidate-1" })).status, 200);
  assert.equal((await post("/v1/candidates/get", { candidateId: "candidate-missing" })).status, 404);
  assert.equal(candidateReads, 2);
  const invalid = await post("/v1/story/generate", { goal: "机械臂发展故事" });
  assert.equal(invalid.status, 422);
  assert.deepEqual(await invalid.json(), { error: "STORY_CANDIDATE_INVALID", message: "候选中 title 字段缺失" });
  const unknownBridge = new DshHostBridge({
    recentWorks: async () => [], generateStory: async () => { throw new Error("provider secret-ish internals"); },
  });
  await unknownBridge.ready();
  t.after(() => unknownBridge.close());
  const unknown = await fetch(`${unknownBridge.endpoint}/v1/story/generate`, {
    method: "POST", headers: { authorization: `Bearer ${unknownBridge.token}` }, body: JSON.stringify({ goal: "机械臂" }),
  });
  assert.equal(unknown.status, 500);
  assert.deepEqual(await unknown.json(), { error: "HOST_OPERATION_FAILED" });
  const abstainBridge = new DshHostBridge({
    recentWorks: async () => [],
    generateStory: async () => {
      const error = new Error("模型未生成候选：缺少可核对来源。");
      Object.assign(error, { code: "STORY_MODEL_ABSTAINED" });
      throw error;
    },
  });
  await abstainBridge.ready();
  t.after(() => abstainBridge.close());
  const abstain = await fetch(`${abstainBridge.endpoint}/v1/story/generate`, {
    method: "POST", headers: { authorization: `Bearer ${abstainBridge.token}` }, body: JSON.stringify({ goal: "机械臂" }),
  });
  assert.equal(abstain.status, 502);
  assert.deepEqual(await abstain.json(), { error: "STORY_MODEL_ABSTAINED", message: "模型未生成候选：缺少可核对来源。" });
});

test("illustration host route validates drawing code bounds and delegates rasterization", async (t) => {
  let received: Record<string, unknown> | null = null;
  const bridge = new DshHostBridge({
    recentWorks: async () => [],
    renderIllustration: async input => { received = input as unknown as Record<string, unknown>; return { status: "rendered", artifactId: "artifact-id", title: input.title, width: input.width, height: input.height, mimeType: "image/png" }; },
  });
  await bridge.ready();
  t.after(() => bridge.close());
  const post = (body: unknown) => fetch(`${bridge.endpoint}/v1/illustration/render`, {
    method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: JSON.stringify(body),
  });
  const html = "<canvas id='c'></canvas><script>document.title='ok'</script>";
  assert.equal((await post({ title: " 机械臂示意 ", html, width: 640, height: 480 })).status, 200);
  assert.deepEqual(received, { title: "机械臂示意", html, width: 640, height: 480 });
  assert.equal((await post({ title: "模板封面", subtitle: "从产线到身边", badge: "1961 → 2026", theme: "dark-tech", width: 960, height: 576 })).status, 200);
  assert.deepEqual(received, { title: "模板封面", subtitle: "从产线到身边", badge: "1961 → 2026", theme: "dark-tech", width: 960, height: 576 });
  for (const body of [{ title: "", html }, { title: "图", html: "" }, { title: "图", html, width: 8 }, { title: "图", html, height: 1601 }, { title: "图", html: "x".repeat(120_001) }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((received as Record<string, unknown> | null)?.title, "模板封面");
});
