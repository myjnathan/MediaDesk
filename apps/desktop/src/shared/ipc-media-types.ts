import type { MediaAssetView, MediaSearchFilter } from "../../../../packages/core/src/media/types.ts";
import type {
  IllustrationPick,
  IllustrationSection,
  IllustrationTarget,
} from "../../../../packages/core/src/studio/illustration.ts";

export type { MediaAssetView, MediaSearchFilter } from "../../../../packages/core/src/media/types.ts";
export type { CaretSelection } from "../../../../packages/core/src/media/markdown.ts";
export type {
  IllustrationPick,
  IllustrationSection,
  IllustrationTarget,
} from "../../../../packages/core/src/studio/illustration.ts";
export {
  escapeAltText,
  insertImageAt,
} from "../../../../packages/core/src/media/markdown.ts";
export {
  applyIllustrations,
} from "../../../../packages/core/src/studio/illustration.ts";

export interface MediaImportRequest {
  fileName: string;
  base64: string;
  folder?: string;
  tags?: string[];
  alt?: string;
}

export interface MediaImportResponse {
  asset: MediaAssetView;
}

export interface MediaListResponse {
  assets: MediaAssetView[];
}

export type MediaSearchRequest = MediaSearchFilter;

export interface MediaSearchResponse {
  assets: MediaAssetView[];
}

export interface MediaUpdateMetaRequest {
  id: string;
  folder?: string;
  tags?: string[];
  alt?: string;
}

export interface MediaUpdateMetaResponse {
  asset: MediaAssetView;
}

export interface MediaDeleteRequest {
  id: string;
}

export interface MediaDeleteResponse {
  deleted: true;
}

export interface IllustrationPickView extends IllustrationPick {
  fileUrl: string;
  width: number;
  height: number;
}

export interface IllustrationSuggestionView {
  sectionIndex: number;
  heading: string;
  sectionStart: number;
  sectionEnd: number;
  picks: IllustrationPickView[];
}

export interface MediaSuggestIllustrationsRequest {
  markdown: string;
  target: IllustrationTarget;
  limit?: number;
  allowRepeat?: boolean;
}

export interface MediaSuggestIllustrationsResponse {
  target: IllustrationTarget;
  limit: number;
  allowRepeat: boolean;
  sections: IllustrationSection[];
  suggestions: IllustrationSuggestionView[];
}
