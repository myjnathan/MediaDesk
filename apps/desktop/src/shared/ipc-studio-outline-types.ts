import type { OutlineDocument } from "../../../../packages/core/src/studio/outline.ts";

export type {
  OutlineDocument,
  OutlineHeading,
  OutlineMoveErrorCode,
  OutlineMoveResult,
  OutlineStats,
} from "../../../../packages/core/src/studio/outline.ts";
export { moveSection } from "../../../../packages/core/src/studio/outline.ts";

export interface StudioOutlineRequest {
  draftId?: string;
  markdown?: string;
}

export type StudioOutlineResponse = OutlineDocument;
