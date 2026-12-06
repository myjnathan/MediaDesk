import assert from "node:assert/strict";
import test from "node:test";
import {
  BriefingConfigError,
  MissingApiKeyError,
} from "../apps/desktop/src/core/briefing-engine.ts";
import { probeLlmConnection } from "../apps/desktop/src/core/llm-connection.ts";

const API_KEY = "probe-sentinel-123";

test("probeLlmConnection rejects missing key or model before fetching", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls += 1;
    return new Response("{}", { status: 200 });
  };

  await assert.rejects(
    probeLlmConnection({ apiKey: "  ", model: "gpt-4o-mini" }, { fetchImpl }),
    MissingApiKeyError,
  );
  await assert.rejects(
    probeLlmConnection({ apiKey: API_KEY, model: "  " }, { fetchImpl }),
    BriefingConfigError,
  );
  assert.equal(calls, 0);
});

test("probeLlmConnection sends a minimal ping request with the Bearer key", async () => {
  let captured: { url: string; init: RequestInit } | undefined;
  const fetchImpl: typeof fetch = async (input, init) => {
    captured = { url: String(input), init: init ?? {} };
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const result = await probeLlmConnection(
    { apiKey: API_KEY, model: "gpt-4o-mini" },
    { fetchImpl, now: () => 1000 },
  );

  assert.equal(result.ok, true);
  assert.equal(result.model, "gpt-4o-mini");
  assert.equal(result.status, 200);
  assert.ok(captured);
  assert.equal(captured.url, "https://api.openai.com/v1/chat/completions");
  const headers = new Headers(captured.init.headers);
  assert.equal(headers.get("authorization"), `Bearer ${API_KEY}`);
  const body = JSON.parse(String(captured.init.body)) as {
    model: string;
    max_tokens: number;
    messages: Array<{ role: string; content: string }>;
  };
  assert.equal(body.model, "gpt-4o-mini");
  assert.equal(body.max_tokens, 8);
  assert.deepEqual(body.messages, [{ role: "user", content: "ping" }]);
});

test("probeLlmConnection normalizes baseUrl and computes latency from the injected clock", async () => {
  let capturedUrl = "";
  const fetchImpl: typeof fetch = async (input) => {
    capturedUrl = String(input);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const ticks = [1000, 1042];
  const result = await probeLlmConnection(
    { apiKey: API_KEY, model: "custom", baseUrl: "https://llm.example.test/v1/" },
    { fetchImpl, now: () => ticks.shift()! },
  );
  assert.equal(capturedUrl, "https://llm.example.test/v1/chat/completions");
  assert.equal(result.ok, true);
  assert.equal(result.latencyMs, 42);
});

test("probeLlmConnection reports non-2xx, network, timeout, and bad JSON without the key", async () => {
  const nonOk = await probeLlmConnection(
    { apiKey: API_KEY, model: "gpt-4o-mini" },
    { fetchImpl: async () => new Response("denied", { status: 401 }), now: () => 0 },
  );
  assert.equal(nonOk.ok, false);
  assert.equal(nonOk.status, 401);
  assert.ok(nonOk.message && !nonOk.message.includes(API_KEY));

  const network = await probeLlmConnection(
    { apiKey: API_KEY, model: "gpt-4o-mini" },
    {
      fetchImpl: async () => {
        throw new Error("connect failed");
      },
      now: () => 0,
    },
  );
  assert.equal(network.ok, false);
  assert.ok(network.message && !network.message.includes(API_KEY));

  const timeout = await probeLlmConnection(
    { apiKey: API_KEY, model: "gpt-4o-mini" },
    {
      fetchImpl: async () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        throw error;
      },
      now: () => 0,
    },
  );
  assert.equal(timeout.ok, false);
  assert.match(timeout.message ?? "", /超时/);

  const badJson = await probeLlmConnection(
    { apiKey: API_KEY, model: "gpt-4o-mini" },
    { fetchImpl: async () => new Response("not-json", { status: 200 }), now: () => 0 },
  );
  assert.equal(badJson.ok, false);
  assert.ok(badJson.message && !badJson.message.includes(API_KEY));
});
