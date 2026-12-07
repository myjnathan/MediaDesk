import type { GuardrailFinding } from "../../../../packages/core/src/studio/guardrail.ts";
import type { LayoutPresetId, LayoutSettings } from "../../../../packages/core/src/studio/layout-presets.ts";
import type { MarkdownBlock } from "../../../../packages/core/src/studio/markdown.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { LinkFootnote } from "../../../../packages/core/src/studio/wechat-footnotes.ts";
export type { InlineToken, LinkFootnote } from "../../../../packages/core/src/studio/wechat-footnotes.ts";
export { isWechatArticleUrl, tokenizeInline } from "../../../../packages/core/src/studio/wechat-footnotes.ts";

export interface StudioWechatRenderRequest {
  markdown: string;
  title?: string;
  theme: StudioTheme;
  presetId?: LayoutPresetId;
  layout?: unknown;
  interactive?: unknown;
  footnotes?: boolean;
}

export interface StudioWechatRenderResponse {
  theme: StudioTheme;
  html: string;
  presetId: LayoutPresetId;
  layout: LayoutSettings;
  blocks: MarkdownBlock[];
  footnotes: LinkFootnote[];
}

export interface StudioCopyWechatRequest {
  draftId?: string;
  markdown?: string;
  title?: string;
  theme: StudioTheme;
  presetId?: LayoutPresetId;
  layout?: unknown;
  interactive?: unknown;
  footnotes?: boolean;
}

export interface StudioCopyWechatResponse {
  copied: true;
  html: string;
  warnings: GuardrailFinding[];
}
