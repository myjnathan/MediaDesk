import type {
  TypographyCounts,
  TypographyHunk,
  TypographyRule,
  TypographyRuleId,
} from "../../../../packages/core/src/studio/typography.ts";
import type { StudioDiffHunk } from "./ipc-studio-types.ts";

export type {
  TypographyCounts,
  TypographyHunk,
  TypographyHunkKind,
  TypographyRule,
  TypographyRuleId,
} from "../../../../packages/core/src/studio/typography.ts";

export interface StudioTypographyCheckRequest {
  draftId?: string;
  markdown?: string;
  enabled?: Partial<Record<TypographyRuleId, boolean>>;
}

export interface StudioTypographyCheckResponse {
  before: string;
  after: string;
  rules: TypographyRule[];
  counts: TypographyCounts;
  hunks: TypographyHunk[];
  paragraphHunks: StudioDiffHunk[];
}

export interface StudioTypographyApplyRequest {
  draftId: string;
  markdown: string;
  acceptedHunkIds: string[];
  enabled?: Partial<Record<TypographyRuleId, boolean>>;
  title?: string;
}

export interface StudioTypographyApplyResponse {
  draftId: string;
  content: string;
  title: string;
  applied: number;
}
