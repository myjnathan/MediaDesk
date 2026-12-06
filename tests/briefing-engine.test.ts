import assert from "node:assert/strict";
import test from "node:test";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import {
  BriefingConfigError,
  BriefingEngine,
  BriefingUpstreamError,
  DEFAULT_MAX_TOKENS,
  DEFAULT_TIMEOUT_MS,
  MissingApiKeyError,
  buildBriefingPrompt,
  createOpenAiCompatibleClient,
  detectLlmProvider,
  parseLlmErrorPayload,
} from "../apps/desktop/src/core/briefing-engine.ts";

const API_KEY = "test-briefing-sentinel-123";

test("BYOK defaults are 4096 tokens and a 60s timeout", () => {
  assert.equal(DEFAULT_MAX_TOKENS, 4096);
  assert.equal(DEFAULT_TIMEOUT_MS, 60000);
});

function snap(
  platform: PlatformId,
  overrides: Partial<AccountMetricSnapshot> = {},
): AccountMetricSnapshot {
  return {
    platform,
    accountName: `${platform}-account`,
    followers: 100,
    viewsLast7d: 1000,
    syncedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

test("buildBriefingPrompt is deterministic, ordered, and keeps the newest duplicate", () => {
  const snapshots = [
    snap("x", { accountName: "x-new", syncedAt: "2026-12-06T02:00:00.000Z" }),
    snap("douyin", { accountName: "douyin-account", syncedAt: "2026-12-06T01:00:00.000Z" }),
    snap("x", { accountName: "x-old", syncedAt: "2026-12-06T00:00:00.000Z" }),
    snap("sspai", { accountName: "sspai-account", syncedAt: "2026-12-06T03:00:00.000Z" }),
  ];

  const prompt = buildBriefingPrompt(snapshots);
  assert.equal(prompt, buildBriefingPrompt([...snapshots].reverse()));

  const douyin = prompt.indexOf("douyin-account");
  const sspai = prompt.indexOf("sspai-account");
  const x = prompt.indexOf("x-new");
  assert.ok(douyin > 0);
  assert.ok(sspai > douyin);
  assert.ok(x > sspai);
  assert.ok(!prompt.includes("x-old"));
});

test("buildBriefingPrompt is stable for an empty snapshot list", () => {
  assert.equal(buildBriefingPrompt([]), buildBriefingPrompt([]));
});

test("returns no_data without calling the LLM for empty snapshots", async () => {
  let calls = 0;
  const client = {
    complete: async () => {
      calls += 1;
      return "ignored";
    },
  };
  const engine = new BriefingEngine(client, () => new Date("2026-12-06T09:00:00.000Z"));
  const result = await engine.generate([], { apiKey: "sk-test-key", model: "gpt-4o-mini" });

  assert.equal(result.status, "no_data");
  assert.equal(result.sourceCount, 0);
  assert.equal(result.generatedAt, "2026-12-06T09:00:00.000Z");
  assert.equal(result.model, "gpt-4o-mini");
  assert.equal(calls, 0);
});

test("rejects blank api keys and models before any network call", async () => {
  let calls = 0;
  const client = {
    complete: async () => {
      calls += 1;
      return "ignored";
    },
  };
  const engine = new BriefingEngine(client);
  const snapshots = [snap("douyin")];

  await assert.rejects(
    engine.generate(snapshots, { apiKey: "   ", model: "gpt-4o-mini" }),
    MissingApiKeyError,
  );
  await assert.rejects(
    engine.generate(snapshots, { apiKey: "sk-test", model: "  " }),
    BriefingConfigError,
  );
  assert.equal(calls, 0);
});

test("generates a briefing from the stable prompt via the injected client", async () => {
  let receivedPrompt = "";
  const client = {
    complete: async (prompt: string) => {
      receivedPrompt = prompt;
      return "今日总结";
    },
  };
  const engine = new BriefingEngine(client, () => new Date("2026-12-06T10:00:00.000Z"));
  const snapshots = [snap("douyin"), snap("x")];

  const result = await engine.generate(snapshots, { apiKey: "sk-test", model: "gpt-4o-mini" });

  assert.equal(result.status, "generated");
  assert.equal(result.summary, "今日总结");
  assert.equal(result.sourceCount, 2);
  assert.equal(result.generatedAt, "2026-12-06T10:00:00.000Z");
  assert.equal(receivedPrompt, buildBriefingPrompt(snapshots));
});

test("OpenAI-compatible client sends BYOK requests and parses content", async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const fakeFetch: typeof fetch = async (input, init) => {
    captured = { url: String(input), init: init ?? {} };
    return new Response(JSON.stringify({ choices: [{ message: { content: "hello summary" } }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const client = createOpenAiCompatibleClient(fakeFetch);
  const content = await client.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" });

  assert.equal(content, "hello summary");
  assert.ok(captured);
  assert.equal(captured.url, "https://api.openai.com/v1/chat/completions");
  const headers = new Headers(captured.init.headers);
  assert.equal(headers.get("authorization"), `Bearer ${API_KEY}`);
  assert.equal(headers.get("content-type"), "application/json");

  const body = JSON.parse(String(captured.init.body)) as {
    model: string;
    temperature: number;
    max_tokens: number;
    messages: Array<{ role: string; content: string }>;
  };
  assert.equal(body.model, "gpt-4o-mini");
  assert.equal(body.temperature, 0.2);
  assert.equal(body.max_tokens, 4096);
  assert.deepEqual(
    body.messages.map((message) => message.role),
    ["system", "user"],
  );
  assert.equal(body.messages[1].content, "PROMPT");
});

test("OpenAI-compatible client normalizes baseUrl and honors overrides", async () => {
  let capturedUrl = "";
  let capturedBody: Record<string, unknown> = {};
  const fakeFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), {
      status: 200,
    });
  };

  const client = createOpenAiCompatibleClient(fakeFetch);
  await client.complete("PROMPT", {
    apiKey: API_KEY,
    model: "custom-model",
    baseUrl: "https://llm.example.test/v1/",
    temperature: 0.5,
    maxTokens: 64,
  });

  assert.equal(capturedUrl, "https://llm.example.test/v1/chat/completions");
  assert.equal(capturedBody.model, "custom-model");
  assert.equal(capturedBody.temperature, 0.5);
  assert.equal(capturedBody.max_tokens, 64);
});

test("OpenAI-compatible client reports upstream failures without leaking the key", async () => {
  const rejectingClient = createOpenAiCompatibleClient(
    async () => new Response("upstream boom", { status: 500 }),
  );
  await assert.rejects(
    rejectingClient.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.status, 500);
      assert.ok(!error.message.includes(API_KEY));
      return true;
    },
  );

  const badJsonClient = createOpenAiCompatibleClient(
    async () => new Response("not-json", { status: 200 }),
  );
  await assert.rejects(
    badJsonClient.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    BriefingUpstreamError,
  );

  const noContentClient = createOpenAiCompatibleClient(
    async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
  );
  await assert.rejects(
    noContentClient.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    BriefingUpstreamError,
  );
});

test("provider detection and error payload parsing cover DeepSeek, OpenAI and Ollama", () => {
  assert.equal(detectLlmProvider("https://api.deepseek.com/v1"), "DeepSeek");
  assert.equal(detectLlmProvider("https://api.openai.com/v1"), "OpenAI");
  assert.equal(detectLlmProvider("http://127.0.0.1:11434/v1"), "Ollama");
  assert.equal(detectLlmProvider("https://localhost/ollama/v1"), "Ollama");
  assert.equal(detectLlmProvider(undefined), "LLM");
  assert.equal(detectLlmProvider("https://llm.example.test/v1"), "LLM");
  assert.equal(detectLlmProvider(undefined, "deepseek-chat"), "DeepSeek");
  assert.equal(detectLlmProvider("https://proxy.example.test/v1", "deepseek-chat"), "DeepSeek");
  assert.equal(detectLlmProvider("https://proxy.example.test/v1", "gpt-4o-mini"), "OpenAI");
  assert.equal(detectLlmProvider("https://proxy.example.test/v1", "qwen2.5"), "LLM");

  assert.deepEqual(
    parseLlmErrorPayload(
      JSON.stringify({
        error: {
          message: "Incorrect API key provided",
          type: "invalid_request_error",
          code: "invalid_api_key",
        },
      }),
    ),
    { message: "Incorrect API key provided", code: "invalid_api_key" },
  );
  assert.deepEqual(parseLlmErrorPayload(JSON.stringify({ error: "model not found" })), {
    message: "model not found",
  });
  assert.deepEqual(parseLlmErrorPayload(JSON.stringify({ message: "rate limited" })), {
    message: "rate limited",
  });
  assert.deepEqual(parseLlmErrorPayload(JSON.stringify({ error: { type: "server_error" } })), {
    message: "server_error",
  });
  assert.equal(parseLlmErrorPayload("plain text failure").message, "plain text failure");
  assert.equal(parseLlmErrorPayload("").message, "");
});

test("completeChat sends the supplied multi-turn messages untouched", async () => {
  let capturedMessages: Array<{ role: string; content: string }> = [];
  const fakeFetch: typeof fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    capturedMessages = body.messages;
    return new Response(JSON.stringify({ choices: [{ message: { content: "reply" } }] }), {
      status: 200,
    });
  };

  const client = createOpenAiCompatibleClient(fakeFetch);
  const messages = [
    { role: "system" as const, content: "SYSTEM" },
    { role: "user" as const, content: "第一轮要求" },
    { role: "assistant" as const, content: "第一轮结果" },
    { role: "user" as const, content: "第二轮要求" },
  ];
  const content = await client.completeChat!(messages, { apiKey: API_KEY, model: "deepseek-chat" });

  assert.equal(content, "reply");
  assert.deepEqual(capturedMessages, messages);
});

test("structured provider failures keep status, provider and body detail without the key", async () => {
  const deepSeek = createOpenAiCompatibleClient(
    async () =>
      new Response(
        JSON.stringify({
          error: { message: "Incorrect API key provided", code: "invalid_api_key" },
        }),
        { status: 401 },
      ),
  );
  await assert.rejects(
    deepSeek.complete("PROMPT", {
      apiKey: API_KEY,
      model: "deepseek-chat",
      baseUrl: "https://api.deepseek.com/v1",
    }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.status, 401);
      assert.equal(error.reason, "http");
      assert.equal(error.provider, "DeepSeek");
      assert.equal(error.providerMessage, "Incorrect API key provided");
      assert.equal(error.providerCode, "invalid_api_key");
      assert.ok(!error.message.includes(API_KEY));
      return true;
    },
  );

  const openAi = createOpenAiCompatibleClient(
    async () => new Response(JSON.stringify({ error: { message: "Rate limit reached" } }), { status: 429 }),
  );
  await assert.rejects(
    openAi.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.provider, "OpenAI");
      assert.equal(error.status, 429);
      return true;
    },
  );

  const ollama = createOpenAiCompatibleClient(
    async () => new Response(JSON.stringify({ error: "model not found" }), { status: 404 }),
  );
  await assert.rejects(
    ollama.complete("PROMPT", {
      apiKey: "ollama",
      model: "qwen2.5",
      baseUrl: "http://127.0.0.1:11434/v1",
    }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.provider, "Ollama");
      assert.equal(error.providerMessage, "model not found");
      return true;
    },
  );
});

test("network and timeout failures carry their reason", async () => {
  const offline = createOpenAiCompatibleClient(async () => {
    throw new TypeError("fetch failed");
  });
  await assert.rejects(
    offline.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.reason, "network");
      assert.equal(error.status, 0);
      return true;
    },
  );

  const timedOut = createOpenAiCompatibleClient(async () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    throw abort;
  });
  await assert.rejects(
    timedOut.complete("PROMPT", { apiKey: API_KEY, model: "gpt-4o-mini" }),
    (error: unknown) => {
      assert.ok(error instanceof BriefingUpstreamError);
      assert.equal(error.reason, "timeout");
      return true;
    },
  );
});

test("generated briefings never expose the api key", async () => {
  const fakeFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: "今日简报" } }] }), {
      status: 200,
    });
  const engine = new BriefingEngine(
    createOpenAiCompatibleClient(fakeFetch),
    () => new Date("2026-12-06T11:00:00.000Z"),
  );

  const briefing = await engine.generate([snap("douyin")], {
    apiKey: API_KEY,
    model: "gpt-4o-mini",
  });

  assert.equal(briefing.summary, "今日简报");
  assert.equal(briefing.sourceCount, 1);
  assert.ok(!JSON.stringify(briefing).includes(API_KEY));
});
