import type { StorageDriver } from "../storage/storage-driver.ts";
import {
  captureSnapshot,
  isHistorySource,
  listVersions,
  planRestore,
  previewVersion,
  type CaptureSnapshotInput,
  type CaptureSnapshotResult,
  type HistoryRetention,
  type PlanRestoreInput,
  type PlanRestoreResult,
  type PreviewVersionInput,
  type PreviewVersionResult,
  type VersionSnapshot,
} from "./version-history.ts";

const HISTORY_DIR = "history";
const DRAFT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

class HistoryError extends Error {
  readonly code: "INVALID_PAYLOAD" | "CORRUPT_HISTORY";

  constructor(code: "INVALID_PAYLOAD" | "CORRUPT_HISTORY", message: string) {
    super(`HistoryError: ${code}: ${message}`);
    this.name = "HistoryError";
    this.code = code;
  }
}

function historyStorageKey(draftId: string): string {
  const trimmed = draftId.trim();
  if (!DRAFT_ID_PATTERN.test(trimmed)) {
    throw new HistoryError("INVALID_PAYLOAD", `draft id ${draftId} is not a safe storage key`);
  }
  return `${HISTORY_DIR}/${trimmed}.json`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseVersion(value: unknown): VersionSnapshot {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.draftId !== "string" ||
    typeof value.title !== "string" ||
    typeof value.markdown !== "string" ||
    typeof value.contentHash !== "string" ||
    !isHistorySource(value.source) ||
    typeof value.wordCount !== "number" ||
    !Number.isFinite(value.wordCount) ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt))
  ) {
    throw new HistoryError("CORRUPT_HISTORY", "stored snapshot is malformed");
  }
  return {
    id: value.id,
    draftId: value.draftId,
    title: value.title,
    markdown: value.markdown,
    contentHash: value.contentHash,
    source: value.source,
    wordCount: value.wordCount,
    createdAt: value.createdAt,
  };
}

function parseHistoryFile(raw: unknown): VersionSnapshot[] {
  if (raw === null) return [];
  if (!isRecord(raw) || !Array.isArray(raw.versions)) {
    throw new HistoryError("CORRUPT_HISTORY", "history file has no versions array");
  }
  return raw.versions.map(parseVersion);
}

interface VersionHistoryStoreOptions {
  storage: StorageDriver;
  now?: () => Date;
  retention?: Partial<HistoryRetention>;
}

interface StoreCaptureInput {
  draftId: string;
  title: string;
  markdown: string;
  source: CaptureSnapshotInput["source"];
  force?: boolean;
}

interface StoreRestoreInput {
  draftId: string;
  snapshotId: string;
  currentTitle: string;
  currentMarkdown: string;
  save: PlanRestoreInput["save"];
}

export class VersionHistoryStore {
  readonly #storage: StorageDriver;
  readonly #now: () => Date;
  readonly #retention: Partial<HistoryRetention>;

  constructor(options: VersionHistoryStoreOptions) {
    this.#storage = options.storage;
    this.#now = options.now ?? (() => new Date());
    this.#retention = options.retention ?? {};
  }

  async list(draftId: string): Promise<VersionSnapshot[]> {
    return listVersions(await this.#read(draftId), draftId);
  }

  async capture(input: StoreCaptureInput): Promise<CaptureSnapshotResult> {
    const existing = await this.list(input.draftId);
    const result = captureSnapshot(existing, {
      draftId: input.draftId,
      title: input.title,
      markdown: input.markdown,
      source: input.source,
      force: input.force,
      now: this.#now(),
      retention: this.#retention,
    });
    if (result.snapshot) await this.#write(input.draftId, result.versions);
    return result;
  }

  async preview(input: PreviewVersionInput): Promise<PreviewVersionResult> {
    return previewVersion(await this.list(input.draftId), input);
  }

  async restore(input: StoreRestoreInput): Promise<PlanRestoreResult> {
    const existing = await this.list(input.draftId);
    return planRestore(existing, {
      draftId: input.draftId,
      snapshotId: input.snapshotId,
      currentTitle: input.currentTitle,
      currentMarkdown: input.currentMarkdown,
      save: input.save,
      now: this.#now(),
      retention: this.#retention,
      persist: (versions) => this.#write(input.draftId, versions),
    });
  }

  async #read(draftId: string): Promise<VersionSnapshot[]> {
    const raw = await this.#storage.readJson<unknown>(historyStorageKey(draftId));
    return parseHistoryFile(raw);
  }

  async #write(draftId: string, versions: VersionSnapshot[]): Promise<void> {
    await this.#storage.writeJson(historyStorageKey(draftId), { draftId, versions });
  }
}
