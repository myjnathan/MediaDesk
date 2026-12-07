import { createHash, randomUUID } from "node:crypto";
import { countWords } from "../goals/word-count.ts";
import { diffParagraphs, type ParagraphHunk } from "../studio/diff.ts";

const HISTORY_SOURCES = [
  "manual-save",
  "pre-ai-apply",
  "restore-checkpoint",
  "manual-checkpoint",
] as const;

export type HistorySource = (typeof HISTORY_SOURCES)[number];

export const HISTORY_SOURCE_LABELS: Record<HistorySource, string> = {
  "manual-save": "保存",
  "pre-ai-apply": "AI 前",
  "restore-checkpoint": "恢复前",
  "manual-checkpoint": "手动版本",
};

export interface VersionSnapshot {
  id: string;
  draftId: string;
  title: string;
  markdown: string;
  contentHash: string;
  source: HistorySource;
  wordCount: number;
  createdAt: string;
}

export interface HistoryRetention {
  countCap: number;
  ageCapDays: number;
}

const HISTORY_RETENTION_BOUNDS = {
  countCap: { min: 1, max: 200 },
  ageCapDays: { min: 1, max: 3650 },
} as const;

const HISTORY_DEFAULT_RETENTION: HistoryRetention = {
  countCap: 50,
  ageCapDays: 30,
};

const DAY_MS = 86_400_000;

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  const resolved = typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
  return Math.min(max, Math.max(min, resolved));
}

export function clampRetention(policy: Partial<HistoryRetention> = {}): HistoryRetention {
  return {
    countCap: clampInt(
      policy.countCap,
      HISTORY_RETENTION_BOUNDS.countCap.min,
      HISTORY_RETENTION_BOUNDS.countCap.max,
      HISTORY_DEFAULT_RETENTION.countCap,
    ),
    ageCapDays: clampInt(
      policy.ageCapDays,
      HISTORY_RETENTION_BOUNDS.ageCapDays.min,
      HISTORY_RETENTION_BOUNDS.ageCapDays.max,
      HISTORY_DEFAULT_RETENTION.ageCapDays,
    ),
  };
}

export function hashMarkdown(markdown: string): string {
  return createHash("sha256").update(markdown, "utf8").digest("hex");
}

export function isHistorySource(value: unknown): value is HistorySource {
  return typeof value === "string" && (HISTORY_SOURCES as readonly string[]).includes(value);
}

export function listVersions(
  entries: readonly VersionSnapshot[],
  draftId: string,
): VersionSnapshot[] {
  return entries
    .filter((entry) => entry.draftId === draftId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

function pruneVersions(
  versions: VersionSnapshot[],
  retention: HistoryRetention,
  now: Date,
): VersionSnapshot[] {
  const cutoff = now.getTime() - retention.ageCapDays * DAY_MS;
  const retained = versions.filter(
    (version, index) => index === 0 || Date.parse(version.createdAt) >= cutoff,
  );
  return retained.slice(0, retention.countCap);
}

export interface CaptureSnapshotInput {
  draftId: string;
  title: string;
  markdown: string;
  source: HistorySource;
  now: Date;
  retention?: Partial<HistoryRetention>;
  /** Safety checkpoints (restores) must stay distinct even when the content hash repeats. */
  force?: boolean;
}

export interface CaptureSnapshotResult {
  snapshot: VersionSnapshot | null;
  versions: VersionSnapshot[];
  retention: HistoryRetention;
}

export function captureSnapshot(
  existing: readonly VersionSnapshot[],
  input: CaptureSnapshotInput,
): CaptureSnapshotResult {
  const retention = clampRetention(input.retention);
  const versions = listVersions(existing, input.draftId);
  const contentHash = hashMarkdown(input.markdown);

  if (!input.force && versions.some((version) => version.contentHash === contentHash)) {
    return { snapshot: null, versions, retention };
  }

  const snapshot: VersionSnapshot = {
    id: `snap_${randomUUID()}`,
    draftId: input.draftId,
    title: input.title,
    markdown: input.markdown,
    contentHash,
    source: input.source,
    wordCount: countWords(input.markdown),
    createdAt: input.now.toISOString(),
  };
  return {
    snapshot,
    versions: pruneVersions([snapshot, ...versions], retention, input.now),
    retention,
  };
}

type HistoryFailureCode = "NOT_FOUND" | "INVALID_PAYLOAD";

export interface PreviewVersionInput {
  draftId: string;
  snapshotId: string;
  currentMarkdown: string;
}

export type PreviewVersionResult =
  | { ok: true; snapshot: VersionSnapshot; hunks: ParagraphHunk[] }
  | { ok: false; code: HistoryFailureCode };

export function previewVersion(
  entries: readonly VersionSnapshot[],
  input: PreviewVersionInput,
): PreviewVersionResult {
  if (input.draftId.trim().length === 0 || input.snapshotId.trim().length === 0) {
    return { ok: false, code: "INVALID_PAYLOAD" };
  }
  const snapshot = listVersions(entries, input.draftId).find(
    (version) => version.id === input.snapshotId,
  );
  if (!snapshot) return { ok: false, code: "NOT_FOUND" };
  return {
    ok: true,
    snapshot,
    hunks: diffParagraphs(snapshot.markdown, input.currentMarkdown),
  };
}

export interface PlanRestoreInput {
  draftId: string;
  snapshotId: string;
  currentTitle: string;
  currentMarkdown: string;
  now: Date;
  retention?: Partial<HistoryRetention>;
  persist: (versions: VersionSnapshot[]) => void | Promise<void>;
  save: (patch: { title: string; markdown: string }) => void | Promise<unknown>;
}

export type PlanRestoreResult =
  | {
      ok: true;
      status: "restored";
      snapshot: VersionSnapshot;
      checkpoint: VersionSnapshot;
      versions: VersionSnapshot[];
    }
  | { ok: true; status: "no-change"; snapshot: VersionSnapshot; versions: VersionSnapshot[] }
  | { ok: false; code: HistoryFailureCode };

export async function planRestore(
  entries: readonly VersionSnapshot[],
  input: PlanRestoreInput,
): Promise<PlanRestoreResult> {
  if (input.draftId.trim().length === 0 || input.snapshotId.trim().length === 0) {
    return { ok: false, code: "INVALID_PAYLOAD" };
  }
  const versions = listVersions(entries, input.draftId);
  const snapshot = versions.find((version) => version.id === input.snapshotId);
  if (!snapshot) return { ok: false, code: "NOT_FOUND" };

  // Compare content before touching storage: restoring the live content is a no-op.
  if (snapshot.markdown === input.currentMarkdown) {
    return { ok: true, status: "no-change", snapshot, versions };
  }

  const checkpointResult = captureSnapshot(versions, {
    draftId: input.draftId,
    title: input.currentTitle,
    markdown: input.currentMarkdown,
    source: "restore-checkpoint",
    now: input.now,
    retention: input.retention,
    force: true,
  });
  const checkpoint = checkpointResult.snapshot;
  if (!checkpoint) return { ok: false, code: "INVALID_PAYLOAD" };

  await input.persist(checkpointResult.versions);
  await input.save({ title: snapshot.title, markdown: snapshot.markdown });
  return {
    ok: true,
    status: "restored",
    snapshot,
    checkpoint,
    versions: checkpointResult.versions,
  };
}
