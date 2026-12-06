import assert from "node:assert/strict";
import test from "node:test";
import { startHeadlessCore } from "../apps/desktop/src/main/headless-core.ts";
import type {
  BriefingByokConfig,
  LlmClient,
} from "../apps/desktop/src/core/briefing-engine.ts";

interface CoreOptions {
  llmClient?: LlmClient;
  briefingConfig?: Partial<BriefingByokConfig>;
}

async function startCore(options: CoreOptions = {}) {
  const core = startHeadlessCore({ apiPort: 0, ...options });
  await new Promise<void>((resolve, reject) => {
    if (core.server.listening) {
      resolve();
      return;
    }
    core.server.once("listening", resolve);
    core.server.once("error", reject);
  });
  const address = core.server.address();
  assert(address && typeof address === "object");
  return { ...core, baseUrl: `http://127.0.0.1:${address.port}` };
}

interface McpResponse {
  result?: { summary: string; remainingQuota: number };
  error?: { code: number; message: string; data?: { code?: string } };
}

async function callMcpBriefing(baseUrl: string, plainKey: string): Promise<McpResponse> {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { Authorization: `Bearer ${plainKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "briefing-1",
      method: "generate_daily_briefing",
      params: {},
    }),
  });
  assert.equal(res.status, 200);
  return (await res.json()) as McpResponse;
}

async function callRestBriefing(
  baseUrl: string,
  plainKey: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}/v1/briefings/daily`, {
    method: "POST",
    headers: { Authorization: `Bearer ${plainKey}` },
  });
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

test("headless /mcp generate_daily_briefing returns real injected LLM output without consuming quota", async () => {
  const prompts: string[] = [];
  const llmClient: LlmClient = {
    complete: async (prompt) => {
      prompts.push(prompt);
      return "真实简报：粉丝与浏览稳步增长，建议保持更新节奏。";
    },
  };
  const core = await startCore({
    llmClient,
    briefingConfig: { apiKey: "sk-local-test", model: "gpt-4o-mini" },
  });
  try {
    const { plainKey } = core.keyStore.issue();
    const response = await callMcpBriefing(core.baseUrl, plainKey);
    assert.equal(response.result?.summary, "真实简报：粉丝与浏览稳步增长，建议保持更新节奏。");
    assert.equal(response.result?.remainingQuota, 3);
    assert.equal(core.ledger.remaining, 3);
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0].includes("创作者数据助手"));
  } finally {
    core.server.close();
  }
});

test("headless /mcp generate_daily_briefing returns structured LLM_NOT_CONFIGURED without BYOK config", async () => {
  let calls = 0;
  const llmClient: LlmClient = {
    complete: async () => {
      calls += 1;
      return "should never run";
    },
  };
  const core = await startCore({ llmClient });
  try {
    const { plainKey } = core.keyStore.issue();
    const response = await callMcpBriefing(core.baseUrl, plainKey);
    assert.equal(response.error?.data?.code, "LLM_NOT_CONFIGURED");
    assert.equal(response.error?.code, -32004);
    assert.equal(calls, 0);
    assert.equal(core.ledger.remaining, 3);
  } finally {
    core.server.close();
  }
});

test("headless REST /v1/briefings/daily mirrors the injected LLM and LLM_NOT_CONFIGURED contract", async () => {
  const configured = await startCore({
    llmClient: { complete: async () => "REST 简报正文" },
    briefingConfig: { apiKey: "sk-rest-test", model: "gpt-4o-mini" },
  });
  try {
    const { plainKey } = configured.keyStore.issue();
    const ok = await callRestBriefing(configured.baseUrl, plainKey);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.summary, "REST 简报正文");
    assert.equal(ok.body.remainingQuota, 3);
    assert.equal(configured.ledger.remaining, 3);
  } finally {
    configured.server.close();
  }

  const unconfigured = await startCore({
    llmClient: { complete: async () => "unused" },
  });
  try {
    const { plainKey } = unconfigured.keyStore.issue();
    const missing = await callRestBriefing(unconfigured.baseUrl, plainKey);
    assert.equal(missing.status, 503);
    assert.deepEqual(missing.body, { error: "LLM_NOT_CONFIGURED" });
  } finally {
    unconfigured.server.close();
  }
});

test("headless briefing maps upstream LLM failures without leaking details or spending quota", async () => {
  const core = await startCore({
    llmClient: {
      complete: async () => {
        throw new Error("upstream exploded with secret material");
      },
    },
    briefingConfig: { apiKey: "sk-fail-test", model: "gpt-4o-mini" },
  });
  try {
    const { plainKey } = core.keyStore.issue();
    const mcp = await callMcpBriefing(core.baseUrl, plainKey);
    assert.equal(mcp.error?.code, -32003);
    assert.equal(mcp.error?.data?.code, "BRIEFING_UPSTREAM_FAILED");
    assert.ok(!JSON.stringify(mcp).includes("secret material"));

    const rest = await callRestBriefing(core.baseUrl, plainKey);
    assert.equal(rest.status, 502);
    assert.equal(rest.body.error, "BRIEFING_UPSTREAM_FAILED");
    assert.ok(!JSON.stringify(rest.body).includes("secret material"));

    assert.equal(core.ledger.remaining, 3);
  } finally {
    core.server.close();
  }
});
