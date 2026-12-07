import assert from "node:assert/strict";
import test from "node:test";
import { createAssistantMessageEventStream } from "@mariozechner/pi-ai";
import type {
  Api,
  AssistantMessage,
  AssistantMessageEventStream,
  Context,
  Model,
  SimpleStreamOptions,
  ToolResultMessage,
} from "@mariozechner/pi-ai";
import type { AgentTool, StreamFn } from "@mariozechner/pi-agent-core";
import {
  PI_AGENT_SESSION_PREFIX,
  PiAgentError,
  PiAgentRuntime,
  type PiAgentProgressEvent,
} from "../packages/core/src/agent/pi-agent-runtime.ts";
import {
  createMediaDeskTools,
  type MediaDeskDraftRecord,
  type MediaDeskToolHost,
} from "../packages/core/src/agent/mediadesk-tools.ts";
import {
  formatPiProgress,
  PI_AGENT_SUBAGENT_TYPE,
  registerPiAgentSubagent,
} from "../packages/core/src/agent/pi-subagent-bridge.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { SubagentCoordinator } from "../packages/core/src/subagents/subagent-coordinator.ts";

const TEST_MODEL: Model<Api> = {
  id: "test-model",
  name: "Test Model",
  api: "openai-completions",
  provider: "test",
  baseUrl: "http://127.0.0.1:9",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 8192,
  maxTokens: 1024,
};

const USAGE = {
  input: 1,
  output: 1,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 2,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function assistant(
  content: AssistantMessage["content"],
  stopReason: AssistantMessage["stopReason"] = "stop",
): AssistantMessage {
  return {
    role: "assistant",
    content,
    api: "openai-completions",
    provider: "test",
    model: "test-model",
    usage: USAGE,
    stopReason,
    timestamp: 0,
  };
}

function textMessage(text: string): AssistantMessage {
  return assistant([{ type: "text", text }], "stop");
}

function toolCallMessage(id: string, name: string, args: Record<string, unknown>): AssistantMessage {
  return assistant([{ type: "toolCall", id, name, arguments: args }], "toolUse");
}

function doneStream(message: AssistantMessage): AssistantMessageEventStream {
  const stream = createAssistantMessageEventStream();
  const reason = message.stopReason === "toolUse" ? "toolUse" : "stop";
  stream.push({ type: "done", reason, message });
  stream.end(message);
  return stream;
}

interface ScriptedStream {
  streamFn: StreamFn;
  contexts: Context[];
}

function scriptedStream(messages: AssistantMessage[]): ScriptedStream {
  const contexts: Context[] = [];
  let index = 0;
  const streamFn: StreamFn = (_model, context, _options) => {
    contexts.push(context);
    const message = messages[Math.min(index, messages.length - 1)];
    index += 1;
    assert.ok(message, "scripted stream needs at least one message");
    return doneStream(message);
  };
  return { streamFn, contexts };
}

function draftRecord(id: string, title: string, markdown: string): MediaDeskDraftRecord {
  return { id, title, markdown, status: "draft", updatedAt: "2026-12-07T00:00:00.000Z" };
}

interface HostFixture {
  host: MediaDeskToolHost;
  calls: string[];
  mutations: string[];
  draft: MediaDeskDraftRecord;
}

function createHost(draft: MediaDeskDraftRecord): HostFixture {
  const calls: string[] = [];
  const mutations: string[] = [];
  const host: MediaDeskToolHost & {
    saveDraft?: () => Promise<never>;
    publishDraft?: () => Promise<never>;
    writeMcpDocument?: () => Promise<never>;
  } = {
    async listDrafts() {
      calls.push("listDrafts");
      return [draft];
    },
    async getDraft(draftId: string) {
      calls.push(`getDraft:${draftId}`);
      return draftId === draft.id ? draft : null;
    },
    async searchDrafts(query: string, limit: number) {
      calls.push(`searchDrafts:${query}:${limit}`);
      return query.length > 0 ? [draft] : [];
    },
    async readStyle() {
      calls.push("readStyle");
      return "# 风格\n保持真诚。";
    },
    async listSchedule() {
      calls.push("listSchedule");
      return [
        {
          id: "sch-1",
          draftId: draft.id,
          platform: "xiaohongshu",
          plannedAt: "2026-12-08T01:00:00.000Z",
          status: "scheduled",
        },
      ];
    },
    async suggestNextSlot(platform: string) {
      calls.push(`suggestNextSlot:${platform}`);
      return { plannedAt: "2026-12-09T01:00:00.000Z", platform };
    },
    async listMcpSources() {
      calls.push("listMcpSources");
      return [{ id: "notion", name: "Notion", transport: "sse", configured: true }];
    },
    async pullMcpDocument(sourceId: string, documentId: string) {
      calls.push(`pullMcpDocument:${sourceId}:${documentId}`);
      return { sourceId, documentId, title: "外部文档", markdown: "# 外部文档" };
    },
    async saveDraft() {
      mutations.push("saveDraft");
      throw new Error("draft mutations are not allowed");
    },
    async publishDraft() {
      mutations.push("publishDraft");
      throw new Error("publishing is not allowed");
    },
    async writeMcpDocument() {
      mutations.push("writeMcpDocument");
      throw new Error("MCP writes are not allowed");
    },
  };
  return { host, calls, mutations, draft };
}

function createRuntime(
  storage: MemoryStorageDriver,
  tools: AgentTool[],
  streamFn: StreamFn,
  progress?: (event: PiAgentProgressEvent) => void,
): PiAgentRuntime {
  return new PiAgentRuntime({
    storage,
    model: TEST_MODEL,
    tools,
    streamFn,
    onProgress: progress,
  });
}

function toolResultRoles(messages: ReadonlyArray<{ role: string }>): string[] {
  return messages.map((message) => message.role);
}

test("PiAgentRuntime runs a multi-step tool loop and persists the session", async () => {
  const storage = new MemoryStorageDriver();
  const draft = draftRecord("draft-1", "发布计划", "# 发布计划\n\n正文内容。");
  const fixture = createHost(draft);
  const tools = createMediaDeskTools(fixture.host);
  const scripted = scriptedStream([
    toolCallMessage("call-1", "search_drafts", { query: "发布", limit: 5 }),
    textMessage("已找到 1 篇与“发布”相关的草稿。"),
  ]);
  const progress: PiAgentProgressEvent[] = [];
  const runtime = createRuntime(storage, tools, scripted.streamFn, (event) => progress.push(event));

  const result = await runtime.prompt("session-a", "帮我找发布相关的草稿");

  assert.equal(result.sessionId, "session-a");
  assert.equal(result.stopReason, "stop");
  assert.equal(result.reply, "已找到 1 篇与“发布”相关的草稿。");
  assert.ok(fixture.calls.includes("searchDrafts:发布:5"));
  assert.deepEqual(toolResultRoles(result.messages), [
    "user",
    "assistant",
    "toolResult",
    "assistant",
  ]);
  const toolResult = result.messages[2] as ToolResultMessage;
  assert.equal(toolResult.toolName, "search_drafts");
  assert.equal(toolResult.isError, false);

  const offeredTools = (scripted.contexts[0]?.tools ?? []).map((tool) => tool.name);
  assert.deepEqual([...offeredTools].sort(), [
    "list_drafts",
    "list_mcp_sources",
    "list_schedule",
    "propose_draft_edit",
    "pull_mcp_doc",
    "read_draft",
    "read_style",
    "run_guardrail",
    "run_style_check",
    "score_headline",
    "search_drafts",
    "suggest_next_slot",
  ]);

  const eventTypes = progress.map((event) => event.type);
  assert.ok(eventTypes.includes("agent_start"));
  assert.ok(eventTypes.includes("turn_start"));
  assert.ok(eventTypes.filter((type) => type === "turn_end").length >= 2);
  assert.ok(eventTypes.includes("tool_start"));
  assert.ok(eventTypes.includes("tool_end"));
  assert.equal(eventTypes.at(-1), "agent_end");
  const toolStart = progress.find((event) => event.type === "tool_start");
  assert.equal(toolStart?.type === "tool_start" ? toolStart.toolName : "", "search_drafts");

  const record = await storage.readJson<{ messages: unknown[] }>(
    `${PI_AGENT_SESSION_PREFIX}/session-a.json`,
  );
  assert.equal(record?.messages.length, 4);
});

test("PiAgentRuntime restores persisted history for a new runtime instance", async () => {
  const storage = new MemoryStorageDriver();
  const draft = draftRecord("draft-1", "发布计划", "# 发布计划");
  const fixture = createHost(draft);
  const tools = createMediaDeskTools(fixture.host);
  const first = scriptedStream([textMessage("第一轮答复")]);
  const runtime = createRuntime(storage, tools, first.streamFn);
  await runtime.prompt("session-b", "第一轮提问");

  const second = scriptedStream([textMessage("第二轮答复")]);
  const reopened = createRuntime(storage, tools, second.streamFn);
  const result = await reopened.prompt("session-b", "第二轮提问");

  assert.equal(result.reply, "第二轮答复");
  const contextMessages = second.contexts[0]?.messages ?? [];
  const historyText = JSON.stringify(contextMessages);
  assert.ok(historyText.includes("第一轮提问"));
  assert.ok(historyText.includes("第一轮答复"));
  assert.equal(historyText.includes("第二轮答复"), false);
  assert.equal(contextMessages.at(-1)?.role, "user");
});

test("PiAgentRuntime honours an external AbortSignal and persists the aborted turn", async () => {
  const storage = new MemoryStorageDriver();
  const fixture = createHost(draftRecord("draft-1", "发布计划", "# 发布计划"));
  let markStarted: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  const streamFn: StreamFn = (_model, _context, options?: SimpleStreamOptions) => {
    const stream = createAssistantMessageEventStream();
    options?.signal?.addEventListener(
      "abort",
      () => {
        const aborted = assistant([], "aborted");
        aborted.errorMessage = "aborted by user";
        stream.push({ type: "error", reason: "aborted", error: aborted });
        stream.end(aborted);
      },
      { once: true },
    );
    markStarted();
    return stream;
  };
  const runtime = createRuntime(storage, createMediaDeskTools(fixture.host), streamFn);
  const controller = new AbortController();

  const pending = runtime.prompt("session-c", "执行一个很长的任务", {
    signal: controller.signal,
  });
  await started;
  controller.abort();
  const result = await pending;

  assert.equal(result.stopReason, "aborted");
  assert.equal(result.reply, "");
  const record = await storage.readJson<{ messages: Array<{ role: string }> }>(
    "agent/sessions/session-c.json",
  );
  assert.deepEqual(record?.messages.map((message) => message.role), ["user", "assistant"]);
  assert.equal(record?.messages[1]?.role, "assistant");
});

test("PiAgentRuntime reset clears persisted history and rejects unsafe session ids", async () => {
  const storage = new MemoryStorageDriver();
  const fixture = createHost(draftRecord("draft-1", "发布计划", "# 发布计划"));
  const scripted = scriptedStream([textMessage("答复")]);
  const runtime = createRuntime(storage, createMediaDeskTools(fixture.host), scripted.streamFn);

  await runtime.prompt("session-d", "你好");
  assert.equal((await runtime.history("session-d")).length, 2);
  const events: PiAgentProgressEvent[] = [];
  runtime.subscribeProgress((event) => events.push(event));

  await runtime.reset("session-d");
  assert.deepEqual(await runtime.history("session-d"), []);
  assert.equal(runtime.abort("session-d"), false);

  await assert.rejects(
    runtime.prompt("../escape", "你好"),
    (error: unknown) => error instanceof PiAgentError && error.code === "invalid_session",
  );
});

test("registerPiAgentSubagent bridges tool and turn progress through the coordinator", async () => {
  const storage = new MemoryStorageDriver();
  const fixture = createHost(draftRecord("draft-1", "发布计划", "# 发布计划"));
  const scripted = scriptedStream([
    toolCallMessage("call-1", "search_drafts", { query: "发布", limit: 3 }),
    textMessage("搜索完成。"),
  ]);
  const runtime = createRuntime(storage, createMediaDeskTools(fixture.host), scripted.streamFn);
  const coordinator = new SubagentCoordinator();
  registerPiAgentSubagent(coordinator, runtime, {
    sessionIdFor: (input) =>
      typeof input === "object" && input !== null && "sessionId" in input
        ? String((input as { sessionId: unknown }).sessionId)
        : "bridge-session",
  });

  const handle = coordinator.submit(PI_AGENT_SUBAGENT_TYPE, {
    message: "找草稿",
    sessionId: "bridge-session",
  });
  const record = await handle.done;

  assert.equal(record.state, "succeeded");
  const result = record.result as { reply: string };
  assert.equal(result.reply, "搜索完成。");
  assert.ok(record.progress.some((line) => line.includes("search_drafts")));
  assert.ok(record.progress.some((line) => line.includes("回合结束")));
  assert.ok(
    record.progress.some(
      (line) => line === formatPiProgress({ type: "tool_start", sessionId: "bridge-session", toolCallId: "call-1", toolName: "search_drafts", args: {} }),
    ),
  );
  assert.ok((await runtime.history("bridge-session")).length >= 4);
  await coordinator.close();
});
