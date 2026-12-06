import assert from "node:assert/strict";
import type http from "node:http";
import test from "node:test";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";
import { ApiKeyStore, createLocalApiServer } from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaExceededError, QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import { signLicense, verifyLicense } from "../apps/license-server/src/server.ts";

async function startTestServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}

test("supports all 8 expected creator platforms and masks vault secrets", () => {
  const ids = SUPPORTED_PLATFORMS.map((p) => p.id);
  assert.deepEqual(ids, [
    "douyin",
    "xiaohongshu",
    "wechat-mp",
    "wechat-channels",
    "woshipm",
    "sspai",
    "uisdc",
    "x",
  ]);
  const vault = new LocalCredentialVault("test-passphrase");
  const preview = vault.setSecret("douyin:cookie", "sessionid=secret-value-123");
  assert.equal(preview.prefix, "sess****");
  assert.equal(vault.getSecret("douyin:cookie"), "sessionid=secret-value-123");
});

test("enforces API key auth, isolates upstream failures, and keeps BYOK briefings free", async () => {
  const ledger = new QuotaLedger("pro", 1);
  const keyStore = new ApiKeyStore();
  const { plainKey, record } = keyStore.issue();
  let shouldFailBriefing = false;

  const server = createLocalApiServer(
    {
      ledger,
      getSnapshots: async () => [
        {
          platform: "xiaohongshu",
          accountName: "nathan",
          followers: 1200,
          viewsLast7d: 8500,
          syncedAt: "2026-12-05T00:00:00Z",
        },
      ],
      generateBriefing: async () => {
        if (shouldFailBriefing) throw new Error("LLM timeout");
        return "AI daily summary ok";
      },
    },
    keyStore,
  );

  const baseUrl = await startTestServer(server);
  try {
    // 1. Unauthorized without API key
    const unauth = await fetch(`${baseUrl}/v1/accounts/metrics`);
    assert.equal(unauth.status, 401);

    // 2. Authorized metrics query
    const metricsRes = await fetch(`${baseUrl}/v1/accounts/metrics?platforms=xiaohongshu`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    });
    assert.equal(metricsRes.status, 200);
    const metricsJson = (await metricsRes.json()) as { items: Array<{ platform: string }> };
    assert.equal(metricsJson.items[0]?.platform, "xiaohongshu");

    // 3. Upstream failure surfaces 502 without spending quota
    shouldFailBriefing = true;
    const failRes = await fetch(`${baseUrl}/v1/briefings/daily`, {
      method: "POST",
      headers: { Authorization: `Bearer ${plainKey}` },
    });
    assert.equal(failRes.status, 502);
    const failJson = (await failRes.json()) as { error: string; remainingQuota: number };
    assert.equal(failJson.error, "BRIEFING_UPSTREAM_FAILED");
    assert.equal(ledger.remaining, 1);

    // 4. BYOK briefings are free and never plan-gated: concurrent requests all succeed
    shouldFailBriefing = false;
    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/v1/briefings/daily`, {
        method: "POST",
        headers: { Authorization: `Bearer ${plainKey}`, "x-request-id": "req-1" },
      }),
      fetch(`${baseUrl}/v1/briefings/daily`, {
        method: "POST",
        headers: { Authorization: `Bearer ${plainKey}`, "x-request-id": "req-2" },
      }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 200]);
    assert.equal(ledger.remaining, 1);

    // 5. Revoked API key is rejected immediately
    assert.equal(keyStore.revokeById(record.id), true);
    const revokedRes = await fetch(`${baseUrl}/v1/accounts/metrics`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    });
    assert.equal(revokedRes.status, 401);
  } finally {
    server.close();
  }
});

test("license signing and free-tier quota guard work deterministically", () => {
  const token = signLicense(
    { userId: "u-1", tier: "pro", monthlyQuota: 500, expiresAt: "2027-01-01T00:00:00Z" },
    "dev-hmac-secret",
  );
  const claims = verifyLicense(token, "dev-hmac-secret", new Date("2026-12-05T00:00:00Z"));
  assert.equal(claims?.tier, "pro");
  assert.equal(verifyLicense(`${token}tampered`, "dev-hmac-secret"), null);

  const freeLedger = new QuotaLedger("free", 0);
  assert.throws(() => freeLedger.reserve("req-free"), QuotaExceededError);
});
