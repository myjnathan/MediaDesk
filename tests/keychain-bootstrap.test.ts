import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_KEYCHAIN_TIMEOUT_MS,
  KeychainError,
  readGenericPassword,
} from "../packages/core/src/vault/macos-keychain.ts";
import type { KeychainExecFile } from "../packages/core/src/vault/macos-keychain.ts";
import {
  VAULT_PASSPHRASE_FILE,
  resolveVaultPassphrase,
  resolveVaultPassphraseAsync,
} from "../apps/desktop/src/main/vault-bootstrap.ts";
import type { SafeStorageLike } from "../apps/desktop/src/main/vault-bootstrap.ts";

function fakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (value) => value.toString("utf8").replace(/^enc:/, ""),
  };
}

function neverCallsBack(): KeychainExecFile {
  return () => undefined;
}

function answersWith(stdout: string, code?: number): KeychainExecFile {
  return (_file, _args, _options, callback) => {
    if (code === undefined) {
      callback(null, stdout, "");
      return;
    }
    const error = Object.assign(new Error("security failed"), { code });
    callback(error, "", "could not be found");
  };
}

test("the default Keychain guard is 3000ms", () => {
  assert.equal(DEFAULT_KEYCHAIN_TIMEOUT_MS, 3000);
});

test("readGenericPassword returns the stored password and passes a 3s-capable timeout", async () => {
  const calls: Array<{ file: string; args: string[]; timeout: number }> = [];
  const exec: KeychainExecFile = (file, args, options, callback) => {
    calls.push({ file, args, timeout: options.timeout });
    callback(null, "vault-secret\n", "");
  };

  const password = await readGenericPassword({
    service: "com.mediadesk.vault",
    account: "vault-passphrase",
    execFileImpl: exec,
    platform: "darwin",
  });

  assert.equal(password, "vault-secret");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.file, "security");
  assert.deepEqual(calls[0]?.args, [
    "find-generic-password",
    "-s",
    "com.mediadesk.vault",
    "-a",
    "vault-passphrase",
    "-w",
  ]);
  assert.equal(calls[0]?.timeout, 3000);
});

test("readGenericPassword maps a not-found exit to null without throwing", async () => {
  const password = await readGenericPassword({
    service: "svc",
    account: "acct",
    execFileImpl: answersWith("", 44),
    platform: "darwin",
  });
  assert.equal(password, null);
});

test("readGenericPassword is a no-op off macOS", async () => {
  let called = false;
  const password = await readGenericPassword({
    service: "svc",
    account: "acct",
    platform: "linux",
    execFileImpl: () => {
      called = true;
    },
  });
  assert.equal(password, null);
  assert.equal(called, false);
});

test("a hung Keychain lookup rejects cleanly well within 3000ms", async () => {
  const startedAt = Date.now();
  await assert.rejects(
    readGenericPassword({
      service: "svc",
      account: "acct",
      platform: "darwin",
      timeoutMs: 40,
      execFileImpl: neverCallsBack(),
    }),
    (error: unknown) => {
      assert.ok(error instanceof KeychainError);
      assert.equal(error.code, "keychain_timeout");
      return true;
    },
  );
  const elapsed = Date.now() - startedAt;
  assert.ok(elapsed >= 30, `resolved too early: ${elapsed}ms`);
  assert.ok(elapsed < 3000, `did not time out within budget: ${elapsed}ms`);
});

test("a non-timeout Keychain failure rejects with a typed error", async () => {
  await assert.rejects(
    readGenericPassword({
      service: "svc",
      account: "acct",
      platform: "darwin",
      execFileImpl: answersWith("", 1),
    }),
    (error: unknown) => {
      assert.ok(error instanceof KeychainError);
      assert.equal(error.code, "keychain_error");
      return true;
    },
  );
});

test("resolveVaultPassphraseAsync prefers a stored Keychain passphrase", async () => {
  const result = await resolveVaultPassphraseAsync({
    dataDir: path.join(os.tmpdir(), "mediadesk-keychain-found"),
    env: {},
    platform: "darwin",
    safeStorage: fakeSafeStorage(),
    randomUUID: () => "must-not-be-used",
    keychain: { execFileImpl: answersWith("keychain-passphrase\n") },
  });
  assert.deepEqual(result, { passphrase: "keychain-passphrase", persisted: true });
});

test("a hung Keychain falls back to the local passphrase without hanging boot", async () => {
  const dataDir = path.join(os.tmpdir(), `mediadesk-keychain-hang-${process.pid}`);
  const startedAt = Date.now();
  const result = await resolveVaultPassphraseAsync({
    dataDir,
    env: {},
    platform: "darwin",
    safeStorage: fakeSafeStorage(),
    randomUUID: () => "fallback-passphrase",
    keychain: { execFileImpl: neverCallsBack(), timeoutMs: 40 },
  });
  const elapsed = Date.now() - startedAt;

  assert.equal(result.passphrase, "fallback-passphrase");
  assert.equal(result.persisted, true);
  assert.ok(elapsed < 3000, `boot blocked for ${elapsed}ms`);
});

test("the env passphrase wins and never touches the Keychain", async () => {
  let called = false;
  const result = await resolveVaultPassphraseAsync({
    dataDir: path.join(os.tmpdir(), "mediadesk-keychain-env"),
    env: { CREATORHUB_VAULT_PASSPHRASE: "from-env" },
    platform: "darwin",
    safeStorage: fakeSafeStorage(),
    keychain: {
      execFileImpl: () => {
        called = true;
      },
    },
  });
  assert.deepEqual(result, { passphrase: "from-env", persisted: false });
  assert.equal(called, false);
});

test("recoverOnDecryptFailure backs up an unreadable file and writes a fresh passphrase", () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-vault-recover-"));
  const filePath = path.join(dataDir, VAULT_PASSPHRASE_FILE);
  const corrupt = Buffer.from("corrupt-legacy-ciphertext", "utf8");
  fs.writeFileSync(filePath, corrupt);

  const safeStorage: SafeStorageLike = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: () => {
      throw new Error("keychain locked");
    },
  };

  const result = resolveVaultPassphrase({
    dataDir,
    env: {},
    safeStorage,
    randomUUID: () => "recovered-passphrase",
    recoverOnDecryptFailure: true,
  });

  assert.equal(result.passphrase, "recovered-passphrase");
  assert.equal(result.persisted, true);
  assert.equal(result.recovered, true);
  assert.ok(result.backupPath, "a backup path must be reported");
  assert.match(
    path.basename(result.backupPath!),
    /^vault-passphrase\.enc\.unreadable-\d+\.bak$/,
  );
  assert.deepEqual(fs.readFileSync(result.backupPath!), corrupt);
  assert.equal(fs.readFileSync(filePath, "utf8"), "enc:recovered-passphrase");
});

