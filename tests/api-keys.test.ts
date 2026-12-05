import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import test from "node:test";
import { ApiKeyStore, createLocalApiServer } from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";

async function startTestServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}

function buildServer(keyStore: ApiKeyStore, ledger = new QuotaLedger("pro", 5)): http.Server {
  return createLocalApiServer(
    {
      ledger,
      getSnapshots: async () => [],
      generateBriefing: async () => "brief",
    },
    keyStore,
  );
}

interface KeyCreated {
  id: string;
  prefix: string;
  masked: string;
  plainKey: string;
}

test("API key bootstrap, lifecycle, masking, and revocation", async () => {
  const keyStore = new ApiKeyStore();
  const server = buildServer(keyStore);
  const baseUrl = await startTestServer(server);
  try {
    // Bootstrap: no active keys means an unauthenticated POST may create the first key.
    const bootstrap = await fetch(`${baseUrl}/v1/api-keys`, { method: "POST" });
    assert.equal(bootstrap.status, 201);
    const first = (await bootstrap.json()) as KeyCreated;
    assert.match(first.id, /^[0-9a-f-]{36}$/);
    assert.match(first.plainKey, /^ch_test_[0-9a-f]{32}$/);
    assert.equal(first.prefix, first.plainKey.slice(0, 12));
    assert.equal(first.masked, `${first.prefix}****`);

    // The record stores only the SHA-256 of the plaintext key.
    const stored = keyStore.verify(first.plainKey);
    assert.ok(stored);
    assert.equal(stored?.sha256, crypto.createHash("sha256").update(first.plainKey).digest("hex"));
    assert.ok(!Number.isNaN(Date.parse(String(stored?.createdAt))));

    // GET is authenticated and returns masked metadata only.
    const listRes = await fetch(`${baseUrl}/v1/api-keys`, {
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(listRes.status, 200);
    const listText = await listRes.text();
    const list = JSON.parse(listText) as { items: Array<Record<string, unknown>> };
    assert.equal(list.items.length, 1);
    assert.deepEqual(Object.keys(list.items[0]!).sort(), [
      "createdAt",
      "id",
      "masked",
      "prefix",
      "revoked",
    ]);
    assert.ok(!listText.includes(first.plainKey));
    assert.ok(!listText.includes(stored!.sha256));

    // With an active key, creating another one without a Bearer token is rejected.
    const unauthCreate = await fetch(`${baseUrl}/v1/api-keys`, { method: "POST" });
    assert.equal(unauthCreate.status, 401);

    // Authenticated creation of a second key works.
    const createSecond = await fetch(`${baseUrl}/v1/api-keys`, {
      method: "POST",
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(createSecond.status, 201);
    const second = (await createSecond.json()) as KeyCreated;

    // DELETE is idempotent for a known id and 404 for an unknown one.
    const del = await fetch(`${baseUrl}/v1/api-keys/${second.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(del.status, 204);
    const delAgain = await fetch(`${baseUrl}/v1/api-keys/${second.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(delAgain.status, 204);
    const delMissing = await fetch(`${baseUrl}/v1/api-keys/does-not-exist`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(delMissing.status, 404);

    // A revoked key is rejected immediately.
    const revokedUse = await fetch(`${baseUrl}/v1/api-keys`, {
      headers: { Authorization: `Bearer ${second.plainKey}` },
    });
    assert.equal(revokedUse.status, 401);

    // Revoking the last key re-enables bootstrap recovery.
    const delFirst = await fetch(`${baseUrl}/v1/api-keys/${first.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${first.plainKey}` },
    });
    assert.equal(delFirst.status, 204);
    assert.equal(keyStore.hasActiveKeys(), false);
    const recovered = await fetch(`${baseUrl}/v1/api-keys`, { method: "POST" });
    assert.equal(recovered.status, 201);
  } finally {
    server.close();
  }
});

test("API key endpoints reject malformed JSON and oversized bodies", async () => {
  const keyStore = new ApiKeyStore();
  const server = buildServer(keyStore);
  const baseUrl = await startTestServer(server);
  try {
    const malformed = await fetch(`${baseUrl}/v1/api-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: "INVALID_BODY" });

    const oversized = await fetch(`${baseUrl}/v1/api-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "x".repeat(70 * 1024),
    });
    assert.equal(oversized.status, 413);
    assert.deepEqual(await oversized.json(), { error: "BODY_TOO_LARGE" });

    // A well-formed object body is accepted (fields are ignored).
    const ok = await fetch(`${baseUrl}/v1/api-keys`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label: "laptop" }),
    });
    assert.equal(ok.status, 201);
  } finally {
    server.close();
  }
});

test("ApiKeyStore never exposes plaintext or hashes through listMasked", () => {
  const keyStore = new ApiKeyStore();
  assert.equal(keyStore.hasActiveKeys(), false);
  const { plainKey, record } = keyStore.issue();
  assert.equal(keyStore.hasActiveKeys(), true);
  assert.equal(record.revoked, false);
  const serialized = JSON.stringify(keyStore.listMasked());
  assert.ok(!serialized.includes(plainKey));
  assert.ok(!serialized.includes(record.sha256));
  assert.ok(!serialized.includes("sha256"));
  assert.equal(keyStore.revokeById(record.id), true);
  assert.equal(keyStore.hasActiveKeys(), false);
  assert.equal(keyStore.verify(plainKey), null);
});
