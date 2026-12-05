import crypto from "node:crypto";

export interface StoredSecretPreview {
  keyId: string;
  prefix: string;
  updatedAt: string;
}

export class LocalCredentialVault {
  readonly #masterKey: Buffer;
  readonly #records = new Map<string, { iv: string; tag: string; data: string; preview: StoredSecretPreview }>();

  constructor(passphrase: string) {
    this.#masterKey = crypto.scryptSync(passphrase, "creatorhub-local-salt", 32);
  }

  setSecret(keyId: string, plaintext: string): StoredSecretPreview {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.#masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const preview: StoredSecretPreview = {
      keyId,
      prefix: plaintext.slice(0, 4) + "****",
      updatedAt: new Date().toISOString(),
    };
    this.#records.set(keyId, {
      iv: iv.toString("hex"),
      tag: tag.toString("hex"),
      data: encrypted.toString("hex"),
      preview,
    });
    return preview;
  }

  getSecret(keyId: string): string | null {
    const entry = this.#records.get(keyId);
    if (!entry) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", this.#masterKey, Buffer.from(entry.iv, "hex"));
    decipher.setAuthTag(Buffer.from(entry.tag, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.data, "hex")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  }

  listPreviews(): StoredSecretPreview[] {
    return Array.from(this.#records.values(), (item) => item.preview);
  }
}
