import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DshChatService } from "../apps/desktop/src/main/dsh-chat-service.ts";

const officialNode = process.env.MEDIADESK_DSH_OFFICIAL_NODE;
const officialEntry = process.env.MEDIADESK_DSH_OFFICIAL_ENTRY;

test("chat service projects real official ordinary replies into host messages without native tools", { skip: !officialNode || !officialEntry, timeout: 60_000 }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-dsh-chat-"));
  const cwd = path.join(root, "work");
  await mkdir(cwd, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const requests: Array<{ roles: string[]; tools: number }> = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { messages: Array<{ role: string }>; tools?: unknown[] };
      requests.push({ roles: body.messages.map((message) => message.role), tools: (body.tools ?? []).length });
      const delta = (value: Record<string, unknown>, finish: string | null) =>
        `data: ${JSON.stringify({ id: "f", object: "chat.completion.chunk", choices: [{ index: 0, delta: value, finish_reason: finish }] })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(delta({ role: "assistant", content: "ORDINARY-REPLY-中文" }, null) + delta({}, "stop")
        + `data: ${JSON.stringify({ id: "f", choices: [], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const providerPatch = path.join(root, "provider.patch.yml");
  await writeFile(providerPatch, [
    "- id: llm-pi-ai",
    "  config:",
    "    providers:",
    "      fixture-local:",
    "        apiKeyEnv: FIXTURE_API_KEY",
    "        api: openai-completions",
    `        baseURL: ${JSON.stringify(`http://127.0.0.1:${address.port}/v1`)}`,
    "        models: [{id: fixture-chat, contextWindow: 32768, maxTokens: 1024}]",
    "- id: agent-default-model",
    "  config: {provider: fixture-local, model: fixture-chat}",
    "",
  ].join("\n"), "utf8");
  const snapshots: ReturnType<DshChatService["snapshot"]>[] = [];
  const service = new DshChatService({
    runtime: {
      nodePath: officialNode!, entryPath: officialEntry!, runtimeHome: path.join(root, "runtime"), cwd,
      patchFiles: [path.resolve("apps/desktop/resources/dsh/mediadesk-policy.patch.yml"), providerPatch],
      initialize: { cwd, provider: "fixture-local", model: "fixture-chat", maxTokens: 128 },
      explicitEnv: { FIXTURE_API_KEY: "local-fixture-not-a-secret" },
    },
    onSnapshot: (snapshot) => { snapshots.push(snapshot); },
  });
  t.after(() => service.shutdown(300).catch(() => undefined));
  assert.equal(service.snapshot().phase, "stopped");
  assert.equal(await service.send("你好，只回复固定文本。SERVICE_R22"), true);
  await service.whenIdle(15_000);
  const done = service.snapshot();
  assert.equal(done.phase, "ready");
  assert.deepEqual(done.messages.map((message) => [message.role, message.text]), [
    ["user", "你好，只回复固定文本。SERVICE_R22"],
    ["assistant", "ORDINARY-REPLY-中文"],
  ]);
  assert.equal(done.error, null);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].tools, 0);
  await assert.rejects(() => service.send("   "), { code: "DSH_CHAT_INVALID_INPUT" });
  assert.deepEqual(await service.shutdown(), { code: 0, signal: null, graceful: true });
  assert.equal(service.snapshot().phase, "exited");
  assert.ok(snapshots.some((entry) => entry.phase === "running"));
});
