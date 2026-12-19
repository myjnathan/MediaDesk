import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_KEYCHAIN_TIMEOUT_MS,
  readGenericPassword,
  writeGenericPassword,
  type KeychainExecFile,
} from "../../../../packages/core/src/vault/macos-keychain.ts";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export interface VaultKeychainOptions {
  enabled?: boolean;
  service?: string;
  account?: string;
  timeoutMs?: number;
  execFileImpl?: KeychainExecFile;
}

export interface VaultBootstrapOptions {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  safeStorage?: SafeStorageLike | null;
  randomUUID?: () => string;
  platform?: string;
  keychain?: VaultKeychainOptions & { writeBack?: boolean };
  recoverOnDecryptFailure?: boolean;
  lockedOnDecryptFailure?: boolean;
}

export interface VaultBootstrapResult {
  passphrase: string;
  persisted: boolean;
  recovered?: boolean;
  backupPath?: string;
  locked?: boolean;
  decryptError?: string;
}

export const VAULT_PASSPHRASE_FILE = "vault-passphrase.enc";
const VAULT_KEYCHAIN_SERVICE = "com.mediadesk.vault";
const VAULT_KEYCHAIN_ACCOUNT = "vault-passphrase";

export function resolveVaultPassphrase(options: VaultBootstrapOptions): VaultBootstrapResult {
  const env = options.env ?? process.env;
  const fromEnv = env.CREATORHUB_VAULT_PASSPHRASE;
  if (typeof fromEnv === "string" && fromEnv.length > 0) {
    return { passphrase: fromEnv, persisted: false };
  }

  const safeStorage = options.safeStorage;
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    return { passphrase: (options.randomUUID ?? crypto.randomUUID)(), persisted: false };
  }

  const filePath = path.join(options.dataDir, VAULT_PASSPHRASE_FILE);
  let ciphertext: Buffer | undefined;
  try {
    ciphertext = fs.readFileSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new Error("Failed to read existing vault passphrase file");
    }
  }

  if (ciphertext) {
    try {
      return { passphrase: safeStorage.decryptString(ciphertext), persisted: true };
    } catch (error) {
      if (options.lockedOnDecryptFailure === true) {
        return {
          passphrase: (options.randomUUID ?? crypto.randomUUID)(),
          persisted: false,
          locked: true,
          decryptError: error instanceof Error ? error.message : String(error),
        };
      }
      if (options.recoverOnDecryptFailure !== true) {
        throw new Error("Failed to decrypt existing vault passphrase file");
      }
      const backupPath = `${filePath}.unreadable-${Date.now()}.bak`;
      fs.renameSync(filePath, backupPath);
      console.warn(
        `MediaDesk could not decrypt ${filePath}; moved it to ${backupPath} and generated a fresh vault passphrase.`,
        error,
      );
      const passphrase = (options.randomUUID ?? crypto.randomUUID)();
      fs.writeFileSync(filePath, safeStorage.encryptString(passphrase));
      return { passphrase, persisted: true, recovered: true, backupPath };
    }
  }

  const passphrase = (options.randomUUID ?? crypto.randomUUID)();
  fs.mkdirSync(options.dataDir, { recursive: true });
  fs.writeFileSync(filePath, safeStorage.encryptString(passphrase));
  return { passphrase, persisted: true };
}

export async function resolveVaultPassphraseAsync(
  options: VaultBootstrapOptions,
): Promise<VaultBootstrapResult> {
  const env = options.env ?? process.env;
  const fromEnv = env.CREATORHUB_VAULT_PASSPHRASE;
  if (typeof fromEnv === "string" && fromEnv.length > 0) {
    return { passphrase: fromEnv, persisted: false };
  }

  const platform = options.platform ?? process.platform;
  const keychain = options.keychain;
  let keychainOutcome: "found" | "not_found" | "error" | "skipped" = "skipped";
  if (platform === "darwin" && keychain?.enabled !== false) {
    try {
      const stored = await readGenericPassword({
        service: keychain?.service ?? VAULT_KEYCHAIN_SERVICE,
        account: keychain?.account ?? VAULT_KEYCHAIN_ACCOUNT,
        platform,
        timeoutMs: keychain?.timeoutMs ?? DEFAULT_KEYCHAIN_TIMEOUT_MS,
        execFileImpl: keychain?.execFileImpl,
      });
      if (typeof stored === "string" && stored.length > 0) {
        return { passphrase: stored, persisted: true };
      }
      keychainOutcome = "not_found";
    } catch (error) {
      keychainOutcome = "error";
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`macOS Keychain vault lookup unavailable; continuing with fallback: ${detail}`);
    }
  }

  const result = resolveVaultPassphrase(options);
  if (
    platform === "darwin" &&
    keychain?.enabled !== false &&
    keychain?.writeBack !== false &&
    keychainOutcome === "not_found" &&
    result.persisted &&
    !result.locked
  ) {
    try {
      await writeGenericPassword({
        service: keychain?.service ?? VAULT_KEYCHAIN_SERVICE,
        account: keychain?.account ?? VAULT_KEYCHAIN_ACCOUNT,
        password: result.passphrase,
        platform,
        timeoutMs: keychain?.timeoutMs ?? DEFAULT_KEYCHAIN_TIMEOUT_MS,
        execFileImpl: keychain?.execFileImpl,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(
        `macOS Keychain write-back failed; the vault passphrase stays in ${VAULT_PASSPHRASE_FILE}: ${detail}`,
      );
    }
  }
  return result;
}
