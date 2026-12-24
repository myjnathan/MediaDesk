import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { generateOfficialStoryEdition, openOfficialStoryEditionSession, type OfficialStoryEditionSession } from "../apps/desktop/src/main/official-story-edition.ts";
import { runOfficialStoryChecked } from "../apps/desktop/src/main/official-story-checkpoint.ts";
import { StoryCheckpointStore } from "../apps/desktop/src/main/story-checkpoint.ts";

const pages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const xhs = JSON.stringify({ title: "雨天手机摄影", body: "先找侧光，再放低机位，最后擦干镜头。", tags: ["摄影", "雨天"], pages });
const x = JSON.stringify({ text: "Find side light, lower the camera, and wipe the lens before shooting in rain.", posts: ["Find side light, lower the camera, and wipe the lens before shooting in rain."] });

function session(replies: string[], calls: string[] = [], shutdowns: number[] = []) {
  let reply = "";
  return { calls, async send(input: string) { calls.push(input); reply = replies.shift() ?? ""; return true; }, snapshot() { return { messages: [{ role: "assistant", text: reply }] }; }, async shutdown() { shutdowns.push(1); } } as unknown as OfficialStoryEditionSession;
}

test("官方故事协议只用严格schema接受四页图层与英文X，不涉及保存或批准", async () => {
  const calls: string[] = [];
  const edition = await generateOfficialStoryEdition(session([xhs, x], calls), { goal: "雨天摄影", material: "仅作授权资料", signal: new AbortController().signal });
  assert.equal(calls.length, 2);
  assert.match(calls[0]!, /pages/); assert.ok(calls[0]!.includes("仅作授权资料")); assert.doesNotMatch(calls[0]!, /必须先调用 research/);
  assert.match(calls[1]!, /已经通过严格校验的小红书要点/);
  assert.equal(edition.xhs.revision, 1); assert.equal(edition.xhs.verification, "unverified"); assert.equal(edition.x.verification, "unverified");
  assert.equal(edition.xhs.pages.length, 4); assert.ok(edition.xhs.pages.every(page => page.layers.length >= 8)); assert.equal(edition.x.posts.length, 1);
});

test("结构失败带具体原因同阶段重试，最多三次，不能截断或保存半成品", async () => {
  const calls: string[] = [];
  const edition = await generateOfficialStoryEdition(session(["{bad", xhs, x], calls), { goal: "雨天摄影", material: "", signal: new AbortController().signal });
  assert.equal(calls.length, 3); assert.match(calls[1]!, /上次输出未通过结构校验/); assert.equal(edition.xhs.title, "雨天手机摄影");
  const badCalls: string[] = [];
  await assert.rejects(generateOfficialStoryEdition(session(["{}", "{}", "{}"], badCalls), { goal: "失败", material: "", signal: new AbortController().signal }), /三次严格结构校验/);
  assert.equal(badCalls.length, 3);
});

test("取消信号在首次发送前和阶段间都阻止模型调用", async () => {
  const calls: string[] = []; const controller = new AbortController(); controller.abort();
  await assert.rejects(generateOfficialStoryEdition(session([xhs], calls), { goal: "取消", material: "", signal: controller.signal }), /已停止/);
  assert.equal(calls.length, 0);
});

test("官方故事会话工厂在缺少官方配置或密钥时明确拒绝，不创建替代客户端", async () => {
  await assert.rejects(openOfficialStoryEditionSession({ dataDir: "/nonexistent", paths: {} as never, provider: { id: "p", model: "m", baseUrl: "http://127.0.0.1:1" } as never, secret: "" }), /尚未配置/);
});

test("模型请求在途收到取消立即关闭官方会话并中止等待，不返回半成品", async () => {
  let rejectSend = (_error: Error) => {};
  let shutdowns = 0; const controller = new AbortController();
  const pending: OfficialStoryEditionSession = {
    send: () => new Promise<unknown>((_resolve, reject) => { rejectSend = reject; }),
    snapshot: () => ({ messages: [] }),
    shutdown: async () => { shutdowns += 1; rejectSend(new Error("transport-closed")); },
  };
  const run = generateOfficialStoryEdition(pending, { goal: "取消", material: "", signal: controller.signal });
  await new Promise(resolve => setTimeout(resolve, 0));
  controller.abort();
  await assert.rejects(run, /transport-closed|已停止/);
  assert.equal(shutdowns, 1);
});

test("成功或结构失败都只关闭一次官方会话，取消预检也不遗留资源", async () => {
  for (const [replies, shouldResolve] of [[[xhs, x], true], [["{}", "{}", "{}"], false], [[], false]] as const) {
    const closed: number[] = []; const calls: string[] = [];
    const run = generateOfficialStoryEdition(session([...replies], calls, closed), { goal: "清理", material: "", signal: new AbortController().signal });
    if (shouldResolve) await run; else await assert.rejects(run);
    assert.deepEqual(closed, [1]);
  }
});

test("官方故事checkpoint协调：打开失败不标在途；成功resolve一次；模型异常留pending交外层判unknown并关闭", async () => {
  const base = (overrides: Record<string, unknown> = {}) => {
    const checkpoints = new StoryCheckpointStore(() => Date.now()); const models: boolean[] = []; let done = 0; let shutdowns = 0;
    const session = { send: async () => true, snapshot: () => ({ messages: [] }), shutdown: async () => { shutdowns += 1; } } as OfficialStoryEditionSession;
    const input = { config: {} as never, goal: "测试", material: "授权资料", signal: new AbortController().signal, checkpoints, key: "catalog-key",
      setOperation: () => undefined, setModel: (flag: boolean) => models.push(flag), setPhase: () => undefined, onActive: () => undefined, onDone: () => { done += 1; },
      open: async () => session, generate: async () => ({} as never), ...overrides };
    return { input, checkpoints, models, session, counts: () => ({ done, shutdowns }) };
  };
  const openedBad = base({ open: async () => { throw new Error("open-failed"); } });
  await assert.rejects(runOfficialStoryChecked(openedBad.input as never), /open-failed/);
  assert.equal(openedBad.checkpoints.peek("catalog-key"), undefined); assert.deepEqual(openedBad.models, []); assert.equal(openedBad.counts().shutdowns, 0);
  const good = base(); const edition = await runOfficialStoryChecked(good.input as never);
  assert.ok(edition); assert.deepEqual(good.models, [true, false]); assert.equal(good.checkpoints.peek("catalog-key")?.status, "done");
  assert.equal(good.counts().done, 1); assert.equal(good.counts().shutdowns, 1);
  const broken = base({ generate: async () => { throw new Error("model-network-lost"); } });
  await assert.rejects(runOfficialStoryChecked(broken.input as never), /model-network-lost/);
  assert.equal(broken.checkpoints.peek("catalog-key")?.status, "pending"); assert.deepEqual(broken.models, [true]); assert.equal(broken.counts().shutdowns, 1);
});
