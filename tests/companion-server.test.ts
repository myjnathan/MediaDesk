import assert from "node:assert/strict";
import type http from "node:http";
import test, { type TestContext } from "node:test";
import {
  PAIRING_TTL_MS,
  PairingService,
  createMediaDeskServer,
  type MediaDeskServerRuntime,
} from "../packages/server/src/index.ts";
import type { RemoteBriefing } from "../packages/core/src/contracts/remote-api.ts";

const NOW = Date.parse("2026-12-07T08:00:00.000Z");
const briefing: RemoteBriefing = {
  id: "brief_1",
  generatedAt: "2026-12-07T08:00:00.000Z",
  summary: "今日简报",
  model: "gpt-test",
  sourceCount: 1,
  status: "generated",
};

function fakeRuntime(): MediaDeskServerRuntime {
  return {
    listBriefings: async () => [briefing],
    latestBriefing: async () => briefing,
    listDrafts: async () => [],
    pushDraft: async (id: string) => {
      throw new Error(`unexpected push ${id}`);
    },
    rewriteDraft: async (id: string, instruction: string) => {
      throw new Error(`unexpected rewrite ${id}: ${instruction}`);
    },
    listSubagents: async () => [],
    startSubagent: async () => {
      throw new Error("unexpected subagent");
    },
    syncPlatforms: async (platforms?: string[]) => (platforms ?? []).map((platform) => ({ platform })),
  };
}

interface Harness {
  baseUrl: string;
  service: PairingService;
  advance: (ms: number) => void;
}

async function startCompanion(
  t: TestContext,
  options: { withService?: boolean } = {},
): Promise<Harness> {
  let current = NOW;
  const service = new PairingService({ now: () => new Date(current) });
  const server = createMediaDeskServer({
    runtime: fakeRuntime(),
    host: "127.0.0.1",
    pairing: options.withService === false ? { enabled: false } : { service },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    service,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

async function exchange(baseUrl: string, body: unknown): Promise<Response> {
  return fetch(`${baseUrl}/v1/pairing/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

async function startAndExchange(t: TestContext): Promise<{
  harness: Harness;
  token: string;
  code: string;
  deviceId: string;
}> {
  const harness = await startCompanion(t);
  const offer = harness.service.createOffer();
  const res = await exchange(harness.baseUrl, { token: offer.token, code: offer.code, deviceName: "iPhone" });
  assert.equal(res.status, 201);
  const body = (await res.json()) as {
    token: string;
    device: { id: string; name: string };
  };
  return { harness, token: body.token, code: offer.code, deviceId: body.device.id };
}

test("pairing exchange issues a 30-day bearer token that unlocks the API", async (t) => {
  const harness = await startCompanion(t);
  const offer = harness.service.createOffer();

  const denied = await fetch(`${harness.baseUrl}/v1/briefings`, { headers: bearer("md_bogus") });
  assert.equal(denied.status, 401);
  assert.equal(denied.headers.get("www-authenticate"), "Bearer");

  const res = await exchange(harness.baseUrl, {
    token: offer.token,
    code: offer.code,
    deviceName: "iPhone",
  });
  assert.equal(res.status, 201);
  const text = await res.text();
  assert.ok(!text.includes(offer.token));
  const body = JSON.parse(text) as {
    token: string;
    expiresAt: string;
    device: { id: string; name: string; maskedToken: string; revoked: boolean };
  };
  assert.ok(body.token.startsWith("md_"));
  assert.equal(body.device.name, "iPhone");
  assert.equal(body.device.revoked, false);
  assert.ok(!body.device.maskedToken.includes(body.token));
  assert.equal(Date.parse(body.expiresAt) - NOW, 30 * 24 * 60 * 60 * 1000);

  const authed = await fetch(`${harness.baseUrl}/v1/briefings`, { headers: bearer(body.token) });
  assert.equal(authed.status, 200);
  const listed = (await authed.json()) as { items: RemoteBriefing[] };
  assert.deepEqual(listed.items, [briefing]);
});

test("the same one-time offer cannot be replayed after exchange", async (t) => {
  const harness = await startCompanion(t);
  const offer = harness.service.createOffer();
  const first = await exchange(harness.baseUrl, { token: offer.token, code: offer.code });
  assert.equal(first.status, 201);

  // E2E check 1: replaying the exact QR token + code is rejected.
  const replay = await exchange(harness.baseUrl, { token: offer.token, code: offer.code });
  assert.equal(replay.status, 401);
  assert.equal(harness.service.listDevices().length, 1);
});

test("an offer that exceeds the 5-minute TTL is rejected", async (t) => {
  const harness = await startCompanion(t);
  const offer = harness.service.createOffer();
  harness.advance(PAIRING_TTL_MS - 1);
  harness.advance(1);
  const res = await exchange(harness.baseUrl, { token: offer.token, code: offer.code });
  assert.equal(res.status, 401);
  assert.equal(harness.service.listDevices().length, 0);
});

test("wrong codes burn the offer after five attempts", async (t) => {
  const harness = await startCompanion(t);
  const offer = harness.service.createOffer();
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await exchange(harness.baseUrl, { token: offer.token, code: "999999" });
    assert.equal(res.status, 401);
  }
  const correct = await exchange(harness.baseUrl, { token: offer.token, code: offer.code });
  assert.equal(correct.status, 401);
});

test("revoking a device makes its very next API call return 401", async (t) => {
  const { harness, token, deviceId } = await startAndExchange(t);

  const before = await fetch(`${harness.baseUrl}/v1/briefings`, { headers: bearer(token) });
  assert.equal(before.status, 200);

  assert.equal(harness.service.revokeDevice(deviceId), true);

  // E2E check 2: no grace period after revocation.
  const after = await fetch(`${harness.baseUrl}/v1/briefings`, { headers: bearer(token) });
  assert.equal(after.status, 401);
  const body = (await after.json()) as { error: string };
  assert.equal(body.error, "unauthorized");

  const drafts = await fetch(`${harness.baseUrl}/v1/drafts`, { headers: bearer(token) });
  assert.equal(drafts.status, 401);
});

test("exchange validates its body and never echoes secrets", async (t) => {
  const harness = await startCompanion(t);

  const badJson = await exchange(harness.baseUrl, "{");
  assert.equal(badJson.status, 400);
  assert.equal(((await badJson.json()) as { error: string }).error, "invalid_json");

  const missing = await exchange(harness.baseUrl, { token: "only" });
  assert.equal(missing.status, 400);
  assert.equal(((await missing.json()) as { error: string }).error, "invalid_request");

  const wrongType = await exchange(harness.baseUrl, { token: 5, code: true });
  assert.equal(wrongType.status, 400);

  const notPost = await fetch(`${harness.baseUrl}/v1/pairing/exchange`);
  assert.equal(notPost.status, 405);

  const secretish = "sentinel-token-should-not-leak";
  const wrongService = await exchange(harness.baseUrl, { token: secretish, code: "000000" });
  assert.equal(wrongService.status, 401);
  assert.ok(!(await wrongService.text()).includes(secretish));
});

test("exchange is absent when the companion runs without a pairing service", async (t) => {
  const harness = await startCompanion(t, { withService: false });
  const res = await exchange(harness.baseUrl, { token: "t", code: "000000" });
  assert.equal(res.status, 404);
  assert.equal(((await res.json()) as { error: string }).error, "not_found");

  const health = await fetch(`${harness.baseUrl}/health`);
  const healthBody = (await health.json()) as { mode: string };
  assert.equal(healthBody.mode, "local");
});

test("health reports paired mode while a service is configured", async (t) => {
  const harness = await startCompanion(t);
  const health = await fetch(`${harness.baseUrl}/health`);
  assert.equal(health.status, 200);
  assert.equal(((await health.json()) as { mode: string }).mode, "paired");
});

test("a revoked device stays revoked across service reload from persisted records", async (t) => {
  const { harness, token, deviceId } = await startAndExchange(t);
  harness.service.revokeDevice(deviceId);

  const reloaded = new PairingService({
    now: () => new Date(NOW),
    initialDevices: harness.service.exportDevices(),
  });
  assert.equal(reloaded.authenticate(token), null);
  assert.equal(reloaded.listDevices()[0]!.revoked, true);

  const server = createMediaDeskServer({
    runtime: fakeRuntime(),
    host: "127.0.0.1",
    pairing: { service: reloaded },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const res = await fetch(`http://127.0.0.1:${address.port}/v1/briefings`, { headers: bearer(token) });
  assert.equal(res.status, 401);
});
