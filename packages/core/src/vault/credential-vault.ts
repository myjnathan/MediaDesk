import crypto from "node:crypto";
import type { StorageDriver } from "../storage/storage-driver.ts";

export interface StoredSecretPreview {
  keyId: string;
  prefix: string;
  updatedAt: string;
}

export interface LocalCredentialVaultOptions {
  driver?: StorageDriver;
  storageKey?: string;
}

interface SecretRecord {
  keyId: string;
  iv: string;
  tag: string;
  data: string;
  preview: StoredSecretPreview;
}

export class VaultError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`VaultError: ${code}: ${message}`);
    this.name = "VaultError";
    this.code = code;
  }
}

const FILE_VERSION = 1;
export const VAULT_STORAGE_KEY = "vault/credentials.json";
const LEGACY_KDF_SALT = "mediadesk-core-vault-v1";
const DEFAULT_STORAGE_KEY = VAULT_STORAGE_KEY;
const KDF_SALT_PATTERN = /^[0-9a-f]{32,128}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class LocalCredentialVault {
  readonly #passphrase: string;
  #kdfSalt: string;
  #masterKey: Buffer;
  readonly #records = new Map<string, SecretRecord>();
  readonly #driver: StorageDriver | undefined;
  readonly #storageKey: string;

  constructor(passphrase: string, options: LocalCredentialVaultOptions = {}) {
    if (typeof passphrase !== "string" || passphrase.length === 0) {
      throw new VaultError("invalid_passphrase", "passphrase is required");
    }
    this.#passphrase = passphrase;
    this.#kdfSalt = crypto.randomBytes(16).toString("hex");
    this.#masterKey = crypto.scryptSync(passphrase, this.#kdfSalt, 32);
    this.#driver = options.driver;
    this.#storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
  }

  static async open(
    passphrase: string,
    options: LocalCredentialVaultOptions = {},
  ): Promise<LocalCredentialVault> {
    const vault = new LocalCredentialVault(passphrase, options);
    await vault.load();
    return vault;
  }

  get kdfSalt(): string {
    return this.#kdfSalt;
  }

  async load(): Promise<void> {
    if (!this.#driver) return;
    const parsed = await this.#driver.readJson<unknown>(this.#storageKey);
    if (parsed === null) return;
    this.loadFromSnapshot(parsed);
  }

  loadFromSnapshot(parsed: unknown): void {
    if (!isRecord(parsed) || parsed.version !== FILE_VERSION || !Array.isArray(parsed.records)) {
      throw new VaultError("corrupt_store", "credential store has an invalid format");
    }

    const candidateSalt =
      typeof parsed.kdfSalt === "string" && KDF_SALT_PATTERN.test(parsed.kdfSalt)
        ? parsed.kdfSalt
        : LEGACY_KDF_SALT;
    const candidateKey = crypto.scryptSync(this.#passphrase, candidateSalt, 32);

    const loaded = new Map<string, SecretRecord>();
    for (const entry of parsed.records) {
      const record = parseRecord(entry);
      decryptWith(candidateKey, record);
      loaded.set(record.keyId, record);
    }
    this.#kdfSalt = candidateSalt;
    this.#masterKey = candidateKey;
    this.#records.clear();
    for (const [keyId, record] of loaded) {
      this.#records.set(keyId, record);
    }
  }

  async flush(): Promise<void> {
    if (!this.#driver) return;
    const records: SecretRecord[] = [...this.#records.values()].map((record) => ({
      keyId: record.keyId,
      iv: record.iv,
      tag: record.tag,
      data: record.data,
      preview: { ...record.preview },
    }));
    await this.#driver.writeJson(this.#storageKey, {
      version: FILE_VERSION,
      kdfSalt: this.#kdfSalt,
      records,
    });
  }

  setSecret(keyId: string, plaintext: string): StoredSecretPreview {
    if (typeof keyId !== "string" || keyId.trim().length === 0) {
      throw new VaultError("invalid_key_id", "keyId must be a non-empty string");
    }
    if (typeof plaintext !== "string") {
      throw new VaultError("invalid_secret", "secret must be a string");
    }

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.#masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const preview: StoredSecretPreview = {
      keyId,
      prefix: `${plaintext.slice(0, 4)}****`,
      updatedAt: new Date().toISOString(),
    };
    this.#records.set(keyId, {
      keyId,
      iv: iv.toString("hex"),
      tag: cipher.getAuthTag().toString("hex"),
      data: encrypted.toString("hex"),
      preview,
    });
    return { ...preview };
  }

  getSecret(keyId: string): string | null {
    const record = this.#records.get(keyId);
    return record ? decryptWith(this.#masterKey, record) : null;
  }

  deleteSecret(keyId: string): boolean {
    return this.#records.delete(keyId);
  }

  listPreviews(): StoredSecretPreview[] {
    return [...this.#records.values()].map((record) => ({ ...record.preview }));
  }
}

function decryptWith(key: Buffer, record: SecretRecord): string {
  try {
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(record.iv, "hex"),
    );
    decipher.setAuthTag(Buffer.from(record.tag, "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(record.data, "hex")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new VaultError("decryption_failed", "unable to decrypt credential store");
  }
}

function parseRecord(value: unknown): SecretRecord {
  if (!isRecord(value)) {
    throw new VaultError("corrupt_store", "credential record must be an object");
  }
  const { keyId, iv, tag, data, preview } = value;
  if (
    typeof keyId !== "string" ||
    typeof iv !== "string" ||
    typeof tag !== "string" ||
    typeof data !== "string" ||
    !isRecord(preview) ||
    typeof preview.keyId !== "string" ||
    typeof preview.prefix !== "string" ||
    typeof preview.updatedAt !== "string"
  ) {
    throw new VaultError("corrupt_store", "credential record has invalid fields");
  }
  return {
    keyId,
    iv,
    tag,
    data,
    preview: {
      keyId: preview.keyId,
      prefix: preview.prefix,
      updatedAt: preview.updatedAt,
    },
  };
}
