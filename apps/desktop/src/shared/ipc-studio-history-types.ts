import type { HistorySource } from "../../../../packages/core/src/history/index.ts";
import { HISTORY_SOURCE_LABELS } from "../../../../packages/core/src/history/index.ts";
import type { StudioDiffHunk } from "./ipc-studio-types.ts";

export { HISTORY_SOURCE_LABELS };
export type { HistorySource };

export interface StudioHistoryVersionView {
  id: string;
  title: string;
  source: HistorySource;
  wordCount: number;
  createdAt: string;
}

export interface StudioHistoryListRequest {
  draftId: string;
}

export interface StudioHistoryListResponse {
  draftId: string;
  versions: StudioHistoryVersionView[];
}

export interface StudioHistoryPreviewRequest {
  draftId: string;
  snapshotId: string;
}

export interface StudioHistoryPreviewResponse {
  draftId: string;
  snapshotId: string;
  source: HistorySource;
  snapshotTitle: string;
  snapshotWordCount: number;
  currentWordCount: number;
  hunks: StudioDiffHunk[];
}

export interface StudioHistorySnapshotRequest {
  draftId: string;
  source?: "manual-checkpoint";
}

export interface StudioHistorySnapshotResponse {
  draftId: string;
  captured: boolean;
  version: StudioHistoryVersionView | null;
  versions: StudioHistoryVersionView[];
}

export interface StudioHistoryRestoreRequest {
  draftId: string;
  snapshotId: string;
}

export interface StudioHistoryRestoreResponse {
  status: "restored" | "no-change";
  draftId: string;
  title: string;
  content: string;
  version: StudioHistoryVersionView;
  versions: StudioHistoryVersionView[];
}
