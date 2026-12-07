import assert from "node:assert/strict";
import test from "node:test";
import type {
  Api,
  AssistantMessage,
  Context,
  Model,
  SimpleStreamOptions,
} from "@mariozechner/pi-ai";
import {
  BriefingConfigError,
  BriefingUpstreamError,
  MissingApiKeyError,
} from "../packages/core/src/agent/llm-contract.ts";
import { inferPiProvider, resolvePiModel } from "../packages/core/src/agent/pi-model.ts";
import {
  createPiLlmClient,
  type PiCompletionRunner,
} from "../packages/core/src/agent/pi-llm-client.ts";
import { probeLlmConnection } from "../apps/desktop/src/core/llm-connection.ts";

const API_KEY = "sk-live-secret-123";

function assistant(content: string, overrides: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text: content }],
    api: "openai-completions",
    provider: "deepseek",
    model: "deepseek-chat",
    usage: {
      input: 1,
      output: 1,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 2,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 0,
    ...overrides,
  };
}

interface RunnerCall {
  model: Model<Api>;
  context: Context;
  options?: SimpleStreamOptions;
}

function capturingRunner(message: AssistantMessage): {
  runner: PiCompletionRunner;
  calls: RunnerCall[];
} {
  const calls: RunnerCall[] = [];
  return {
    runner: async (model, context, options) => {
      calls.push({ model, context, options });
      return message;
    },
    calls,
  };
}

test("resolver maps openai, anthropic, google, deepseek, ollama and custom configs", () => {
  const deepseek = resolvePiModel({
    apiKey: API_KEY,
    model: "deepseek-chat",
    baseUrl: "https://api.deepseek.com/v1",
  });
  assert.equal(deepseek.provider, "deepseek");
  assert.equal(deepseek.model.api, "openai-completions");
  assert.equal(deepseek.model.baseUrl, "https://api.deepseek.com/v1");
  assert.equal(deepseek.model.id, "deepseek-chat");
  assert.equal(deepseek.label, "DeepSeek");

  const openai = resolvePiModel({ apiKey: API_KEY, model: "gpt-4o-mini" });
  assert.equal(openai.provider, "openai");
  assert.equal(openai.model.api, "openai-completions");
  assert.equal(openai.model.baseUrl, "https://api.openai.com/v1");

  const anthropic = resolvePiModel({
    apiKey: API_KEY,
    model: "claude-sonnet-4-5",
    baseUrl: "https://api.anthropic.com",
  });
  assert.equal(anthropic.provider, "anthropic");
  assert.equal(anthropic.model.api, "anthropic-messages");
  assert.equal(anthropic.model.baseUrl, "https://api.anthropic.com");

  const google = resolvePiModel({
    apiKey: API_KEY,
    model: "gemini-1.5-flash",
  });
  assert.equal(google.provider, "google");
  assert.equal(google.model.api, "google-generative-ai");
  assert.match(google.model.baseUrl, /generativelanguage/);

  const ollama = resolvePiModel({
    apiKey: "ollama",
    model: "qwen2.5",
    baseUrl: "http://127.0.0.1:11434/v1",
  });
  assert.equal(ollama.provider, "ollama");
  assert.equal(ollama.model.api, "openai-completions");
  assert.equal(ollama.model.baseUrl, "http://127.0.0.1:11434/v1");

  const custom = resolvePiModel({
    apiKey: API_KEY,
    model: "local-model",
    baseUrl: "http://localhost:8080/v1",
  });
  assert.equal(custom.provider, "custom");
  assert.equal(custom.model.api, "openai-completions");
  assert.equal(custom.model.baseUrl, "http://localhost:8080/v1");
  assert.equal(custom.label, "LLM");
});

test("resolver honors explicit provider hints and never stores the apiKey", () => {
  assert.equal(
    inferPiProvider({ apiKey: API_KEY, model: "mystery", provider: "anthropic" }),
    "anthropic",
  );
  assert.equal(
    inferPiProvider({ apiKey: API_KEY, model: "mystery", provider: "openai-compatible" }),
    "custom",
  );
  const resolution = resolvePiModel({ apiKey: API_KEY, model: "gpt-4o", provider: "openai" });
  assert.equal(JSON.stringify(resolution.model).includes(API_KEY), false);
});

test("createPiLlmClient.complete renders text and forwards transport options", async () => {
  const { runner, calls } = capturingRunner(assistant("每日简报正文"));
  const client = createPiLlmClient({ runner });
  const text = await client.complete("生成简报", {
    apiKey: API_KEY,
    model: "deepseek-chat",
    temperature: 0.4,
    maxTokens: 512,
    timeoutMs: 1234,
  });
  assert.equal(text, "每日简报正文");
  const call = calls[0]!;
  assert.equal(call.model.baseUrl, "https://api.deepseek.com");
  assert.equal(call.context.systemPrompt?.includes("CreatorHub"), true);
  assert.equal(call.context.messages.length, 1);
  assert.equal(call.options?.apiKey, API_KEY);
  assert.equal(call.options?.temperature, 0.4);
  assert.equal(call.options?.maxTokens, 512);
  assert.equal(call.options?.timeoutMs, 1234);
});

test("createPiLlmClient.completeChat keeps system and multi-turn history", async () => {
  const { runner, calls } = capturingRunner(assistant("好的"));
  const client = createPiLlmClient({ runner });
  const text = await client.completeChat!(
    [
      { role: "system", content: "系统设定" },
      { role: "user", content: "第一轮" },
      { role: "assistant", content: "第一轮回复" },
      { role: "user", content: "第二轮" },
    ],
    { apiKey: API_KEY, model: "deepseek-chat" },
  );
  assert.equal(text, "好的");
  const context = calls[0]!.context;
  assert.equal(context.systemPrompt, "系统设定");
  assert.deepEqual(
    context.messages.map((message) => message.role),
    ["user", "assistant", "user"],
  );
  const assistantTurn = context.messages[1]!;
  assert.equal(assistantTurn.role, "assistant");
  assert.equal(
    assistantTurn.role === "assistant" && assistantTurn.content[0]!.type === "text"
      ? assistantTurn.content[0]!.text
      : "",
    "第一轮回复",
  );
});

test("client rejects missing apiKey/model with the shared errors", async () => {
  const client = createPiLlmClient({ runner: async () => assistant("x") });
  await assert.rejects(() => client.complete("p", { apiKey: "  ", model: "deepseek-chat" }), (error) =>
    error instanceof MissingApiKeyError,
  );
  await assert.rejects(() => client.complete("p", { apiKey: API_KEY, model: " " }), (error) =>
    error instanceof BriefingConfigError,
  );
});

test("client maps HTTP 401 to BriefingUpstreamError without leaking the key", async () => {
  const thrown = Object.assign(
    new Error(`401 Incorrect API key provided: ${API_KEY}`),
    { status: 401, code: "invalid_api_key" },
  );
  const client = createPiLlmClient({ runner: async () => { throw thrown; } });
  await assert.rejects(
    () => client.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.status, 401);
      assert.equal(error.reason, "http");
      assert.equal(error.provider, "DeepSeek");
      assert.equal(error.providerCode, "invalid_api_key");
      assert.equal(error.providerMessage?.includes("Incorrect API key provided"), true);
      assert.equal(error.providerMessage?.includes(API_KEY), false);
      assert.equal(error.message.includes(API_KEY), false);
      return true;
    },
  );
});

test("client maps 429 and 503 statuses", async () => {
  const limited = createPiLlmClient({
    runner: async () => { throw Object.assign(new Error("429 Rate limit reached"), { status: 429 }); },
  });
  await assert.rejects(
    () => limited.completeChat!([{ role: "user", content: "hi" }], {
      apiKey: API_KEY,
      model: "gpt-4o-mini",
    }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.status === 429 && error.reason === "http",
  );

  const outage = createPiLlmClient({
    runner: async () => { throw Object.assign(new Error("503 Service Unavailable"), { status: 503 }); },
  });
  await assert.rejects(
    () => outage.complete("p", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.status === 503,
  );
});

test("client maps aborts to timeout and context-free failures to network", async () => {
  const abort = new Error("Request was aborted");
  abort.name = "AbortError";
  const timedOut = createPiLlmClient({ runner: async () => { throw abort; } });
  await assert.rejects(
    () => timedOut.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "timeout",
  );

  const offline = createPiLlmClient({
    runner: async () => { throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }); },
  });
  await assert.rejects(
    () => offline.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) =>
      error instanceof BriefingUpstreamError &&
      error.reason === "network" &&
      error.providerCode === "ECONNREFUSED",
  );
});

test("client maps empty content and provider error stop reasons", async () => {
  const empty = createPiLlmClient({ runner: async () => assistant("   ") });
  await assert.rejects(
    () => empty.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "empty",
  );

  const providerError = createPiLlmClient({
    runner: async () =>
      assistant("", { stopReason: "error", errorMessage: "429 Rate limit reached for requests" }),
  });
  await assert.rejects(
    () => providerError.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) =>
      error instanceof BriefingUpstreamError &&
      error.reason === "http" &&
      error.status === 429,
  );

  const aborted = createPiLlmClient({
    runner: async () => assistant("", { stopReason: "aborted" }),
  });
  await assert.rejects(
    () => aborted.complete("p", { apiKey: API_KEY, model: "deepseek-chat" }),
    (error: unknown) => error instanceof BriefingUpstreamError && error.reason === "timeout",
  );
});

test("probe routes through an injected Pi client and reports latency/status", async () => {
  let clock = 0;
  const now = () => (clock += 25);
  const okProbe = await probeLlmConnection(
    { apiKey: API_KEY, model: "deepseek-chat" },
    {
      now,
      client: { complete: async () => "pong" },
    },
  );
  assert.equal(okProbe.ok, true);
  assert.equal(okProbe.latencyMs, 25);

  const failed = await probeLlmConnection(
    { apiKey: API_KEY, model: "deepseek-chat" },
    {
      now: () => 0,
      client: {
        complete: async () => {
          throw new BriefingUpstreamError("http", 401, { provider: "DeepSeek" });
        },
      },
    },
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 401);
  assert.equal(failed.message?.includes("HTTP 401"), true);
});
