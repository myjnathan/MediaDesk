import type { ReviewGrade, ReviewPassage } from "../../../../packages/core/src/review/index.ts";
export type {
  ReviewGrade,
  ReviewPassage,
  ReviewStatus,
} from "../../../../packages/core/src/review/index.ts";

export interface ReviewSavePassageRequest {
  draftId: string;
  markdown: string;
  start: number;
  end: number;
  title?: string;
}

export interface ReviewSavePassageResponse {
  passage: ReviewPassage;
}

export interface ReviewDailyResponse {
  items: ReviewPassage[];
}

export interface ReviewGradeRequest {
  id: string;
  action: ReviewGrade;
}

export interface ReviewGradeResponse {
  passage: ReviewPassage;
}
