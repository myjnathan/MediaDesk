import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  CollageCanvasRatio,
  CollageFit,
  CollageFocus,
  CollagePreset,
} from "../../../../packages/core/src/studio/collage.ts";

export type {
  CollageCanvasRatio,
  CollageFit,
  CollageFocus,
  CollagePreset,
} from "../../../../packages/core/src/studio/collage.ts";

export {
  COLLAGE_PRESETS,
  COLLAGE_CANVAS_RATIOS,
  COLLAGE_GUTTER_BOUNDS,
  COLLAGE_PADDING_BOUNDS,
  COLLAGE_DEFAULT_GUTTER,
  COLLAGE_DEFAULT_PADDING,
  COLLAGE_MIN_IMAGES,
  COLLAGE_MAX_IMAGES,
} from "../../../../packages/core/src/studio/collage.ts";

export interface StudioCollageImageInput {
  assetId: string;
  fit?: CollageFit;
  focus?: CollageFocus;
  caption?: string;
}

export interface StudioCollageRequest {
  images: StudioCollageImageInput[];
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  gutter?: number;
  padding?: number;
  theme: StudioTheme;
  capture?: boolean;
}

export interface StudioCollageCellView {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  fit: CollageFit;
  focus: CollageFocus;
  caption: string;
  sourceWidth: number;
  sourceHeight: number;
  previewDataUrl: string;
}

export interface StudioCollageRenderResponse {
  width: number;
  height: number;
  preset: CollagePreset;
  canvasRatio: CollageCanvasRatio;
  gutter: number;
  padding: number;
  columns: number;
  rows: number;
  theme: StudioTheme;
  cells: StudioCollageCellView[];
  html: string;
  pngDataUrl?: string;
}

export type StudioCollageSaveRequest = StudioCollageRequest;

export interface StudioCollageSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}
