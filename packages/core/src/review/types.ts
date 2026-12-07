// Daily Review domain types. Spaced repetition is fully local and
// deterministic: no LLM, no network, and no draft push/publish path.

export type ReviewGrade = "keep" | "master" | "discard";

export type ReviewStatus = "active" | "mastered" | "discarded";

export interface ReviewPassage {
  id: string;
  draftId: string;
  draftTitle: string;
  text: string;
  createdAt: string;
  dueAt: string;
  intervalDays: number;
  repetitions: number;
  status: ReviewStatus;
}

export type ReviewErrorCode = "INVALID_PAYLOAD" | "NOT_FOUND" | "CORRUPT_STORE";

export class ReviewError extends Error {
  readonly code: ReviewErrorCode;

  constructor(code: ReviewErrorCode, message: string) {
    super(`ReviewError: ${code}: ${message}`);
    this.name = "ReviewError";
    this.code = code;
  }
}

export const REVIEW_STORAGE_KEY = "review/passages.json";

export const MAX_PASSAGE_CHARS = 500;

export const DAILY_QUEUE_LIMIT = 10;

/** SM-2-lite intervals (days) for the 1st, 2nd, 3rd+ successful reviews. */
export const SM2_LITE_INTERVALS = [1, 3, 7] as const;
