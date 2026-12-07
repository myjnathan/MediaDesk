import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  ContentMixReport,
  MixSuggestion,
  MixTarget,
} from "../../../../packages/core/src/schedule/content-mix.ts";
import type { ContentMixState } from "../../../../packages/core/src/schedule/content-mix-store.ts";
import type { ScheduleItem, UpcomingSlot } from "../../../../packages/core/src/schedule/types.ts";

export interface ContentMixGetRequest {
  platform: DraftTargetPlatform;
  windowDays?: number;
}

export interface ContentMixResponse {
  state: ContentMixState;
  report: ContentMixReport;
}

export interface ContentMixSaveRequest {
  platform: DraftTargetPlatform;
  targets: MixTarget[];
  windowDays?: number;
}

export interface ContentMixAssignRequest {
  platform: DraftTargetPlatform;
  draftId: string;
  categoryId: string | null;
  windowDays?: number;
}

export interface ContentMixSuggestRequest {
  platform: DraftTargetPlatform;
  windowDays?: number;
}

export interface ContentMixSuggestResponse extends ContentMixResponse {
  suggestion: MixSuggestion | null;
  eligibleDraftIds: string[];
  openSlots: UpcomingSlot[];
}

export interface ContentMixFillRequest {
  platform: DraftTargetPlatform;
  categoryId: string;
  windowDays?: number;
}

export interface ContentMixFillResponse extends ContentMixResponse {
  queued: ScheduleItem[];
  eligibleCount: number;
}
