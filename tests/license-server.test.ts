import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import test from "node:test";
import {
  createLicenseServer,
  signLicense,
  verifyLicense,
  type LicenseClaims,
} from "../apps/license-server/src/server.ts";

const LICENSE_SECRET = "license-secret-unit-test";
const ISSUE_SECRET = "issue-secret-unit-test";
const PAYMENT_SECRET = "payment-secret-unit-test";
const FIXED_NOW = new Date("2026-12-06T12:00:00Z");
const FUTURE = "2027-01-01T00:00:00Z";
const PAST = "2026-12-05T00:00:00Z";

async function startTestServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}

function buildServer(): http.Server {
  return createLicenseServer({
    licenseSecret: LICENSE_SECRET,
    issueSecret: ISSUE_SECRET,
    paymentWebhookSecret: PAYMENT_SECRET,
    now: () => FIXED_NOW,
  });
}

async function postJson(
  baseUrl: string,
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function assertNoSecrets(text: string): void {
  assert.ok(!text.includes(LICENSE_SECRET));
  assert.ok(!text.includes(ISSUE_SECRET));
  assert.ok(!text.includes(PAYMENT_SECRET));
}

function signPayment(rawBody: string): string {
  return `sha256=${crypto.createHmac("sha256", PAYMENT_SECRET).update(rawBody).digest("hex")}`;
}

test("license issue requires the admin bearer and validates claims", async () => {
  const server = buildServer();
  const baseUrl = await startTestServer(server);
  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });

    const unauth = await postJson(baseUrl, "/v1/licenses/issue", {});
    assert.equal(unauth.status, 401);
    assertNoSecrets(await unauth.text());

    const wrongAuth = await postJson(baseUrl, "/v1/licenses/issue", {}, {
      Authorization: "Bearer wrong-secret",
    });
    assert.equal(wrongAuth.status, 401);
    assertNoSecrets(await wrongAuth.text());

    const validBody = {
      userId: "u-1",
      tier: "pro",
      monthlyQuota: 500,
      expiresAt: FUTURE,
      orderId: "ord-1",
    };
    const issued = await postJson(baseUrl, "/v1/licenses/issue", validBody, {
      Authorization: `Bearer ${ISSUE_SECRET}`,
    });
    assert.equal(issued.status, 201);
    const issuedText = await issued.text();
    assertNoSecrets(issuedText);
    const issuedJson = JSON.parse(issuedText) as { token: string; claims: LicenseClaims };
    assert.deepEqual(issuedJson.claims, {
      userId: "u-1",
      tier: "pro",
      monthlyQuota: 500,
      expiresAt: FUTURE,
    });
    assert.deepEqual(verifyLicense(issuedJson.token, LICENSE_SECRET, FIXED_NOW), issuedJson.claims);

    const invalidBodies = [
      {},
      { userId: "", tier: "pro", monthlyQuota: 500, expiresAt: FUTURE },
      { userId: "u-1", tier: "gold", monthlyQuota: 500, expiresAt: FUTURE },
      { userId: "u-1", tier: "pro", monthlyQuota: -1, expiresAt: FUTURE },
      { userId: "u-1", tier: "pro", monthlyQuota: 1.5, expiresAt: FUTURE },
      { userId: "u-1", tier: "pro", monthlyQuota: 500, expiresAt: PAST },
      { userId: "u-1", tier: "pro", monthlyQuota: 500, expiresAt: "not-a-date" },
    ];
    for (const body of invalidBodies) {
      const res = await postJson(baseUrl, "/v1/licenses/issue", body, {
        Authorization: `Bearer ${ISSUE_SECRET}`,
      });
      assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
      assertNoSecrets(await res.text());
    }
  } finally {
    server.close();
  }
});

test("license verify accepts genuine tokens and rejects tampered, expired, and malformed input", async () => {
  const server = buildServer();
  const baseUrl = await startTestServer(server);
  try {
    const claims: LicenseClaims = {
      userId: "u-2",
      tier: "pro",
      monthlyQuota: 100,
      expiresAt: FUTURE,
    };
    const token = signLicense(claims, LICENSE_SECRET);

    const okRes = await postJson(baseUrl, "/v1/licenses/verify", { token });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { valid: true, claims });

    const tampered = await postJson(baseUrl, "/v1/licenses/verify", { token: `${token}x` });
    assert.equal(tampered.status, 401);
    assert.deepEqual(await tampered.json(), { valid: false });

    const expiredToken = signLicense({ ...claims, expiresAt: PAST }, LICENSE_SECRET);
    const expired = await postJson(baseUrl, "/v1/licenses/verify", { token: expiredToken });
    assert.equal(expired.status, 401);
    assert.deepEqual(await expired.json(), { valid: false });

    const missing = await postJson(baseUrl, "/v1/licenses/verify", {});
    assert.equal(missing.status, 401);
    assert.deepEqual(await missing.json(), { valid: false });

    const badJson = await postJson(baseUrl, "/v1/licenses/verify", "{");
    assert.equal(badJson.status, 400);
    assertNoSecrets(await badJson.text());
  } finally {
    server.close();
  }
});

test("payment webhook activates once per eventId with idempotent duplicates and conflicts", async () => {
  const server = buildServer();
  const baseUrl = await startTestServer(server);
  const paymentPath = "/v1/webhooks/payment";
  try {
    const payload = {
      eventId: "evt-1",
      orderId: "ord-1",
      userId: "u-1",
      tier: "pro" as const,
      monthlyQuota: 500,
      expiresAt: FUTURE,
      status: "paid",
    };
    const rawBody = JSON.stringify(payload);

    const badSignature = await postJson(baseUrl, paymentPath, payload, {
      "X-Payment-Signature": `sha256=${"0".repeat(64)}`,
    });
    assert.equal(badSignature.status, 401);
    assertNoSecrets(await badSignature.text());

    const missingSignature = await postJson(baseUrl, paymentPath, payload);
    assert.equal(missingSignature.status, 401);

    const first = await postJson(baseUrl, paymentPath, payload, {
      "X-Payment-Signature": signPayment(rawBody),
    });
    assert.equal(first.status, 201);
    const firstText = await first.text();
    assertNoSecrets(firstText);
    const firstJson = JSON.parse(firstText) as {
      status: string;
      activation: {
        eventId: string;
        orderId: string;
        userId: string;
        token: string;
        claims: LicenseClaims;
        activatedAt: string;
      };
    };
    assert.equal(firstJson.status, "activated");
    assert.equal(firstJson.activation.eventId, "evt-1");
    assert.equal(firstJson.activation.orderId, "ord-1");
    assert.equal(firstJson.activation.userId, "u-1");
    assert.equal(firstJson.activation.activatedAt, FIXED_NOW.toISOString());
    assert.deepEqual(firstJson.activation.claims, {
      userId: "u-1",
      tier: "pro",
      monthlyQuota: 500,
      expiresAt: FUTURE,
    });
    assert.deepEqual(
      verifyLicense(firstJson.activation.token, LICENSE_SECRET, FIXED_NOW),
      firstJson.activation.claims,
    );

    // Same eventId, same content in a different key order => duplicate with the same token.
    const reordered = {
      status: "paid",
      expiresAt: FUTURE,
      monthlyQuota: 500,
      tier: "pro",
      userId: "u-1",
      orderId: "ord-1",
      eventId: "evt-1",
    };
    const duplicate = await postJson(baseUrl, paymentPath, reordered, {
      "X-Payment-Signature": signPayment(JSON.stringify(reordered)),
    });
    assert.equal(duplicate.status, 200);
    const duplicateJson = (await duplicate.json()) as {
      status: string;
      activation: { token: string };
    };
    assert.equal(duplicateJson.status, "duplicate");
    assert.equal(duplicateJson.activation.token, firstJson.activation.token);

    // Same eventId, different content => conflict.
    const conflicting = { ...payload, monthlyQuota: 600 };
    const conflict = await postJson(baseUrl, paymentPath, conflicting, {
      "X-Payment-Signature": signPayment(JSON.stringify(conflicting)),
    });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: "IDEMPOTENCY_CONFLICT" });

    // Non-paid status is acknowledged but never issues a license.
    const pending = { ...payload, eventId: "evt-2", status: "pending" };
    const ignored = await postJson(baseUrl, paymentPath, pending, {
      "X-Payment-Signature": signPayment(JSON.stringify(pending)),
    });
    assert.equal(ignored.status, 202);
    const ignoredText = await ignored.text();
    assertNoSecrets(ignoredText);
    const ignoredJson = JSON.parse(ignoredText) as Record<string, unknown>;
    assert.equal(ignoredJson.status, "ignored");
    assert.equal(ignoredJson.token, undefined);

    // Invalid fields with a valid signature are rejected.
    const invalid = { ...payload, eventId: "evt-3", userId: "" };
    const invalidRes = await postJson(baseUrl, paymentPath, invalid, {
      "X-Payment-Signature": signPayment(JSON.stringify(invalid)),
    });
    assert.equal(invalidRes.status, 400);
    assertNoSecrets(await invalidRes.text());
  } finally {
    server.close();
  }
});
