import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { FollowCardOptions, FollowCardPreset } from "../../../../packages/core/src/studio/follow-card.ts";

export type { FollowCardOptions, FollowCardPreset } from "../../../../packages/core/src/studio/follow-card.ts";
export {
  FOLLOW_CARD_PRESETS,
  buildFollowCardLayout,
  countDarkModules,
} from "../../../../packages/core/src/studio/follow-card.ts";

// The payload carries library asset ids; the main process resolves them to data
// URLs so the renderer never has to read files from disk.
export interface StudioFollowCardRequest extends FollowCardOptions {
  avatarAssetId?: string;
  logoAssetId?: string;
}

export type StudioFollowCardRenderRequest = StudioFollowCardRequest;

export interface StudioFollowCardLogoRect {
  x: number;
  y: number;
  size: number;
}

export interface StudioFollowCardRenderResponse {
  width: number;
  height: number;
  preset: FollowCardPreset;
  theme: StudioTheme;
  caption: string;
  captionTruncated: boolean;
  handle: string;
  handleTruncated: boolean;
  tagline: string;
  taglineTruncated: boolean;
  matrixSize: number;
  moduleCount: number;
  quietZone: number;
  contrastRatio: number;
  contrastRepaired: boolean;
  logo: StudioFollowCardLogoRect | null;
  html: string;
  pngDataUrl?: string;
}

export type StudioFollowCardSaveRequest = StudioFollowCardRequest;

export interface StudioFollowCardSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}
