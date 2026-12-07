import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  CodeLanguage,
  CodeTokenKind,
} from "../../../../packages/core/src/studio/code-highlight.ts";
import type { CodeCardRatio } from "../../../../packages/core/src/studio/code-card.ts";
import type { MediaAssetView } from "../../../../packages/core/src/media/types.ts";

export type { CodeLanguage, CodeTokenKind, CodeCardRatio };

export {
  CODE_LANGUAGES,
  CODE_LANGUAGE_LABELS,
} from "../../../../packages/core/src/studio/code-highlight.ts";
export {
  CODE_CARD_RATIOS,
  CODE_CARD_PADDING_BOUNDS,
  CODE_CARD_PADDING_PRESETS,
  CODE_CARD_DEFAULT_PADDING,
  parseCodeCardSelection,
  type CodeCardSelection,
} from "../../../../packages/core/src/studio/code-card.ts";

export interface StudioCodeCardOptions {
  code: string;
  language: CodeLanguage;
  ratio: CodeCardRatio;
  theme: StudioTheme;
  padding?: number;
  lineNumbers?: boolean;
  filename?: string;
  windowChrome?: boolean;
  draftId?: string;
}

export type StudioCodeCardRenderRequest = StudioCodeCardOptions;

export interface StudioCodeCardTokenView {
  kind: CodeTokenKind;
  text: string;
}

export interface StudioCodeCardLineView {
  text: string;
  tokens: StudioCodeCardTokenView[];
}

export interface StudioCodeCardRenderResponse {
  width: number;
  height: number;
  ratio: CodeCardRatio;
  theme: StudioTheme;
  language: CodeLanguage;
  padding: number;
  fontSize: number;
  lineHeight: number;
  lineCount: number;
  lineNumbers: boolean;
  filename: string;
  windowChrome: boolean;
  headerHeight: number;
  lines: StudioCodeCardLineView[];
  html: string;
  pngDataUrl?: string;
}

export type StudioCodeCardSaveRequest = StudioCodeCardOptions;

export interface StudioCodeCardSaveResponse {
  asset: MediaAssetView;
  deduped: boolean;
}
