import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export interface VaultBootstrapOptions {
  dataDir: string;
  env?: NodeJS.ProcessEnv;
  safeStorage?: SafeStorageLike | null;
  randomUUID?: () => string;
}

export interface VaultBootstrapResult {
  passphrase: string;
  persisted: boolean;
}

export const VAULT_PASSPHRASE_FILE = "vault-passphrase.enc";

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
    } catch {
      throw new Error("Failed to decrypt existing vault passphrase file");
    }
  }

  const passphrase = (options.randomUUID ?? crypto.randomUUID)();
  fs.mkdirSync(options.dataDir, { recursive: true });
  fs.writeFileSync(filePath, safeStorage.encryptString(passphrase));
  return { passphrase, persisted: true };
}
