import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveDshRuntimePaths } from "../apps/desktop/src/main/dsh-chat-runtime.ts";
import { generateOfficialStoryEdition, openOfficialStoryEditionSession } from "../apps/desktop/src/main/official-story-edition.ts";

const officialNode = process.env.MEDIADESK_DSH_OFFICIAL_NODE;
const officialEntry = process.env.MEDIADESK_DSH_OFFICIAL_ENTRY;
const pages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const xhs = JSON.stringify({ title: "官方故事雨天摄影", body: "先找侧光，再放低机位，最后擦干镜头。", tags: ["摄影", "雨天"], pages });
const x = JSON.stringify({ text: "Find side light, lower the camera, and wipe the lens before shooting in rain.", posts: ["Find side light, lower the camera, and wipe the lens before shooting in rain."] });

test("真实捆绑官方会话经新故事协议返回四页完整版式与英文X，取消关闭无保存副作用", { skip: !officialNode || !officialEntry, timeout: 90_000 }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-official-story-edition-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages: Array<{ role: string; content: unknown }> };
      const prompt = JSON.stringify(body.messages.filter(message => message.role === "user"));
      requests.push(prompt);
      const reply = prompt.includes("英文X版本助手") ? x : xhs;
      const delta = (value: Record<string, unknown>, finish: string | null) => `data: ${JSON.stringify({ id: "f", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: reply }, null) + delta({}, "stop") + `data: ${JSON.stringify({ id: "f", choices: [], usage: { prompt_tokens: 7, completion_tokens: 8, total_tokens: 15 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address(); assert.ok(address && typeof address === "object");
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" }); assert.ok(paths);
  const session = await openOfficialStoryEditionSession({ dataDir, paths, secret: "fixture-local-not-a-secret", provider: { model: "fixture-chat", apiFormat: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1` } });
  try {
    const edition = await generateOfficialStoryEdition(session, { goal: "雨天摄影", material: "授权资料：擦干镜头再拍。", signal: new AbortController().signal });
    assert.equal(requests.length, 2);
    assert.equal(edition.xhs.pages.length, 4); assert.ok(edition.xhs.pages.every(page => page.layers.length >= 8));
    assert.equal(edition.xhs.revision, 1); assert.equal(edition.x.verification, "unverified");
    assert.doesNotMatch(edition.x.text, /[㐀-鿿]/);
  } finally { await session.shutdown(); }
});
