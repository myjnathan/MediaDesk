import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveDshRuntimePaths } from "../apps/desktop/src/main/dsh-chat-runtime.ts";
import { generateWithDsh } from "../apps/desktop/src/main/dsh-story-runner.ts";

const officialNode = process.env.MEDIADESK_DSH_OFFICIAL_NODE;
const officialEntry = process.env.MEDIADESK_DSH_OFFICIAL_ENTRY;
const payload = {
  title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};

test("官方后台结构化输出严格校验并先持久化，坏输出或保存失败不返回成功", { skip: !officialNode || !officialEntry, timeout: 90_000 }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-dsh-structured-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let reply = JSON.stringify({ status: "draft", ...payload });
  let prompts: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages: Array<{ role: string; content: string }> };
      prompts = body.messages.filter(message => message.role === "user").map(message => JSON.stringify(message.content));
      const delta = (value: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: "f", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: "f", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" });
  assert.ok(paths);
  const sent: unknown[] = [];
  const config = { dataDir, paths, secret: "fixture-local-not-a-secret", provider: { model: "fixture-chat", apiFormat: "openai-completions" as const, baseUrl: `http://127.0.0.1:${address.port}/v1` } };
  const input = { delegateId: "delegate-structured", draftId: "结构化隔离委托", platform: "xiaohongshu", context: "已授权素材", sources: [{ title: "来源" }], signal: new AbortController().signal };
  const result = await generateWithDsh(config, {
    ...input,
    structured: { accountId: "account-A", now: () => new Date("2026-12-23T17:00:00.000Z"), persist: async envelope => { sent.push(envelope); } },
  });
  assert.equal(sent.length, 1);
  assert.equal(result.structuredCandidate?.sourceDigest.length, 64);
  assert.equal(result.structuredCandidate?.delegateId, "delegate-structured");
  assert.equal(result.structuredCandidate?.provenance.modelAlias, "fixture-chat");
  assert.equal(result.structuredAttempts, 1);
  assert.deepEqual(result.structuredCandidate?.provenance.usage, { inputTokens: 2, outputTokens: 2, totalTokens: 4 }, "official token-meter must supply provider-reported exact usage");
  assert.ok(prompts.some(prompt => prompt.includes("schema") || prompt.includes("JSON")));
  for (const [bad, mode] of [["```json\n" + JSON.stringify({ status: "draft", ...payload }) + "\n```", "invalid"], [JSON.stringify({ status: "draft", ...payload }), "persist"], ["", "empty"]] as const) {
    reply = bad;
    sent.length = 0;
    await assert.rejects(generateWithDsh(config, { ...input, structured: { accountId: "account-A", persist: async envelope => { sent.push(envelope); if (mode === "persist") throw new Error("disk-full"); } } }), mode === "invalid" ? /结构化(?:生成|候选)/ : mode === "persist" ? /disk-full/ : /未返回/);
    if (mode === "invalid") assert.equal(sent.length, 0);
  }
});

test("结构化候选校验失败带具体问题重试，第二次成功且用量累计全部尝试", { skip: !officialNode || !officialEntry, timeout: 90_000 }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-dsh-structured-retry-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const requests: Array<{ messages: Array<{ role: string; content: unknown }>; tools?: unknown }> = [];
  let mixedCacheBuckets = false;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push(body);
      const attempt = requests.length;
      const reply = attempt === 1 ? "```json\n" + JSON.stringify({ status: "draft", ...payload }) + "\n```" : JSON.stringify({ status: "draft", ...payload });
      const delta = (value: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: `retry-${attempt}`, object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      const cache = mixedCacheBuckets && attempt === 2 ? {} : { prompt_tokens_details: { cached_tokens: 1 } };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: `retry-${attempt}`, choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4, ...cache } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" });
  assert.ok(paths);
  const saved: unknown[] = [];
  const result = await generateWithDsh(
    { dataDir, paths, secret: "fixture-local-not-a-secret", provider: { model: "fixture-chat", apiFormat: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1` } },
    {
      delegateId: "delegate-retry", draftId: "机械臂四页故事", platform: "xiaohongshu", context: "", sources: [],
      intent: "creative",
      signal: AbortSignal.timeout(60_000), structured: { accountId: "account-A", persist: async envelope => { saved.push(envelope); } },
    },
  );
  assert.equal(requests.length, 2, "first invalid JSON fence triggers exactly one repair turn");
  const firstPrompt = JSON.stringify(requests[0]?.messages ?? []);
  assert.ok(firstPrompt.includes("创作模式") && firstPrompt.includes("基于通用知识和合理创意") && firstPrompt.includes("不虚构 URL、文献、采访、亲历"));
  assert.equal(saved.length, 1, "only the validated second reply is persisted");
  assert.equal(result.structuredCandidate?.payload.title, payload.title);
  assert.equal(result.structuredAttempts, 2, "the successful repaired candidate reports both actual model turns");
  assert.deepEqual(result.structuredCandidate?.provenance.usage, { inputTokens: 4, outputTokens: 4, totalTokens: 8, cacheReadTokens: 2 },
    "usage includes both real model turns; the existing two provider cache-hit buckets are now retained rather than dropped");
  const serialized = JSON.stringify(requests[1]?.messages ?? []);
  assert.ok(serialized.includes("MediaDesk DSH repair") && serialized.includes("代码栅栏"), "repair turn carries the concrete validation issue");
  assert.ok(!requests.some(body => Array.isArray(body.tools) && body.tools.some((tool: { function?: { name?: string } }) => tool.function?.name === "story_generate")),
    "structured auxiliary session cannot recursively call business tools");
  mixedCacheBuckets = true;
  requests.length = 0;
  saved.length = 0;
  const mixed = await generateWithDsh(
    { dataDir, paths, secret: "fixture-local-not-a-secret", provider: { model: "fixture-chat", apiFormat: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1` } },
    { delegateId: "delegate-retry-mixed", draftId: "缓存分桶缺失", platform: "xiaohongshu", context: "", sources: [], intent: "creative", signal: AbortSignal.timeout(60_000),
      structured: { accountId: "account-A", persist: async envelope => { saved.push(envelope); } } },
  );
  assert.equal(requests.length, 2);
  assert.equal(mixed.structuredAttempts, 2);
  assert.deepEqual(mixed.structuredCandidate?.provenance.usage, { inputTokens: 4, outputTokens: 4, totalTokens: 8 },
    "one cached turn and one turn without that bucket cannot prove aggregate cache hits; omit rather than report 1");
});

test("合法 abstain 是未生成结果：不保存占位、不伪装 draft、不自动重试", { skip: !officialNode || !officialEntry, timeout: 60_000 }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-dsh-structured-abstain-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let requests = 0;
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      requests += 1;
      const reply = JSON.stringify({ status: "abstain", reasonCode: "missing_authorized_sources", message: "缺少可核对来源，未生成候选。" });
      const delta = (value: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: "a", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: "a", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" });
  assert.ok(paths);
  const saved: unknown[] = [];
  const rejection = await generateWithDsh(
    { dataDir, paths, secret: "fixture-local-not-a-secret", provider: { model: "fixture-chat", apiFormat: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1` } },
    { delegateId: "research", draftId: "有来源约束的资料整理", platform: "xiaohongshu", context: "", sources: [], signal: AbortSignal.timeout(45_000),
      structured: { accountId: "account-A", persist: async envelope => { saved.push(envelope); } } },
  ).then(() => null, (error: unknown) => error as Error & { usage?: unknown; attempts?: unknown });
  assert.ok(rejection instanceof Error && /模型未生成候选：缺少可核对来源，未生成候选。/.test(rejection.message));
  assert.deepEqual(rejection.usage, { inputTokens: 2, outputTokens: 2, totalTokens: 4 },
    "a real abstain keeps the official meter-reported usage without becoming a saved candidate");
  assert.equal(rejection.attempts, 1, "valid abstain is final on its first model turn");
  assert.equal(requests, 1, "a valid abstain is a final non-generation result, not malformed JSON to retry");
  assert.equal(saved.length, 0, "abstain never enters candidate persistence");
});
