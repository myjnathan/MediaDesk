import type {
  BrandContrastWarning,
  BrandFontPair,
  BrandKit,
  BrandKitColors,
  BrandPalette,
  BrandPaletteColor,
  BrandThemeContrasts,
} from "../../../../packages/core/src/studio/brand-kit.ts";
import type { TokenMap } from "../../../../packages/core/src/studio/tokens.ts";

export type {
  BrandContrastRole,
  BrandContrastWarning,
  BrandFontPair,
  BrandFontPairId,
  BrandKit,
  BrandKitColorRole,
  BrandKitColors,
  BrandKitDraft,
  BrandPalette,
  BrandPaletteColor,
  BrandTheme,
  BrandThemeContrasts,
} from "../../../../packages/core/src/studio/brand-kit.ts";
export {
  BRAND_FONT_PAIRS,
  BRAND_KIT_COLOR_ROLES,
  BRAND_KIT_DEFAULT_COLORS,
  BRAND_KIT_LIMIT,
  BRAND_KIT_NAME_MAX,
} from "../../../../packages/core/src/studio/brand-kit.ts";
export type { TokenMap } from "../../../../packages/core/src/studio/tokens.ts";
export type { RgbaImage } from "../../../../packages/core/src/studio/brand-kit-png.ts";

export interface BrandKitListView {
  kits: BrandKit[];
  activeId: string | null;
  limit: number;
  fontPairs: BrandFontPair[];
}

export interface BrandKitSaveRequest {
  id?: string;
  name: string;
  colors: BrandKitColors;
  fontPairId: string;
  logoMediaId?: string;
  activate?: boolean;
  confirm?: boolean;
}

export interface BrandKitSaveResponse {
  applied: boolean;
  requiresConfirmation: boolean;
  activeId: string | null;
  kit?: BrandKit;
  theme?: TokenMap;
  colors?: BrandKitColors;
  warnings: BrandContrastWarning[];
  contrasts?: BrandThemeContrasts;
}

export interface BrandKitDeleteRequest {
  id: string;
}

export interface BrandKitDeleteResponse {
  id: string;
  removed: boolean;
  activeId: string | null;
}

export interface BrandKitExtractRequest {
  assetId: string;
  maxColors?: number;
}

export interface BrandKitExtractResponse {
  assetId: string;
  width: number;
  height: number;
  palette: BrandPalette;
  suggestedColors: BrandKitColors;
}

export interface BrandKitPreviewRequest {
  kitId?: string;
  name?: string;
  colors?: BrandKitColors;
  fontPairId?: string;
  capture?: boolean;
}

export interface BrandKitPreviewCard {
  html: string;
  pngDataUrl?: string;
}

export interface BrandKitPreviewResponse {
  kitId: string | null;
  name: string;
  fontPair: BrandFontPair;
  colors: BrandKitColors;
  theme: TokenMap;
  warnings: BrandContrastWarning[];
  contrasts: BrandThemeContrasts;
  previews: {
    quote: BrandKitPreviewCard;
    code: BrandKitPreviewCard;
    chart: BrandKitPreviewCard;
    cover: BrandKitPreviewCard;
  };
  sampledColors?: BrandPaletteColor[];
}
