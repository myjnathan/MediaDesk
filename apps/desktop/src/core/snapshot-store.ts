import fs from "node:fs/promises";
import path from "node:path";
import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";

export interface SnapshotStoreOptions {
  filePath: string;
  now?: () => Date;
}

export interface SnapshotQuery {
  platform?: PlatformId;
  limit?: number;
}

export class SnapshotStoreError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`SnapshotStoreError: ${code}: ${message}`);
    this.name = "SnapshotStoreError";
    this.code = code;
  }
}

const FILE_VERSION = 1;
const PLATFORM_IDS = new Set<string>(SUPPORTED_PLATFORMS.map((descriptor) => descriptor.id));

function normalizeSnapshot(value: AccountMetricSnapshot): AccountMetricSnapshot {
  if (value === null || typeof value !== "object") {
    throw new SnapshotStoreError("invalid_snapshot", "snapshot must be an object");
  }

  const { platform, accountName, followers, viewsLast7d, syncedAt } = value;

  if (typeof platform !== "string" || !PLATFORM_IDS.has(platform)) {
    throw new SnapshotStoreError("invalid_snapshot", "field platform must be a supported platform id");
  }
  if (typeof accountName !== "string" || accountName.trim().length === 0) {
    throw new SnapshotStoreError("invalid_snapshot", "field accountName must be a non-empty string");
  }
  if (typeof followers !== "number" || !Number.isInteger(followers) || followers < 0) {
    throw new SnapshotStoreError("invalid_snapshot", "field followers must be a non-negative integer");
  }
  if (typeof viewsLast7d !== "number" || !Number.isInteger(viewsLast7d) || viewsLast7d < 0) {
    throw new SnapshotStoreError("invalid_snapshot", "field viewsLast7d must be a non-negative integer");
  }
  if (typeof syncedAt !== "string" || Number.isNaN(Date.parse(syncedAt))) {
    throw new SnapshotStoreError("invalid_snapshot", "field syncedAt must be a valid timestamp");
  }

  return {
    platform: platform as PlatformId,
    accountName,
    followers,
    viewsLast7d,
    syncedAt,
  };
}

function cloneSnapshot(snapshot: AccountMetricSnapshot): AccountMetricSnapshot {
  return {
    platform: snapshot.platform,
    accountName: snapshot.accountName,
    followers: snapshot.followers,
    viewsLast7d: snapshot.viewsLast7d,
    syncedAt: snapshot.syncedAt,
  };
}

function compareSnapshots(left: AccountMetricSnapshot, right: AccountMetricSnapshot): number {
  const delta = Date.parse(right.syncedAt) - Date.parse(left.syncedAt);
  if (delta !== 0) return delta;
  if (left.platform === right.platform) return 0;
  return left.platform < right.platform ? -1 : 1;
}

export class SnapshotStore {
  readonly #filePath: string;
  readonly #now: () => Date;
  #cache: AccountMetricSnapshot[] | null = null;
  #writeQueue: Promise<void> = Promise.resolve();
  #tempCounter = 0;

  constructor(options: SnapshotStoreOptions) {
    if (!options || typeof options.filePath !== "string" || options.filePath.length === 0) {
      throw new SnapshotStoreError("invalid_options", "filePath is required");
    }
    this.#filePath = options.filePath;
    this.#now = options.now ?? (() => new Date());
  }

  async save(snapshot: AccountMetricSnapshot): Promise<void> {
    const normalized = normalizeSnapshot(snapshot);
    const operation = this.#writeQueue.then(async () => {
      const current = await this.#read();
      const next = current.map(cloneSnapshot);
      const index = next.findIndex((existing) => existing.platform === normalized.platform);
      if (index >= 0) {
        next[index] = normalized;
      } else {
        next.push(normalized);
      }
      await this.#persist(next);
      this.#cache = next;
    });
    this.#writeQueue = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  }

  async list(query: SnapshotQuery = {}): Promise<AccountMetricSnapshot[]> {
    await this.#writeQueue;
    let snapshots = await this.#read();
    if (query.platform !== undefined) {
      snapshots = snapshots.filter((snapshot) => snapshot.platform === query.platform);
    }
    const sorted = [...snapshots].sort(compareSnapshots);
    if (query.limit !== undefined) {
      if (!Number.isFinite(query.limit) || query.limit <= 0) return [];
      return sorted.slice(0, Math.floor(query.limit)).map(cloneSnapshot);
    }
    return sorted.map(cloneSnapshot);
  }

  async latestByPlatform(): Promise<Partial<Record<PlatformId, AccountMetricSnapshot>>> {
    await this.#writeQueue;
    const snapshots = await this.#read();
    const latest: Partial<Record<PlatformId, AccountMetricSnapshot>> = {};
    for (const snapshot of snapshots) {
      const existing = latest[snapshot.platform];
      if (!existing || Date.parse(snapshot.syncedAt) >= Date.parse(existing.syncedAt)) {
        latest[snapshot.platform] = snapshot;
      }
    }
    const result: Partial<Record<PlatformId, AccountMetricSnapshot>> = {};
    for (const [platform, snapshot] of Object.entries(latest)) {
      result[platform as PlatformId] = cloneSnapshot(snapshot);
    }
    return result;
  }

  async #read(): Promise<AccountMetricSnapshot[]> {
    if (this.#cache) return this.#cache;

    let raw: string;
    try {
      raw = await fs.readFile(this.#filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        this.#cache = [];
        return this.#cache;
      }
      throw new SnapshotStoreError("read_failed", "unable to read snapshot file");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new SnapshotStoreError("corrupt_json", "snapshot file is not valid JSON");
    }

    if (parsed === null || typeof parsed !== "object") {
      throw new SnapshotStoreError("invalid_format", "snapshot file must contain an object");
    }
    const record = parsed as { version?: unknown; snapshots?: unknown };
    if (record.version !== FILE_VERSION) {
      throw new SnapshotStoreError("unsupported_version", "unsupported snapshot file version");
    }
    if (!Array.isArray(record.snapshots)) {
      throw new SnapshotStoreError("invalid_format", "snapshots must be an array");
    }

    this.#cache = record.snapshots.map((entry) => normalizeSnapshot(entry as AccountMetricSnapshot));
    return this.#cache;
  }

  async #persist(snapshots: AccountMetricSnapshot[]): Promise<void> {
    const directory = path.dirname(this.#filePath);
    await fs.mkdir(directory, { recursive: true });

    const tempPath = `${this.#filePath}.${process.pid}.${this.#tempCounter++}.tmp`;
    const payload = `${JSON.stringify({ version: FILE_VERSION, snapshots }, null, 2)}\n`;
    try {
      await fs.writeFile(tempPath, payload, "utf8");
      await fs.rename(tempPath, this.#filePath);
    } catch {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
      throw new SnapshotStoreError("write_failed", "unable to persist snapshot file");
    }
  }
}
