import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  MockupBackground,
  MockupCanvas,
  MockupFocus,
  MockupFrame,
} from "../../../../packages/core/src/studio/mockup.ts";

export type { MockupBackground, MockupCanvas, MockupFocus, MockupFrame } from "../../../../packages/core/src/studio/mockup.ts";

export {
  MOCKUP_FRAMES,
  MOCKUP_CANVASES,
  MOCKUP_BACKGROUNDS,
  MOCKUP_PADDING_BOUNDS,
  MOCKUP_RADIUS_BOUNDS,
  MOCKUP_SHADOW_BOUNDS,
  MOCKUP_TILT_BOUNDS,
  MOCKUP_DEFAULT_PADDING,
  MOCKUP_DEFAULT_RADIUS,
  MOCKUP_DEFAULT_SHADOW,
  MOCKUP_DEFAULT_TILT,
} from "../../../../packages/core/src/studio/mockup.ts";

export interface StudioMockupRequest {
  assetId: string;
  frame: MockupFrame;
  canvas: MockupCanvas;
  background: MockupBackground;
  theme: StudioTheme;
  padding?: number;
  radius?: number;
  shadow?: number;
  tilt?: number;
  focus?: MockupFocus;
  url?: string;
  caption?: string;
  capture?: boolean;
}

export interface StudioMockupRectView {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StudioMockupCropView extends StudioMockupRectView {
  scale: number;
  scaledWidth: number;
  scaledHeight: number;
}

export interface StudioMockupGeometryView {
  outer: StudioMockupRectView;
  screen: StudioMockupRectView;
  chrome: StudioMockupRectView | null;
  foot: StudioMockupRectView | null;
  caption: StudioMockupRectView;
  bezel: number;
}

export interface StudioMockupRenderResponse {
  width: number;
  height: number;
  frame: MockupFrame;
  canvas: MockupCanvas;
  background: MockupBackground;
  theme: StudioTheme;
  padding: number;
  radius: number;
  shadow: number;
  tilt: number;
  focus: MockupFocus;
  url: string;
  caption: string;
  geometry: StudioMockupGeometryView;
  crop: StudioMockupCropView;
  sourceWidth: number;
  sourceHeight: number;
  previewDataUrl: string;
  html: string;
  pngDataUrl?: string;
}

export type StudioMockupSaveRequest = StudioMockupRequest;

export interface StudioMockupSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}
