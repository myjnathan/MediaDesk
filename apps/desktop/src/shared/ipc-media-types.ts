import type { MediaAssetView, MediaSearchFilter } from "../../../../packages/core/src/media/types.ts";

export type { MediaAssetView, MediaSearchFilter } from "../../../../packages/core/src/media/types.ts";
export type { CaretSelection } from "../../../../packages/core/src/media/markdown.ts";
export {
  escapeAltText,
  insertImageAt,
} from "../../../../packages/core/src/media/markdown.ts";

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
