export {
  INTERACTIVE_MIN_SLIDES,
  INTERACTIVE_MAX_SLIDES,
  INTERACTIVE_MAX_BLOCKS,
  INTERACTIVE_DEFAULT_PADDING,
  INTERACTIVE_DEFAULT_RADIUS,
} from "../../../../packages/core/src/studio/wechat-interactive.ts";

export type StudioInteractiveKind = "gallery" | "reveal" | "popup";

export interface StudioInteractiveSlideView {
  assetId: string;
  caption: string;
  previewDataUrl: string;
}

export interface StudioInteractiveGalleryView {
  kind: "gallery";
  padding: number;
  radius: number;
  slides: StudioInteractiveSlideView[];
}

export interface StudioInteractiveTextView {
  kind: "reveal" | "popup";
  title: string;
  body: string;
}

export type StudioInteractiveBlockView =
  | StudioInteractiveGalleryView
  | StudioInteractiveTextView;

export interface StudioWechatInteractiveRequest {
  draftId: string;
  action?: "load" | "save";
  blocks?: unknown;
}

export interface StudioWechatInteractiveResponse {
  draftId: string;
  blocks: StudioInteractiveBlockView[];
}
