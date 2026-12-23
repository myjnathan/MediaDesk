import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DshRuntimeSupervisor } from "../packages/core/src/agent-host/dsh-runtime-supervisor.ts";

const officialNode = process.env.MEDIADESK_DSH_OFFICIAL_NODE;
const officialEntry = process.env.MEDIADESK_DSH_OFFICIAL_ENTRY;

test("production supervisor starts real official SDK, completes a turn, drains gracefully and reopens the session", { skip: !officialNode || !officialEntry, timeout: 60_000 }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-dsh-official-"));
  const runtimeHome = path.join(root, "runtime-home");
  const cwd = path.join(root, "work");
  await mkdir(cwd, { recursive: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  let modelRequestSeen = false;
  let declaredTools: string[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { model?: string; stream?: boolean; tools?: Array<{ function?: { name?: string } }> };
      declaredTools = (body.tools ?? []).map((tool) => tool.function?.name ?? "");
      modelRequestSeen = body.model === "fixture-chat" && body.stream === true && request.headers.authorization === "Bearer local-fixture-not-a-secret";
      const chunk = (delta: Record<string, unknown>, finish: string | null, extra: Record<string, unknown> = {}) =>
        `data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-chat", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(
        chunk({ role: "assistant", content: "SUPERVISOR-R21-ECHO" }, null)
        + chunk({}, "stop")
        + `data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", choices: [], usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } })}\n\n`
        + "data: [DONE]\n\n",
      );
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const patch = path.join(root, "fixture.patch.yml");
  await writeFile(patch, [
    "- id: llm-pi-ai",
    "  config:",
    "    providers:",
    "      fixture-local:",
    "        apiKeyEnv: FIXTURE_API_KEY",
    "        api: openai-completions",
    `        baseURL: ${JSON.stringify(`http://127.0.0.1:${address.port}/v1`)}`,
    "        models:",
    "          - id: fixture-chat",
    "            contextWindow: 32768",
    "            maxTokens: 1024",
    "- id: agent-default-model",
    "  config: {provider: fixture-local, model: fixture-chat}",
    "- id: session-title-llm",
    "  disabled: true",
    "- id: session-telemetry-otel",
    "  disabled: true",
    "- id: otel",
    "  disabled: true",
    "",
  ].join("\n"), "utf8");
  const notifications: Array<{ method: string; params: unknown }> = [];
  const policyPatch = path.resolve("apps/desktop/resources/dsh/mediadesk-policy.patch.yml");
  const launch = {
    nodePath: officialNode!, entryPath: officialEntry!, runtimeHome, cwd, patchFiles: [policyPatch, patch],
    initialize: { cwd, provider: "fixture-local", model: "fixture-chat", maxTokens: 256 },
    explicitEnv: { FIXTURE_API_KEY: "local-fixture-not-a-secret" },
    requestTimeoutMs: 30_000, shutdownTimeoutMs: 5_000,
    onNotification: (method: string, params: unknown) => { notifications.push({ method, params }); },
  };
  const first = new DshRuntimeSupervisor(launch);
  t.after(() => first.shutdown(300).catch(() => undefined));
  const initialized = await first.start() as { serverInfo?: { name?: string } };
  assert.equal(initialized.serverInfo?.name, "deepseek-harness-sdk-runtime");
  assert.equal(first.state, "ready");
  const sessionId = "session-supervisor-r21";
  const receipt = await first.request<{ messageId: string }>("session/prompt", {
    sessionId, contentBlocks: [{ type: "text", text: "请只回复固定文本。SUPERVISOR_R21" }],
  });
  assert.equal(typeof receipt.messageId, "string");
  assert.deepEqual(await first.request("session/wait", { sessionId }), {});
  assert.equal(modelRequestSeen, true);
  assert.deepEqual(declaredTools, [], "ordinary MediaDesk chat must not inherit native coding tools");
  assert.ok(notifications.some((entry) => entry.method === "session.event"));
  assert.ok(notifications.some((entry) => entry.method === "session.status"));
  assert.ok(JSON.stringify(notifications).includes("SUPERVISOR-R21-ECHO"));
  assert.deepEqual(await first.shutdown(), { code: 0, signal: null, graceful: true });
  assert.equal(first.state, "exited");
  assert.deepEqual(first.stderrTail, []);
  const entries = await readdir(runtimeHome, { recursive: true });
  const sessionLog = entries.find((entry) => entry.endsWith("session.v4.jsonl.zstd"));
  assert.ok(sessionLog);
  assert.ok((await stat(path.join(runtimeHome, sessionLog))).size > 0);
  const second = new DshRuntimeSupervisor(launch);
  t.after(() => second.shutdown(300).catch(() => undefined));
  await second.start();
  assert.deepEqual(await second.request("session/resume", { sessionId }), {});
  assert.deepEqual(await second.shutdown(), { code: 0, signal: null, graceful: true });
});
