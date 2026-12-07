import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { GuardrailCardPage, GuardrailFinding } from "../../../../packages/core/src/studio/guardrail.ts";
import type { StyleFinding, StyleStats } from "../../../../packages/core/src/studio/style-check.ts";
export type {
  StyleCheckCode,
  StyleCheckSeverity,
  StyleFinding,
  StyleStats,
} from "../../../../packages/core/src/studio/style-check.ts";
import type { TitleScoreReport } from "../../../../packages/core/src/studio/title-score.ts";
export type {
  TitleDimensionKey,
  TitleFinding,
  TitleFindingCode,
  TitleFindingSeverity,
  TitleScoreDimension,
  TitleScoreReport,
  TitleSuggestion,
  TitleSuggestionId,
} from "../../../../packages/core/src/studio/title-score.ts";
import type { MediaWarning } from "../../../../packages/core/src/studio/media-rewrite.ts";
import type { TweetWarning } from "../../../../packages/core/src/studio/tweet.ts";
import type { LayoutPresetId, LayoutSettings } from "../../../../packages/core/src/studio/layout-presets.ts";
import type { MarkdownBlock } from "../../../../packages/core/src/studio/markdown.ts";
import type { ChannelVariant } from "../../../../packages/core/src/studio/channel-variants.ts";
import type {
  QuoteCardAlign,
  QuoteCardRatio,
} from "../../../../packages/core/src/studio/quote-card.ts";
import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";
import type { BacklinkMention, UnlinkedMention } from "../../../../packages/core/src/links/index.ts";
import type { IpcErrorCode } from "./ipc-channels.ts";

export type { BacklinkMention, UnlinkedMention } from "../../../../packages/core/src/links/index.ts";
export type { QuoteCardAlign, QuoteCardRatio } from "../../../../packages/core/src/studio/quote-card.ts";
export {
  QUOTE_CARD_RATIOS,
  QUOTE_CARD_ALIGNS,
  QUOTE_CARD_PADDING_BOUNDS,
  QUOTE_CARD_PADDING_PRESETS,
  QUOTE_CARD_DEFAULT_PADDING,
} from "../../../../packages/core/src/studio/quote-card.ts";
export * from "./ipc-studio-cover-types.ts";
export * from "./ipc-studio-collage-types.ts";
export * from "./ipc-studio-history-types.ts";
export * from "./ipc-studio-code-card-types.ts";
export * from "./ipc-studio-thread-types.ts";
export * from "./ipc-studio-outline-types.ts";
export * from "./ipc-studio-mockup-types.ts";
export * from "./ipc-studio-interactive-types.ts";
export * from "./ipc-studio-bulk-types.ts";

export type StudioAction = "save" | "rewrite" | "undo" | "redo";

export type StudioChatRole = "user" | "assistant";

export interface StudioChatTurn {
  role: StudioChatRole;
  content: string;
}

export type StudioDiffHunkKind = "replace" | "insert" | "delete";

export interface StudioDiffHunk {
  id: string;
  kind: StudioDiffHunkKind;
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
}

export interface StudioDiffProposal {
  base: string;
  proposed: string;
  hunks: StudioDiffHunk[];
}

export interface StudioEditRequest {
  draftId: string;
  action: StudioAction;
  message?: string;
  selection?: string;
  markdown?: string;
  title?: string;
  history?: StudioChatTurn[];
}

export interface StudioEditResponse {
  draftId: string;
  content: string;
  title: string;
  canUndo: boolean;
  canRedo: boolean;
  reply?: string;
  diff?: StudioDiffProposal;
}

export interface StudioApplyDiffRequest {
  draftId: string;
  baseContent: string;
  proposedContent: string;
  acceptedHunkIds: string[];
  title?: string;
}

export interface StudioCardPageView {
  index: number;
  width: number;
  height: number;
  html: string;
  pngDataUrl?: string;
}

export interface StudioCardRenderRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
}

export interface StudioCardRenderResponse {
  theme: StudioTheme;
  pages: StudioCardPageView[];
  captured: boolean;
}

export interface StudioWechatRenderRequest {
  markdown: string;
  title?: string;
  theme: StudioTheme;
  presetId?: LayoutPresetId;
  layout?: unknown;
  interactive?: unknown;
}

export interface StudioWechatRenderResponse {
  theme: StudioTheme;
  html: string;
  presetId: LayoutPresetId;
  layout: LayoutSettings;
  blocks: MarkdownBlock[];
}

export interface StudioGuardrailRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export interface StudioGuardrailResponse {
  platform: DraftTargetPlatform;
  ok: boolean;
  findings: GuardrailFinding[];
  counts: { block: number; warn: number };
}

export interface StudioStyleCheckRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
}

export interface StudioStyleCheckResponse {
  findings: StyleFinding[];
  stats: StyleStats;
}

export interface StudioTitleScoreRequest {
  title: string;
}

export type StudioTitleScoreResponse = TitleScoreReport;

export interface StudioPushRequest {
  draftId: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export interface StudioPushResponse {
  draftId: string;
  platform: DraftTargetPlatform;
  mode: "drafts";
  autoPublish: false;
  remoteDraftId?: string;
  url?: string;
}

export interface StudioCopyWechatRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
  presetId?: LayoutPresetId;
  layout?: unknown;
  interactive?: unknown;
}

export interface StudioCopyWechatResponse {
  copied: true;
  html: string;
  warnings: GuardrailFinding[];
}

export interface StudioExportCardsRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
  scale: 1 | 2;
  format: "png" | "zip";
}

export type StudioExportCardsResponse =
  | {
      cancelled: false;
      directory: string;
      files: string[];
      zipPath?: string;
      pageCount: number;
      scale: 1 | 2;
    }
  | { cancelled: true };

export interface StudioRevealExportRequest {
  path: string;
}

export interface StudioRevealExportResponse {
  revealed: true;
}

export type DraftBatchStatus =
  | "pushed"
  | "copy_required"
  | "guardrail_blocked"
  | "session_expired"
  | "human_action_required"
  | "session_not_ready"
  | "push_not_configured"
  | "draft_unsupported"
  | "failed";

export interface StudioPushBatchResult {
  platform: DraftTargetPlatform;
  status: DraftBatchStatus;
  remoteDraftId?: string;
  url?: string;
  warnings?: MediaWarning[];
  errorCode?: IpcErrorCode;
}

export interface StudioPushBatchRequest {
  draftId: string;
  platforms: DraftTargetPlatform[];
  cardPages?: GuardrailCardPage[];
}

export interface StudioPushBatchResponse {
  draftId: string;
  results: StudioPushBatchResult[];
}

export interface XCopyCompliantTweetRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
}

export interface XCopyCompliantTweetResponse {
  copied: true;
  text: string;
  composerUrl: string;
  warnings: TweetWarning[];
}

export interface StudioVariantRequest {
  draftId: string;
  platform: DraftTargetPlatform;
}

export interface StudioVariantSaveRequest {
  draftId: string;
  platform: DraftTargetPlatform;
  title: string;
  body: string;
}

export interface StudioVariantResponse {
  variant: ChannelVariant | null;
}

export interface StudioVariantSaveResponse {
  variant: ChannelVariant;
}

export interface StudioVariantRemoveResponse {
  removed: boolean;
}

export interface LinksBacklinksRequest {
  draftId: string;
}

export interface LinksBacklinksResponse {
  draftId: string;
  draftTitle: string;
  backlinks: BacklinkMention[];
}

export interface LinksUnlinkedRequest {
  draftId: string;
}

export interface LinksUnlinkedResponse {
  draftId: string;
  mentions: UnlinkedMention[];
}

export interface LinksConvertRequest {
  draftId: string;
  targetId: string;
  start: number;
  end: number;
  expectedText: string;
}

export interface LinksConvertResponse {
  draftId: string;
  markdown: string;
  start: number;
  end: number;
  inserted: string;
}

export interface StudioQuoteCardOptions {
  text: string;
  ratio: QuoteCardRatio;
  theme: StudioTheme;
  align: QuoteCardAlign;
  padding?: number;
  author?: string;
  source?: string;
}

export type StudioQuoteCardRenderRequest = StudioQuoteCardOptions;

export interface StudioQuoteCardRenderResponse {
  width: number;
  height: number;
  ratio: QuoteCardRatio;
  theme: StudioTheme;
  align: QuoteCardAlign;
  padding: number;
  fontSize: number;
  lineHeight: number;
  lines: string[];
  lineCount: number;
  truncated: boolean;
  attribution: string;
  html: string;
  pngDataUrl?: string;
}

export type StudioQuoteCardSaveRequest = StudioQuoteCardOptions;

export interface StudioQuoteCardSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}

export interface StudioNewsletterPreviewRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  subject: string;
  preheader?: string;
  theme: StudioTheme;
}

export interface StudioNewsletterPreviewResponse {
  subject: string;
  preheader: string;
  theme: StudioTheme;
  heading: string;
  blocks: MarkdownBlock[];
  html: string;
  text: string;
  cidIds: string[];
}

export type StudioNewsletterExportRequest = StudioNewsletterPreviewRequest;

export type StudioNewsletterExportResponse =
  | { cancelled: false; directory: string; files: string[] }
  | { cancelled: true };
