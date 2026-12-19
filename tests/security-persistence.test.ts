import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ApiKeyStore, API_KEYS_STORAGE_KEY, LIVE_API_KEY_PREFIX } from "../apps/desktop/src/api-server/api-key-store.ts";
import { QuotaLedger, QUOTA_LEDGER_STORAGE_KEY } from "../apps/desktop/src/billing/quota-ledger.ts";
import { BriefingEngine } from "../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../apps/desktop/src/core/snapshot-store.ts";
import { createPersistentBillingStores } from "../apps/desktop/src/main/billing-hydration.ts";
import { launchDesktopApp } from "../apps/desktop/src/main/electron-shell.ts";
import { createBillingHandlers, ACTIVE_LICENSE_STORAGE_KEY } from "../apps/desktop/src/main/handlers-billing.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import {
  attachWebContentsSecurityGuards,
  validateIpcSender,
} from "../apps/desktop/src/main/ipc-sender-guard.ts";
import {
  resolveVaultPassphrase,
  resolveVaultPassphraseAsync,
  VAULT_PASSPHRASE_FILE,
  type SafeStorageLike,
} from "../apps/desktop/src/main/vault-bootstrap.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";
import {
  createLicenseServer,
  verifyLicense,
  type LicenseClaims,
} from "../apps/license-server/src/server.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import {
  LEGACY_KDF_SALT,
  LocalCredentialVault,
  VAULT_STORAGE_KEY,
} from "../packages/core/src/vault/credential-vault.ts";
import {
  KeychainError,
  writeGenericPassword,
  type KeychainExecFile,
} from "../packages/core/src/vault/macos-keychain.ts";
import { expectOk, makeHarness } from "./helpers/ipc-base-harness.ts";

function tempDir(label: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `mediadesk-${label}-`));
}

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (value) => value.toString("utf8").replace(/^enc:/, ""),
  };
}

async function startTestServer(server: http.Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return `http://127.0.0.1:${addr.port}`;
}

function billingDeps(
  storage: SqliteStorageDriver,
  ledger: QuotaLedger,
  apiKeyStore: ApiKeyStore,
  claims: LicenseClaims,
): DesktopIpcDependencies {
  return {
    vault: new LocalCredentialVault("billing-passphrase"),
    snapshotStore: new SnapshotStore({ filePath: path.join(tempDir("snap"), "snapshots.json") }),
    briefingEngine: new BriefingEngine({ complete: async () => "ok" }),
    ledger,
    apiKeyStore,
    storage,
    now: () => new Date("2026-12-06T12:00:00Z"),
    verifyLicenseToken: (token) => (token === "valid-token" ? claims : null),
  };
}

test("QuotaLedger persists reserve/commit/rollback/setPlan through SQLite", async () => {
  const storage = new SqliteStorageDriver({ rootDir: tempDir("quota") });
  try {
    const ledger = new QuotaLedger("free", 10, { storage });
    ledger.setPlan("pro", 10);
    ledger.reserve("req-1", 2);
    ledger.commit("req-1");
    ledger.reserve("req-2", 3);
    ledger.rollback("req-2");
    await ledger.flush();

    const raw = storage.readJsonSync<unknown>(QUOTA_LEDGER_STORAGE_KEY);
    const reloaded = new QuotaLedger("free", 0);
    assert.equal(reloaded.loadSnapshot(raw), true);
    assert.equal(reloaded.tier, "pro");
    assert.equal(reloaded.remaining, 8);
    assert.equal(reloaded.getReservationState("req-1"), "committed");
    assert.equal(reloaded.getReservationState("req-2"), "rolled_back");
    assert.equal(
      reloaded.loadSnapshot({ version: 1, tier: "pro", remaining: -5, records: [] }),
      false,
    );
    assert.equal(reloaded.remaining, 8);
  } finally {
    storage.close();
  }
});

test("ApiKeyStore persists md_live_ keys and survives reload", async () => {
  const storage = new SqliteStorageDriver({ rootDir: tempDir("apikeys") });
  try {
    const store = new ApiKeyStore({ storage, keyPrefix: LIVE_API_KEY_PREFIX });
    const { plainKey, record } = store.issue();
    assert.match(plainKey, /^md_live_[0-9a-f]{32}$/);
    const sha256 = crypto.createHash("sha256").update(plainKey).digest("hex");
    await store.flush();
    const raw = storage.readTextSync(API_KEYS_STORAGE_KEY) ?? "";
    assert.ok(!raw.includes(plainKey));

    const reloaded = new ApiKeyStore({ storage, keyPrefix: LIVE_API_KEY_PREFIX });
    assert.equal(reloaded.loadSnapshot(storage.readJsonSync(API_KEYS_STORAGE_KEY)), true);
    assert.ok(reloaded.verify(plainKey));
    assert.equal(reloaded.revokeById(record.id), true);
    await reloaded.flush();

    const again = new ApiKeyStore({ storage, keyPrefix: LIVE_API_KEY_PREFIX });
    assert.equal(again.loadSnapshot(storage.readJsonSync(API_KEYS_STORAGE_KEY)), true);
    assert.equal(again.verify(plainKey), null);
    const masked = JSON.stringify(again.listMasked());
    assert.ok(!masked.includes(plainKey));
    assert.ok(!masked.includes(sha256));
  } finally {
    storage.close();
  }
});

test("billing:activate persists the license and survives recreated handlers", async () => {
  const storage = new SqliteStorageDriver({ rootDir: tempDir("license-handlers") });
  const claims: LicenseClaims = {
    userId: "user-1",
    tier: "pro",
    monthlyQuota: 42,
    expiresAt: "2027-01-01T00:00:00.000Z",
  };
  try {
    const first = createPersistentBillingStores(storage, "free", 3);
    const handlers = createBillingHandlers(
      billingDeps(storage, first.ledger, first.apiKeyStore, claims),
    );
    const before = expectOk<{ tier: string; license: unknown }>(
      await handlers["billing:status"]!(undefined),
    );
    assert.equal(before.tier, "free");
    assert.equal(before.license, null);

    const activated = expectOk<{ remaining: number; license: LicenseClaims }>(
      await handlers["billing:activate"]!({ token: "valid-token" }),
    );
    assert.equal(activated.remaining, 42);
    assert.deepEqual(activated.license, claims);
    assert.deepEqual(storage.readJsonSync(ACTIVE_LICENSE_STORAGE_KEY), claims);

    const second = createPersistentBillingStores(storage, "free", 3);
    const recreated = createBillingHandlers(
      billingDeps(storage, second.ledger, second.apiKeyStore, claims),
    );
    const after = expectOk<{ tier: string; remaining: number; license: LicenseClaims }>(
      await recreated["billing:status"]!(undefined),
    );
    assert.equal(after.tier, "pro");
    assert.equal(after.remaining, 42);
    assert.deepEqual(after.license, claims);
  } finally {
    storage.close();
  }
});

test("verifyLicense returns null for a signed payload that is not JSON", () => {
  const secret = "unit-license-secret";
  const payload = Buffer.from("not-json", "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  assert.equal(verifyLicense(`${payload}.${sig}`, secret, new Date("2026-12-06T12:00:00Z")), null);
});

test("license server persists payment activations across a restart", async () => {
  const storeFilePath = path.join(tempDir("license-store"), "activations.json");
  const now = () => new Date("2026-12-06T12:00:00Z");
  const options = {
    licenseSecret: "license-secret",
    issueSecret: "issue-secret",
    paymentWebhookSecret: "payment-secret",
    now,
    storeFilePath,
  };
  const payload = {
    eventId: "evt-1",
    orderId: "ord-1",
    userId: "u-1",
    tier: "pro",
    monthlyQuota: 500,
    expiresAt: "2027-01-01T00:00:00Z",
    status: "paid",
  };
  const sign = (raw: string): string =>
    `sha256=${crypto.createHmac("sha256", "payment-secret").update(raw).digest("hex")}`;
  const post = async (baseUrl: string, body: unknown): Promise<Response> => {
    const raw = JSON.stringify(body);
    return fetch(`${baseUrl}/v1/webhooks/payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Payment-Signature": sign(raw) },
      body: raw,
    });
  };

  const firstServer = createLicenseServer(options);
  const firstBase = await startTestServer(firstServer);
  try {
    const first = await post(firstBase, payload);
    assert.equal(first.status, 201);
    assert.ok(fs.existsSync(storeFilePath));
  } finally {
    firstServer.close();
  }

  const secondServer = createLicenseServer(options);
  const secondBase = await startTestServer(secondServer);
  try {
    const duplicate = await post(secondBase, payload);
    assert.equal(duplicate.status, 200);
    assert.equal(((await duplicate.json()) as { status: string }).status, "duplicate");

    const conflict = await post(secondBase, { ...payload, monthlyQuota: 600 });
    assert.equal(conflict.status, 409);
    assert.deepEqual(await conflict.json(), { error: "IDEMPOTENCY_CONFLICT" });
  } finally {
    secondServer.close();
  }
});

test("IPC sender validation rejects untrusted frames and navigation", async () => {
  const mainFrame = { url: "file:///app/renderer/index.html" };
  assert.equal(validateIpcSender({ senderFrame: { url: "https://evil.example" } }, mainFrame), false);
  assert.equal(validateIpcSender({ senderFrame: { url: "file:///app/renderer/index.html" } }, mainFrame), false);
  assert.equal(validateIpcSender({ senderFrame: null }, mainFrame), false);
  assert.equal(validateIpcSender({ senderFrame: mainFrame }, mainFrame), true);
  assert.equal(validateIpcSender(null, undefined), true);
  assert.equal(validateIpcSender(null, mainFrame), false);

  let prevented = 0;
  let navigate: ((event: { preventDefault?: () => void }, url?: string) => void) | undefined;
  let openHandler: ((details: { url: string }) => { action: "deny" }) | undefined;
  attachWebContentsSecurityGuards({
    on: (name, listener) => {
      if (name === "will-navigate") navigate = listener;
    },
    setWindowOpenHandler: (handler) => {
      openHandler = handler;
    },
  });
  navigate?.({ preventDefault: () => { prevented += 1; } }, "https://evil.example");
  assert.equal(prevented, 1);
  navigate?.({ preventDefault: () => { prevented += 1; } }, "file:///app/renderer/index.html");
  assert.equal(prevented, 1);
  assert.deepEqual(openHandler?.({ url: "https://evil.example" }), { action: "deny" });

  const harness = await makeHarness({ quota: 5 });
  const handles = new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>();
  class FakeWindow {
    readonly webContents = {
      mainFrame,
      send: () => undefined,
      isDestroyed: () => false,
    };
    async loadFile(): Promise<void> {
      return undefined;
    }
  }
  const fakeModule = {
    app: { whenReady: async () => undefined, on: () => undefined, quit: () => undefined },
    BrowserWindow: FakeWindow,
    ipcMain: {
      handle: (channel: string, handler: (event: unknown, payload: unknown) => Promise<unknown>) => {
        handles.set(channel, handler);
      },
    },
  };
  const launched = await launchDesktopApp({
    deps: harness.deps,
    importElectron: async () => fakeModule,
    preloadPath: "/secure/preload.cjs",
    rendererPath: "/app/renderer/index.html",
    window: { width: 1200, height: 800, show: false },
  });
  assert.deepEqual(launched, { started: true });

  const handler = handles.get("platforms:list");
  assert.ok(handler);
  const denied = (await handler(
    { senderFrame: { url: "https://evil.example" } },
    undefined,
  )) as IpcResult<unknown>;
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.equal(denied.error.code, "UNAUTHORIZED_SENDER");

  const allowed = (await handler({ senderFrame: mainFrame }, undefined)) as IpcResult<unknown>;
  assert.equal(allowed.ok, true);
});

test("vault uses a per-instance random salt and reads legacy snapshots", async () => {
  const firstDriver = new MemoryStorageDriver();
  const secondDriver = new MemoryStorageDriver();
  const first = new LocalCredentialVault("same-passphrase", { driver: firstDriver });
  const second = new LocalCredentialVault("same-passphrase", { driver: secondDriver });
  assert.match(first.kdfSalt, /^[0-9a-f]{32}$/);
  assert.notEqual(first.kdfSalt, second.kdfSalt);

  first.setSecret("douyin:cookie", "session-cookie");
  await first.flush();
  const reopened = await LocalCredentialVault.open("same-passphrase", { driver: firstDriver });
  assert.equal(reopened.kdfSalt, first.kdfSalt);
  assert.equal(reopened.getSecret("douyin:cookie"), "session-cookie");

  const legacyDriver = new MemoryStorageDriver();
  const legacyKey = crypto.scryptSync("legacy-passphrase", LEGACY_KDF_SALT, 32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", legacyKey, iv);
  const data = Buffer.concat([cipher.update("legacy-cookie", "utf8"), cipher.final()]);
  await legacyDriver.writeJson(VAULT_STORAGE_KEY, {
    version: 1,
    records: [
      {
        keyId: "legacy:key",
        iv: iv.toString("hex"),
        tag: cipher.getAuthTag().toString("hex"),
        data: data.toString("hex"),
        preview: {
          keyId: "legacy:key",
          prefix: "lega****",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      },
    ],
  });
  const legacy = await LocalCredentialVault.open("legacy-passphrase", { driver: legacyDriver });
  assert.equal(legacy.kdfSalt, LEGACY_KDF_SALT);
  assert.equal(legacy.getSecret("legacy:key"), "legacy-cookie");
});

test("vault lock is non-destructive and Keychain write-back is best effort", async () => {
  const dataDir = tempDir("vault-lock");
  const filePath = path.join(dataDir, VAULT_PASSPHRASE_FILE);
  const original = Buffer.from("sealed-passphrase-bytes", "utf8");
  fs.writeFileSync(filePath, original);
  const locked = resolveVaultPassphrase({
    dataDir,
    env: {},
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
      decryptString: () => {
        throw new Error("vault locked");
      },
    },
    randomUUID: () => "locked-passphrase",
    lockedOnDecryptFailure: true,
    recoverOnDecryptFailure: true,
  });
  assert.equal(locked.passphrase, "locked-passphrase");
  assert.equal(locked.persisted, false);
  assert.equal(locked.locked, true);
  assert.equal(locked.decryptError, "vault locked");
  assert.deepEqual(fs.readFileSync(filePath), original);
  assert.deepEqual(fs.readdirSync(dataDir), [VAULT_PASSPHRASE_FILE]);

  const calls: Array<{ args: string[]; timeout: number }> = [];
  const exec: KeychainExecFile = (_file, args, options, callback) => {
    calls.push({ args, timeout: options.timeout });
    callback(null, "", "");
  };
  assert.equal(
    await writeGenericPassword({
      service: "com.mediadesk.vault",
      account: "vault-passphrase",
      password: "secret-passphrase",
      platform: "darwin",
      execFileImpl: exec,
    }),
    true,
  );
  assert.deepEqual(calls[0]?.args, ["add-generic-password", "-U", "-s", "com.mediadesk.vault", "-a", "vault-passphrase", "-w", "secret-passphrase"]);
  assert.equal(calls[0]?.timeout, 3000);
  assert.equal(
    await writeGenericPassword({
      service: "svc",
      account: "acct",
      password: "pass",
      platform: "linux",
      execFileImpl: exec,
    }),
    false,
  );
  await assert.rejects(
    writeGenericPassword({ service: "", account: "acct", password: "pass", platform: "darwin" }),
    (error: unknown) => {
      assert.ok(error instanceof KeychainError);
      assert.equal(error.code, "invalid_query");
      return true;
    },
  );

  const written: string[][] = [];
  const notFoundExec: KeychainExecFile = (_file, args, _options, callback) => {
    written.push(args);
    if (args[0] === "find-generic-password") {
      callback(Object.assign(new Error("missing"), { code: 44 }), "", "");
      return;
    }
    callback(null, "", "");
  };
  const mirrored = await resolveVaultPassphraseAsync({
    dataDir: tempDir("vault-writeback"),
    env: {},
    platform: "darwin",
    safeStorage: fakeSafeStorage(),
    randomUUID: () => "new-passphrase",
    keychain: { execFileImpl: notFoundExec },
  });
  assert.equal(mirrored.passphrase, "new-passphrase");
  assert.equal(mirrored.persisted, true);
  assert.equal(written.length, 2);
  assert.equal(written[1]?.[0], "add-generic-password");
  assert.equal(written[1]?.at(-1), "new-passphrase");

  let addCalls = 0;
  const hungExec: KeychainExecFile = (_file, args) => {
    if (args[0] === "add-generic-password") addCalls += 1;
  };
  const timedOut = await resolveVaultPassphraseAsync({
    dataDir: tempDir("vault-timeout"),
    env: {},
    platform: "darwin",
    safeStorage: fakeSafeStorage(),
    randomUUID: () => "fallback-passphrase",
    keychain: { execFileImpl: hungExec, timeoutMs: 20 },
  });
  assert.equal(timedOut.passphrase, "fallback-passphrase");
  assert.equal(addCalls, 0);
});
