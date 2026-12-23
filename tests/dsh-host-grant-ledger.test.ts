import test from "node:test";
import assert from "node:assert/strict";
import { HostGrantLedger } from "../packages/core/src/agent-host/grant-ledger.ts";

const digest = "a".repeat(64);
const base = {
  accountId: "acct_a",
  turnId: "turn_original_user_1",
  action: "delegate.pause" as const,
  targetId: "delegate_1",
  parameterDigest: digest,
  expiresAt: 10_000,
};
const request = {
  accountId: "acct_a",
  action: "delegate.pause" as const,
  targetId: "delegate_1",
  parameterDigest: digest,
};

test("exact host grant authorizes once and replay is denied", () => {
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => "grant_1" });
  const grant = ledger.issue(base);
  assert.equal(grant.grantId, "grant_1");
  assert.equal(grant.consumedAt, null);
  assert.deepEqual(ledger.consume(request, 2_000), { authorized: true, grantId: "grant_1" });
  assert.deepEqual(ledger.consume(request, 2_001), {
    authorized: false,
    reason: "HOST_GRANT_ALREADY_CONSUMED",
  });
  assert.equal(ledger.pendingCount("acct_a"), 0);
});

test("wrong account, action, target or parameter digest cannot consume a valid grant", () => {
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => "grant_2" });
  ledger.issue(base);
  for (const altered of [
    { ...request, accountId: "acct_b" },
    { ...request, action: "delegate.revoke" as const },
    { ...request, targetId: "delegate_2" },
    { ...request, parameterDigest: "b".repeat(64) },
  ]) {
    assert.deepEqual(ledger.consume(altered, 2_000), {
      authorized: false,
      reason: "HOST_CONFIRMATION_REQUIRED",
    });
  }
  assert.equal(ledger.pendingCount("acct_a"), 1, "failed guesses leave the valid grant untouched");
  assert.equal(ledger.consume(request, 2_000).authorized, true);
});

test("expired grants fail closed at and after expiry", () => {
  let id = 0;
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => `expiry_${++id}` });
  ledger.issue(base);
  assert.deepEqual(ledger.consume(request, 9_999).authorized, true);
  ledger.issue({ ...base, expiresAt: 10_000 });
  assert.deepEqual(ledger.consume(request, 10_000), {
    authorized: false,
    reason: "HOST_CONFIRMATION_REQUIRED",
  });
  assert.equal(ledger.pendingCount("acct_a"), 0);
});

test("issuance rejects invalid credentials, unsupported actions, overlong lifetime and duplicate ids", () => {
  let id = 0;
  const ledger = new HostGrantLedger({ now: () => 1_000, maxTtlMs: 5_000, idFactory: () => `g${++id}` });
  for (const invalid of [
    { ...base, accountId: "" },
    { ...base, turnId: " " },
    { ...base, targetId: "" },
    { ...base, parameterDigest: "not-a-sha256" },
    { ...base, expiresAt: 1_000 },
    { ...base, expiresAt: 6_001 },
    { ...base, action: "shell.exec" },
  ]) {
    assert.throws(() => ledger.issue(invalid as typeof base));
  }
  const duplicate = new HostGrantLedger({ now: () => 1_000, idFactory: () => "same" });
  duplicate.issue(base);
  assert.throws(() => duplicate.issue({ ...base, targetId: "delegate_2" }));
  assert.equal(duplicate.pendingCount("acct_a"), 1);
});

test("account switch revokes only that account and revokeAll invalidates every pending grant", () => {
  let id = 0;
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => `g${++id}` });
  ledger.issue(base);
  ledger.issue({ ...base, accountId: "acct_b" });
  assert.equal(ledger.revokeAccount("acct_a"), 1);
  assert.equal(ledger.consume(request, 2_000).authorized, false);
  assert.equal(ledger.consume({ ...request, accountId: "acct_b" }, 2_000).authorized, true);
  ledger.issue({ ...base, accountId: "acct_c" });
  ledger.issue({ ...base, accountId: "acct_d" });
  assert.equal(ledger.revokeAll(), 2);
  assert.equal(ledger.pendingCount(), 0);
});

test("two immediate attempts on one grant produce one authorization, including concurrent calls", async () => {
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => "single" });
  ledger.issue(base);
  const results = await Promise.all([
    Promise.resolve().then(() => ledger.consume(request, 1_500)),
    Promise.resolve().then(() => ledger.consume(request, 1_500)),
  ]);
  assert.equal(results.filter((entry) => entry.authorized).length, 1);
  assert.deepEqual(results.filter((entry) => !entry.authorized)[0], {
    authorized: false,
    reason: "HOST_GRANT_ALREADY_CONSUMED",
  });
});

test("different exact actions and targets remain distinct grants", () => {
  let id = 0;
  const ledger = new HostGrantLedger({ now: () => 1_000, idFactory: () => `distinct_${++id}` });
  ledger.issue(base);
  ledger.issue({ ...base, action: "delegate.resume" });
  assert.equal(ledger.consume({ ...request, action: "delegate.resume" }, 2_000).authorized, true);
  assert.equal(ledger.consume(request, 2_000).authorized, true);
  assert.equal(ledger.pendingCount(), 0);
});
