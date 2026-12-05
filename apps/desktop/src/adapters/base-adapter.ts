import type {
  AccountMetricSnapshot,
  PlatformAdapter,
  PlatformDescriptor,
  PlatformId,
} from "./platforms.ts";
import { SUPPORTED_PLATFORMS } from "./platforms.ts";

export const ADAPTER_USER_AGENT = "CreatorHubDesktop/0.1 (+https://creatorhub.local)";

export interface AdapterDefinition {
  descriptor: PlatformDescriptor;
  metricsUrl: string;
  loginUrl: string;
  cookieDomains: readonly string[];
}

export interface AdapterFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
}

export interface LoginWindowMetadata {
  platform: PlatformId;
  url: string;
  partition: string;
  userAgent: string;
  cookieDomains: string[];
  window: {
    width: number;
    height: number;
    show: false;
    webPreferences: {
      partition: string;
      nodeIntegration: false;
      contextIsolation: true;
      sandbox: true;
    };
  };
}

export class AdapterInputError extends Error {
  constructor(platform: PlatformId, reason: string) {
    super(`AdapterInputError: platform=${platform} reason=${reason}`);
    this.name = "AdapterInputError";
  }
}

export class AdapterHttpError extends Error {
  readonly status: number;

  constructor(platform: PlatformId, status: number) {
    super(`AdapterHttpError: platform=${platform} status=${status}`);
    this.name = "AdapterHttpError";
    this.status = status;
  }
}

export class AdapterParseError extends Error {
  readonly platform: PlatformId;
  readonly fieldPath: string;

  constructor(platform: PlatformId, fieldPath: string, reason: string) {
    super(`AdapterParseError: platform=${platform} field=${fieldPath} reason=${reason}`);
    this.name = "AdapterParseError";
    this.platform = platform;
    this.fieldPath = fieldPath;
  }
}

export function requirePlatformDescriptor(id: PlatformId): PlatformDescriptor {
  const descriptor = SUPPORTED_PLATFORMS.find((candidate) => candidate.id === id);
  if (!descriptor) {
    throw new Error(`Unsupported platform: ${id}`);
  }
  return descriptor;
}

function readPath(root: unknown, fieldPath: string): unknown {
  let current: unknown = root;
  for (const key of fieldPath.split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function requireCount(platform: PlatformId, root: unknown, fieldPath: string): number {
  const value = readPath(root, fieldPath);
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new AdapterParseError(platform, fieldPath, "expected non-negative integer");
  }
  return value;
}

export interface FixtureMapping {
  accountName: string;
  followers: string;
  viewsLast7d: string;
}

export function parseMappedFixture(
  platform: PlatformId,
  fixture: string,
  capturedAt: string,
  mapping: FixtureMapping,
): AccountMetricSnapshot {
  if (typeof capturedAt !== "string" || Number.isNaN(Date.parse(capturedAt))) {
    throw new AdapterParseError(platform, "capturedAt", "invalid timestamp");
  }

  let root: unknown;
  try {
    root = JSON.parse(fixture);
  } catch {
    throw new AdapterParseError(platform, "$", "invalid JSON");
  }

  const accountName = readPath(root, mapping.accountName);
  if (typeof accountName !== "string" || accountName.trim().length === 0) {
    throw new AdapterParseError(platform, mapping.accountName, "expected non-empty string");
  }

  return {
    platform,
    accountName,
    followers: requireCount(platform, root, mapping.followers),
    viewsLast7d: requireCount(platform, root, mapping.viewsLast7d),
    syncedAt: capturedAt,
  };
}

export abstract class BasePlatformAdapter implements PlatformAdapter {
  readonly descriptor: PlatformDescriptor;
  readonly #definition: AdapterDefinition;

  constructor(definition: AdapterDefinition) {
    this.#definition = definition;
    this.descriptor = definition.descriptor;
  }

  get definition(): AdapterDefinition {
    return this.#definition;
  }

  getLoginWindowMetadata(): LoginWindowMetadata {
    const partition = `persist:creatorhub-${this.descriptor.id}`;
    return {
      platform: this.descriptor.id,
      url: this.#definition.loginUrl,
      partition,
      userAgent: ADAPTER_USER_AGENT,
      cookieDomains: [...this.#definition.cookieDomains],
      window: {
        width: 1024,
        height: 720,
        show: false,
        webPreferences: {
          partition,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      },
    };
  }

  abstract parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot;

  async fetchMetrics(
    sessionCookie: string,
    options: AdapterFetchOptions = {},
  ): Promise<AccountMetricSnapshot> {
    if (typeof sessionCookie !== "string" || sessionCookie.trim().length === 0) {
      throw new AdapterInputError(this.descriptor.id, "empty session cookie");
    }

    const fetchImpl = options.fetchImpl ?? fetch;
    const now = options.now ?? (() => new Date());
    const timeoutMs = options.timeoutMs ?? 20000;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(this.#definition.metricsUrl, {
        method: "GET",
        headers: {
          Cookie: sessionCookie,
          "User-Agent": ADAPTER_USER_AGENT,
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new AdapterHttpError(this.descriptor.id, response.status);
      }

      const text = await response.text();
      return this.parseFixture(text, now().toISOString());
    } finally {
      clearTimeout(timer);
    }
  }
}
