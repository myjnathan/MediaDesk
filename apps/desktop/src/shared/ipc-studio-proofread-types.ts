import type {
  ProofreadHunk,
  ProofreadIgnoreEntry,
  ProofreadReport,
} from "../../../../packages/core/src/studio/proofread.ts";

export type {
  ProofreadFinding,
  ProofreadHunk,
  ProofreadIgnoreEntry,
  ProofreadReport,
} from "../../../../packages/core/src/studio/proofread.ts";

export interface ProofreadScanRequest {
  markdown: string;
  /** Optional: supplies the per-draft ignore whitelist. */
  draftId?: string;
}

export interface ProofreadScanResponse extends ProofreadReport {
  ignored: ProofreadIgnoreEntry[];
}

export interface ProofreadApplyRequest {
  draftId: string;
  markdown: string;
  hunks: ProofreadHunk[];
}

export interface ProofreadApplyResponse {
  draftId: string;
  content: string;
  title: string;
  applied: number;
  report: ProofreadScanResponse;
}

export interface ProofreadIgnoreRequest {
  draftId: string;
  ruleId: string;
  term: string;
  ignored: boolean;
}

export interface ProofreadIgnoreResponse {
  draftId: string;
  ignored: ProofreadIgnoreEntry[];
}
