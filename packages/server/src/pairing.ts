import crypto from "node:crypto";

export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const PAIRING_CODE_LENGTH = 6;
const MAX_PAIRING_ATTEMPTS = 5;
const TOUCH_INTERVAL_MS = 60 * 1000;
const MAX_DEVICE_NAME = 60;

export interface CompanionDeviceView {
  id: string;
  name: string;
  maskedToken: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  revoked: boolean;
}

// Persisted record: only the SHA-256 digest of a device bearer token is stored.
export interface PairingDeviceRecord {
  id: string;
  name: string;
  tokenSha256: string;
  prefix: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
}

export interface PairingOfferView {
  token: string;
  code: string;
  createdAt: string;
  expiresAt: string;
}

export interface PairingExchangeInput {
  token: string;
  code: string;
  deviceName?: string;
}

export interface PairingExchangeResult {
  device: CompanionDeviceView;
  token: string;
  expiresAt: string;
}

export type PairingServiceErrorCode =
  | "offer_missing"
  | "offer_expired"
  | "invalid_pairing"
  | "too_many_attempts";

export class PairingServiceError extends Error {
  readonly code: PairingServiceErrorCode;

  constructor(code: PairingServiceErrorCode, message: string) {
    super(`PairingServiceError: ${code}: ${message}`);
    this.name = "PairingServiceError";
    this.code = code;
  }
}

export interface PairingServiceOptions {
  now?: () => Date;
  randomToken?: () => string;
  randomCode?: () => string;
  initialDevices?: PairingDeviceRecord[];
  onDevicesChanged?: (devices: PairingDeviceRecord[]) => void;
}

interface ActiveOffer {
  token: string;
  code: string;
  createdAtMs: number;
  expiresAtMs: number;
  attempts: number;
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function defaultToken(): string {
  return `md_${crypto.randomBytes(32).toString("base64url")}`;
}

function defaultCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(PAIRING_CODE_LENGTH, "0");
}

function sanitizeName(value: unknown): string {
  if (typeof value !== "string") return "iPhone 伴侣";
  let cleaned = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    cleaned += code < 0x20 || code === 0x7f ? " " : char;
  }
  cleaned = cleaned.trim();
  if (cleaned.length === 0) return "iPhone 伴侣";
  return cleaned.slice(0, MAX_DEVICE_NAME);
}

function isIsoString(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function normalizeRecord(value: unknown): PairingDeviceRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    record.id.length === 0 ||
    typeof record.name !== "string" ||
    typeof record.tokenSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(record.tokenSha256) ||
    typeof record.prefix !== "string" ||
    !isIsoString(record.createdAt) ||
    !isIsoString(record.expiresAt) ||
    (record.lastSeenAt !== null && !isIsoString(record.lastSeenAt)) ||
    (record.revokedAt !== null && !isIsoString(record.revokedAt))
  ) {
    return null;
  }
  return {
    id: record.id,
    name: record.name,
    tokenSha256: record.tokenSha256,
    prefix: record.prefix,
    createdAt: record.createdAt,
    lastSeenAt: record.lastSeenAt as string | null,
    expiresAt: record.expiresAt,
    revokedAt: record.revokedAt as string | null,
  };
}

function toView(record: PairingDeviceRecord): CompanionDeviceView {
  return {
    id: record.id,
    name: record.name,
    maskedToken: `${record.prefix}****`,
    createdAt: record.createdAt,
    lastSeenAt: record.lastSeenAt,
    expiresAt: record.expiresAt,
    revoked: record.revokedAt !== null,
  };
}

export class PairingService {
  readonly #now: () => Date;
  readonly #randomToken: () => string;
  readonly #randomCode: () => string;
  readonly #onDevicesChanged: ((devices: PairingDeviceRecord[]) => void) | undefined;
  readonly #devices: PairingDeviceRecord[];
  #offer: ActiveOffer | null = null;

  constructor(options: PairingServiceOptions = {}) {
    this.#now = options.now ?? (() => new Date());
    this.#randomToken = options.randomToken ?? defaultToken;
    this.#randomCode = options.randomCode ?? defaultCode;
    this.#onDevicesChanged = options.onDevicesChanged;
    this.#devices = [];
    for (const record of options.initialDevices ?? []) {
      const normalized = normalizeRecord(record);
      if (normalized) this.#devices.push(normalized);
    }
  }

  createOffer(): PairingOfferView {
    const createdAtMs = this.#now().getTime();
    const offer: ActiveOffer = {
      token: crypto.randomBytes(32).toString("base64url"),
      code: this.#randomCode(),
      createdAtMs,
      expiresAtMs: createdAtMs + PAIRING_TTL_MS,
      attempts: 0,
    };
    this.#offer = offer;
    return this.#offerView(offer);
  }

  currentOffer(): PairingOfferView | null {
    const offer = this.#offer;
    if (!offer) return null;
    if (this.#now().getTime() >= offer.expiresAtMs) {
      this.#offer = null;
      return null;
    }
    return this.#offerView(offer);
  }

  cancelOffer(): void {
    this.#offer = null;
  }

  exchange(input: PairingExchangeInput): PairingExchangeResult {
    const offer = this.#offer;
    if (!offer) {
      throw new PairingServiceError("offer_missing", "no active pairing offer");
    }
    const nowMs = this.#now().getTime();
    if (nowMs >= offer.expiresAtMs) {
      this.#offer = null;
      throw new PairingServiceError("offer_expired", "pairing offer exceeded its 5 minute TTL");
    }

    const tokenOk = safeEqual(typeof input.token === "string" ? input.token : "", offer.token);
    const codeOk = safeEqual(typeof input.code === "string" ? input.code : "", offer.code);
    if (!tokenOk || !codeOk) {
      offer.attempts += 1;
      if (offer.attempts >= MAX_PAIRING_ATTEMPTS) {
        this.#offer = null;
        throw new PairingServiceError(
          "too_many_attempts",
          "pairing offer invalidated after too many failed attempts",
        );
      }
      throw new PairingServiceError("invalid_pairing", "pairing token or code is incorrect");
    }

    // A successful exchange consumes the one-time offer before any device work.
    this.#offer = null;
    const token = this.#randomToken();
    const createdAt = new Date(nowMs).toISOString();
    const record: PairingDeviceRecord = {
      id: crypto.randomUUID(),
      name: sanitizeName(input.deviceName),
      tokenSha256: sha256(token),
      prefix: token.slice(0, 8),
      createdAt,
      lastSeenAt: null,
      expiresAt: new Date(nowMs + DEVICE_TOKEN_TTL_MS).toISOString(),
      revokedAt: null,
    };
    this.#devices.push(record);
    this.#persist();
    return { device: toView(record), token, expiresAt: record.expiresAt };
  }

  authenticate(token: string | undefined): CompanionDeviceView | null {
    if (typeof token !== "string" || token.length === 0) return null;
    const digest = sha256(token);
    const nowMs = this.#now().getTime();
    let matched: PairingDeviceRecord | null = null;
    for (const record of this.#devices) {
      if (safeEqual(record.tokenSha256, digest)) {
        matched = record;
        break;
      }
    }
    if (!matched || matched.revokedAt !== null) return null;
    if (Date.parse(matched.expiresAt) <= nowMs) return null;

    const lastSeen = matched.lastSeenAt === null ? 0 : Date.parse(matched.lastSeenAt);
    if (nowMs - lastSeen >= TOUCH_INTERVAL_MS) {
      matched.lastSeenAt = new Date(nowMs).toISOString();
      this.#persist();
    }
    return toView(matched);
  }

  listDevices(): CompanionDeviceView[] {
    return this.#devices
      .map(toView)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  revokeDevice(id: string): boolean {
    const record = this.#devices.find((item) => item.id === id);
    if (!record || record.revokedAt !== null) return false;
    record.revokedAt = this.#now().toISOString();
    this.#persist();
    return true;
  }

  exportDevices(): PairingDeviceRecord[] {
    return this.#devices.map((record) => ({ ...record }));
  }

  #offerView(offer: ActiveOffer): PairingOfferView {
    return {
      token: offer.token,
      code: offer.code,
      createdAt: new Date(offer.createdAtMs).toISOString(),
      expiresAt: new Date(offer.expiresAtMs).toISOString(),
    };
  }

  #persist(): void {
    this.#onDevicesChanged?.(this.exportDevices());
  }
}
