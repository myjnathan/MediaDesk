import assert from "node:assert/strict";
import type http from "node:http";
import test from "node:test";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";
import {
  ApiKeyStore,
  LlmNotConfiguredError,
  createLocalApiServer,
  type LocalApiDependencies,
} from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";

async function startTestServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}

function snapshot(platform: PlatformId): AccountMetricSnapshot {
  return {
    platform,
    accountName: `${platform}-account`,
    followers: 10,
    viewsLast7d: 20,
    syncedAt: "2026-12-06T00:00:00Z",
  };
}

interface Harness {
  server: http.Server;
  baseUrl: string;
  ledger: QuotaLedger;
  plainKey: string;
  calls: PlatformId[][];
}

async function startHarness(options: {
  tier?: "free" | "pro";
  quota?: number;
  syncConfigured?: boolean;
  syncFails?: () => boolean;
  briefingError?: () => unknown;
  snapshots?: AccountMetricSnapshot[];
} = {}): Promise<Harness> {
  const ledger = new QuotaLedger(options.tier ?? "pro", options.quota ?? 5);
  const keyStore = new ApiKeyStore();
  const { plainKey } = keyStore.issue();
  const calls: PlatformId[][] = [];
  const deps: LocalApiDependencies = {
    ledger,
    getSnapshots: async () => options.snapshots ?? [snapshot("douyin"), snapshot("x")],
    generateBriefing: async () => {
      const error = options.briefingError?.();
      if (error) throw error;
      return "daily briefing ok";
    },
  };
  if (options.syncConfigured !== false) {
    deps.syncPlatforms = async (platforms: PlatformId[]) => {
      calls.push([...platforms]);
      if (options.syncFails?.()) throw new Error("adapter internals must stay private");
      return platforms.map(snapshot);
    };
  }
  const server = createLocalApiServer(deps, keyStore);
  const baseUrl = await startTestServer(server);
  return { server, baseUrl, ledger, plainKey, calls };
}

function auth(harness: Harness): Record<string, string> {
  return { Authorization: `Bearer ${harness.plainKey}` };
}

// --- POST /v1/sync -------------------------------------------------------

test("sync defaults to every supported platform and charges per platform", async () => {
  const harness = await startHarness({ quota: SUPPORTED_PLATFORMS.length });
  try {
    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: auth(harness),
    });
    assert.equal(res.status, 200);
    const json = (await res.json()) as { synced: number; remainingQuota: number };
    assert.equal(json.synced, SUPPORTED_PLATFORMS.length);
    assert.equal(json.remainingQuota, 0);
    assert.deepEqual(
      harness.calls[0],
      SUPPORTED_PLATFORMS.map((p) => p.id),
    );
  } finally {
    harness.server.close();
  }
});

test("sync dedupes requested platforms, preserves order, and is idempotent per requestId", async () => {
  const harness = await startHarness({ quota: 2 });
  try {
    const body = JSON.stringify({ platforms: ["x", "douyin", "x"], requestId: "req-sync-dup" });
    const first = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body,
    });
    assert.equal(first.status, 200);
    const firstJson = (await first.json()) as { synced: number; remainingQuota: number };
    assert.equal(firstJson.synced, 2);
    assert.equal(firstJson.remainingQuota, 0);
    assert.deepEqual(harness.calls[0], ["x", "douyin"]);
    assert.equal(harness.ledger.getReservationState("req-sync-dup"), "committed");

    const replay = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body,
    });
    assert.equal(replay.status, 200);
    const replayJson = (await replay.json()) as { remainingQuota: number };
    assert.equal(replayJson.remainingQuota, 0);
  } finally {
    harness.server.close();
  }
});

test("sync returns 402 without invoking adapters when quota is insufficient", async () => {
  const harness = await startHarness({ quota: 1 });
  try {
    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["x", "douyin"] }),
    });
    assert.equal(res.status, 402);
    assert.deepEqual(await res.json(), { error: "QUOTA_EXCEEDED" });
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.ledger.remaining, 1);
  } finally {
    harness.server.close();
  }
});

test("sync rolls back every reserved unit on adapter failure and refuses replay of a rolled-back requestId", async () => {
  let failing = true;
  const harness = await startHarness({ quota: 2, syncFails: () => failing });
  try {
    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["x", "douyin"], requestId: "req-sync-fail" }),
    });
    assert.equal(res.status, 502);
    const text = await res.text();
    assert.ok(!text.includes("adapter internals"));
    const json = JSON.parse(text) as { error: string; remainingQuota: number };
    assert.equal(json.error, "SYNC_UPSTREAM_FAILED");
    assert.equal(json.remainingQuota, 2);
    assert.equal(harness.ledger.remaining, 2);
    assert.equal(harness.ledger.getReservationState("req-sync-fail"), "rolled_back");

    failing = false;
    const replay = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["x"], requestId: "req-sync-fail" }),
    });
    assert.equal(replay.status, 409);
    assert.deepEqual(await replay.json(), { error: "REQUEST_CONFLICT" });
    assert.equal(harness.ledger.remaining, 2);
  } finally {
    harness.server.close();
  }
});

test("sync rejects unknown platforms without invoking adapters", async () => {
  const harness = await startHarness({ quota: 2 });
  try {
    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["myspace"] }),
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "INVALID_PLATFORM" });
    assert.equal(harness.calls.length, 0);
    assert.equal(harness.ledger.remaining, 2);
  } finally {
    harness.server.close();
  }
});

test("sync returns 503 when syncPlatforms is not configured", async () => {
  const harness = await startHarness({ syncConfigured: false });
  try {
    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: auth(harness),
    });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: "SYNC_NOT_CONFIGURED" });
  } finally {
    harness.server.close();
  }
});

test("sync prefers the x-request-id header and rejects unauthorized or malformed requests", async () => {
  const harness = await startHarness({ quota: 2 });
  try {
    const unauth = await fetch(`${harness.baseUrl}/v1/sync`, { method: "POST" });
    assert.equal(unauth.status, 401);

    const malformed = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "INVALID_BODY" });

    const res = await fetch(`${harness.baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth(harness), "x-request-id": "header-wins", "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["x"], requestId: "body-loses" }),
    });
    assert.equal(res.status, 200);
    assert.equal(harness.ledger.getReservationState("header-wins"), "committed");
    assert.equal(harness.ledger.getReservationState("body-loses"), undefined);
  } finally {
    harness.server.close();
  }
});

// --- POST /mcp -----------------------------------------------------------

async function rpc(harness: Harness, payload: unknown, headers: Record<string, string> = {}) {
  return fetch(`${harness.baseUrl}/mcp`, {
    method: "POST",
    headers: { ...auth(harness), "Content-Type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
}

test("MCP requires bearer auth and only accepts POST", async () => {
  const harness = await startHarness();
  try {
    const unauth = await fetch(`${harness.baseUrl}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "list_platforms" }),
    });
    assert.equal(unauth.status, 401);

    const wrongMethod = await fetch(`${harness.baseUrl}/mcp`, { headers: auth(harness) });
    assert.equal(wrongMethod.status, 405);
  } finally {
    harness.server.close();
  }
});

test("MCP list_platforms and get_account_metrics do not consume quota", async () => {
  const harness = await startHarness({ quota: 2 });
  try {
    const listed = await rpc(harness, { jsonrpc: "2.0", id: 7, method: "list_platforms", params: {} });
    assert.equal(listed.status, 200);
    const listedJson = (await listed.json()) as {
      id: number;
      result: { platforms: Array<{ id: string }> };
    };
    assert.equal(listedJson.id, 7);
    assert.deepEqual(
      listedJson.result.platforms.map((p) => p.id),
      SUPPORTED_PLATFORMS.map((p) => p.id),
    );
    assert.equal(harness.ledger.remaining, 2);

    const metrics = await rpc(harness, {
      jsonrpc: "2.0",
      id: "m1",
      method: "get_account_metrics",
      params: { platforms: ["x"] },
    });
    const metricsJson = (await metrics.json()) as {
      result: { items: Array<{ platform: string }> };
    };
    assert.deepEqual(
      metricsJson.result.items.map((i) => i.platform),
      ["x"],
    );
    assert.equal(harness.ledger.remaining, 2);

    const invalid = await rpc(harness, {
      jsonrpc: "2.0",
      id: 8,
      method: "get_account_metrics",
      params: { platforms: ["nope"] },
    });
    const invalidJson = (await invalid.json()) as { error: { code: number } };
    assert.equal(invalidJson.error.code, -32602);
  } finally {
    harness.server.close();
  }
});

test("MCP generate_daily_briefing returns BYOK output on the free tier without plan gating or quota spend", async () => {
  const harness = await startHarness({ tier: "free", quota: 0 });
  try {
    const first = await rpc(
      harness,
      { jsonrpc: "2.0", id: 1, method: "generate_daily_briefing", params: {} },
      { "x-request-id": "mcp-brief-1" },
    );
    assert.equal(first.status, 200);
    const firstJson = (await first.json()) as { result: { summary: string; remainingQuota: number } };
    assert.equal(firstJson.result.summary, "daily briefing ok");
    assert.equal(firstJson.result.remainingQuota, 0);
    assert.equal(harness.ledger.remaining, 0);

    const replay = await rpc(
      harness,
      { jsonrpc: "2.0", id: 2, method: "generate_daily_briefing", params: {} },
      { "x-request-id": "mcp-brief-1" },
    );
    const replayJson = (await replay.json()) as { result: { remainingQuota: number } };
    assert.equal(replayJson.result.remainingQuota, 0);
    assert.equal(harness.ledger.remaining, 0);
  } finally {
    harness.server.close();
  }
});

test("MCP briefing maps upstream and unconfigured LLM failures without spending quota", async () => {
  const failing = await startHarness({
    quota: 2,
    briefingError: () => new Error("upstream llm timeout"),
  });
  try {
    const res = await rpc(failing, {
      jsonrpc: "2.0",
      id: 3,
      method: "generate_daily_briefing",
      params: { requestId: "mcp-fail" },
    });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes("upstream llm timeout"));
    const json = JSON.parse(text) as { error: { code: number; data?: { code?: string } } };
    assert.equal(json.error.code, -32003);
    assert.equal(json.error.data?.code, "BRIEFING_UPSTREAM_FAILED");
    assert.equal(failing.ledger.remaining, 2);
  } finally {
    failing.server.close();
  }

  const unconfigured = await startHarness({
    quota: 2,
    briefingError: () => new LlmNotConfiguredError(),
  });
  try {
    const res = await rpc(unconfigured, {
      jsonrpc: "2.0",
      id: 4,
      method: "generate_daily_briefing",
      params: {},
    });
    const json = (await res.json()) as { error: { code: number; data?: { code?: string } } };
    assert.equal(json.error.code, -32004);
    assert.equal(json.error.data?.code, "LLM_NOT_CONFIGURED");
    assert.equal(unconfigured.ledger.remaining, 2);
  } finally {
    unconfigured.server.close();
  }
});

test("MCP invalid protocol inputs map to JSON-RPC error codes", async () => {
  const harness = await startHarness();
  try {
    const unknown = await rpc(harness, { jsonrpc: "2.0", id: 9, method: "nope" });
    const unknownJson = (await unknown.json()) as { id: number; error: { code: number } };
    assert.equal(unknownJson.id, 9);
    assert.equal(unknownJson.error.code, -32601);

    const badJson = await rpc(harness, "{");
    assert.equal(badJson.status, 200);
    const badJsonBody = (await badJson.json()) as { id: null; error: { code: number } };
    assert.equal(badJsonBody.id, null);
    assert.equal(badJsonBody.error.code, -32700);

    const batch = await rpc(harness, [{ jsonrpc: "2.0", id: 1, method: "list_platforms" }]);
    const batchJson = (await batch.json()) as { error: { code: number } };
    assert.equal(batchJson.error.code, -32600);

    const invalid = await rpc(harness, { jsonrpc: "1.0", id: 2, method: "list_platforms" });
    const invalidJson = (await invalid.json()) as { error: { code: number } };
    assert.equal(invalidJson.error.code, -32600);
  } finally {
    harness.server.close();
  }
});
