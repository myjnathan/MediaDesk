import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  CoverAlign,
  CoverFocus,
  WechatCoverRatio,
} from "../../../../packages/core/src/studio/cover.ts";

export type { CoverAlign, CoverFocus, WechatCoverRatio } from "../../../../packages/core/src/studio/cover.ts";
export {
  COVER_ALIGNS,
  COVER_SCRIM_BOUNDS,
  COVER_DEFAULT_SCRIM,
} from "../../../../packages/core/src/studio/cover.ts";

export interface StudioCoverRequest {
  title: string;
  subtitle?: string;
  align: CoverAlign;
  theme: StudioTheme;
  scrimStrength?: number;
  focus: CoverFocus;
  baseImageId?: string;
}

export interface StudioCoverPreview {
  ratio: WechatCoverRatio;
  width: number;
  height: number;
  html: string;
  pngDataUrl?: string;
}

export interface StudioCoverRenderResponse {
  usedFallback: boolean;
  source: { width: number; height: number } | null;
  focus: CoverFocus;
  previews: StudioCoverPreview[];
}

export type StudioCoverSaveRequest = StudioCoverRequest;

export interface StudioCoverSavedItem {
  ratio: WechatCoverRatio;
  asset: MediaAssetView;
  deduped: boolean;
}

export interface StudioCoverSaveResponse {
  covers: StudioCoverSavedItem[];
}
