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

test("official bundled DSH creates a background draft in an isolated session", { skip: !officialNode || !officialEntry, timeout: 60_000 }, async (t) => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "md-dsh-story-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const seen: Array<{ prompt: string; tools: number }> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        messages: Array<{ role: string; content: string }>; tools?: unknown[];
      };
      seen.push({ prompt: body.messages.filter((message) => message.role === "user").map((message) => JSON.stringify(message.content)).join("\n"), tools: (body.tools ?? []).length });
      const delta = (value: Record<string, unknown>, finish: string | null) =>
        `data: ${JSON.stringify({ id: "f", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: "DSH后台候选摘要-中文" }, null) + delta({}, "stop")
        + `data: ${JSON.stringify({ id: "f", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const paths = resolveDshRuntimePaths({ isPackaged: false, resourcesPath: "" });
  assert.ok(paths);
  const signal = new AbortController().signal;
  const result = await generateWithDsh({
    dataDir, paths, secret: "fixture-local-not-a-secret",
    provider: { model: "fixture-chat", apiFormat: "openai-completions", baseUrl: `http://127.0.0.1:${address.port}/v1` },
  }, { delegateId: "delegate-official", draftId: "隔离委托-DSH", platform: "xiaohongshu", context: "已授权摘要FIXTURE", sources: [{ title: "来源" }], signal });
  assert.deepEqual(result, { candidateTitle: "隔离委托-DSH", candidateSummary: "DSH后台候选摘要-中文" });
  assert.equal(seen.length, 1);
  assert.match(seen[0].prompt, /\[MediaDesk DSH draft\]/);
  assert.match(seen[0].prompt, /已授权摘要FIXTURE/);
  assert.equal(seen[0].tools, 22, "official background session exposes the current 22 MediaDesk tools, no native coding tools");
});
