import type {
  ArticleImageCandidate,
  ArticleImportCounts,
  ArticleImportWarning,
} from "../../../../packages/core/src/import/types.ts";
import type { DraftCreateResponse } from "./ipc-workspace-types.ts";

export type {
  ArticleImageCandidate,
  ArticleImportCounts,
  ArticleImportWarning,
} from "../../../../packages/core/src/import/types.ts";

export interface ArticleImportPreviewRequest {
  html: string;
}

export interface ArticleImportPreviewResponse {
  title: string;
  markdown: string;
  counts: ArticleImportCounts;
  warnings: ArticleImportWarning[];
  images: ArticleImageCandidate[];
}

export interface ArticleImportCreateRequest {
  html: string;
}

export type ArticleImportCreateResponse = DraftCreateResponse;
