import fs from "node:fs/promises";
import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import {
  BRAND_FONT_PAIRS,
  BRAND_KIT_DEFAULT_COLORS,
  BRAND_KIT_LIMIT,
  BrandKitError,
  brandFontPair,
  buildBrandTheme,
  extractBrandPalette,
  isMediaAssetId,
  suggestBrandColors,
  validateBrandKitColors,
  type BrandFontPair,
  type BrandKit,
  type BrandKitColors,
  type BrandPaletteColor,
  type BrandTheme,
} from "../../../../packages/core/src/studio/brand-kit.ts";
import { decodePngToRgba } from "../../../../packages/core/src/studio/brand-kit-png.ts";
import { buildCodeCard, renderCodeCardHtml } from "../../../../packages/core/src/studio/code-card.ts";
import { buildChartCard } from "../../../../packages/core/src/studio/chart-card.ts";
import { renderChartCardHtml } from "../../../../packages/core/src/studio/chart-render.ts";
import {
  buildWechatCover,
  renderWechatCoverHtml,
} from "../../../../packages/core/src/studio/cover.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildQuoteCard,
  renderQuoteCardHtml,
} from "../../../../packages/core/src/studio/quote-card.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  BrandKitDeleteResponse,
  BrandKitExtractResponse,
  BrandKitListView,
  BrandKitPreviewCard,
  BrandKitPreviewResponse,
  BrandKitSaveResponse,
} from "../shared/ipc-studio-types.ts";
import {
  fail,
  isRecord,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

// Previews render on a neutral surface role; every visible color comes from the
// brand token map, never from the active UI theme.
const PREVIEW_THEME: StudioTheme = "apple";
const PREVIEW_QUOTE = "把复杂留给自己，把简单留给读者。";
const PREVIEW_CODE = "const kit = await brandKitStore.list();\nconsole.log(kit.activeId);";
const PREVIEW_CHART_DATA = "month,value\nJan,120\nFeb,168\nMar,210\nApr,255";
const PREVIEW_COVER_TITLE = "品牌主题 · 一键成稿";

function brandFailure(error: unknown) {
  if (error instanceof BrandKitError) return fail(error.code, error.message);
  return fail("INTERNAL_ERROR");
}

function readMaxColors(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function createBrandKitHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const list: StudioHandler = async () => {
    if (!context.brandKitStore) return fail("INTERNAL_ERROR");
    try {
      const state = await context.brandKitStore.list();
      const view: BrandKitListView = {
        kits: state.kits,
        activeId: state.activeId,
        limit: BRAND_KIT_LIMIT,
        fontPairs: [...BRAND_FONT_PAIRS],
      };
      return ok(view);
    } catch (error) {
      return brandFailure(error);
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.brandKitStore) return fail("BRAND_KIT_INVALID");
    const activate = payload.activate === true;
    const confirm = payload.confirm === true;
    let theme: BrandTheme;
    try {
      theme = buildBrandTheme(validateBrandKitColors(payload.colors));
    } catch (error) {
      return brandFailure(error);
    }
    let before;
    try {
      before = await context.brandKitStore.list();
    } catch (error) {
      return brandFailure(error);
    }
    if (activate && theme.warnings.length > 0 && !confirm) {
      // Guardrail: no write happens until the user confirms adjusted colors.
      const blocked: BrandKitSaveResponse = {
        applied: false,
        requiresConfirmation: true,
        activeId: before.activeId,
        colors: theme.colors,
        theme: theme.theme,
        warnings: theme.warnings,
        contrasts: theme.contrasts,
      };
      return ok(blocked);
    }
    let kit: BrandKit;
    try {
      kit = await context.brandKitStore.save(payload);
    } catch (error) {
      return brandFailure(error);
    }
    let activeId = before.activeId;
    if (activate) {
      try {
        const activated = await context.brandKitStore.activate(kit.id);
        activeId = activated.activeId;
      } catch (error) {
        return brandFailure(error);
      }
    }
    const response: BrandKitSaveResponse = {
      applied: activate,
      requiresConfirmation: false,
      activeId,
      kit,
      colors: theme.colors,
      theme: theme.theme,
      warnings: theme.warnings,
      contrasts: theme.contrasts,
    };
    return ok(response);
  };

  const remove: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.brandKitStore) return fail("BRAND_KIT_INVALID");
    if (typeof payload.id !== "string" || payload.id.trim().length === 0) {
      return fail("BRAND_KIT_INVALID", "brand kit id is required");
    }
    try {
      const result = await context.brandKitStore.remove(payload.id);
      const response: BrandKitDeleteResponse = result;
      return ok(response);
    } catch (error) {
      return brandFailure(error);
    }
  };

  const extract: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("BRAND_KIT_INVALID");
    if (!isMediaAssetId(payload.assetId)) {
      return fail("BRAND_KIT_INVALID", "assetId must be a media asset id");
    }
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    if (!context.sampleImageRgba) {
      return fail("BRAND_KIT_IMAGE_INVALID", "image sampling is not available");
    }
    let assetPath: string;
    try {
      assetPath = (await context.mediaLibrary.resolveAssetForUpload(payload.assetId)).path;
    } catch (error) {
      if (error instanceof MediaLibraryError && error.code === "MEDIA_ASSET_MISSING") {
        return fail("MEDIA_ASSET_MISSING");
      }
      return fail("INTERNAL_ERROR");
    }
    let bytes: Uint8Array;
    try {
      bytes = await fs.readFile(assetPath);
    } catch {
      return fail("MEDIA_ASSET_MISSING");
    }
    let rgba;
    try {
      rgba = await context.sampleImageRgba(bytes);
    } catch {
      return fail("BRAND_KIT_IMAGE_INVALID", "the logo image could not be decoded");
    }
    try {
      const palette = extractBrandPalette(rgba.data, { maxColors: readMaxColors(payload.maxColors) });
      const response: BrandKitExtractResponse = {
        assetId: payload.assetId,
        width: rgba.width,
        height: rgba.height,
        palette,
        suggestedColors: suggestBrandColors(palette),
      };
      return ok(response);
    } catch (error) {
      return brandFailure(error);
    }
  };

  const preview: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("BRAND_KIT_INVALID");
    let kit: BrandKit | null = null;
    if (payload.kitId !== undefined) {
      if (!context.brandKitStore) return fail("BRAND_KIT_NOT_FOUND");
      if (typeof payload.kitId !== "string" || payload.kitId.trim().length === 0) {
        return fail("BRAND_KIT_INVALID", "kitId must be a non-empty string");
      }
      try {
        const state = await context.brandKitStore.list();
        kit = state.kits.find((item) => item.id === payload.kitId) ?? null;
      } catch (error) {
        return brandFailure(error);
      }
      if (!kit) return fail("BRAND_KIT_NOT_FOUND");
    }
    let colors: BrandKitColors;
    let pair: BrandFontPair;
    try {
      colors =
        payload.colors !== undefined
          ? validateBrandKitColors(payload.colors)
          : kit
            ? { ...kit.colors }
            : { ...BRAND_KIT_DEFAULT_COLORS };
      const fontPairId = kit?.fontPairId ?? payload.fontPairId ?? "system";
      pair = brandFontPair(typeof fontPairId === "string" ? fontPairId : "system");
    } catch (error) {
      return brandFailure(error);
    }
    let theme: BrandTheme;
    try {
      theme = buildBrandTheme(colors);
    } catch (error) {
      return brandFailure(error);
    }
    const tokens = theme.theme;
    const fonts = { title: pair.title, body: pair.body };
    const captureEnabled = payload.capture !== false && context.captureCardHtml !== undefined;
    const capture = async (
      html: string,
      index: number,
      width: number,
      height: number,
    ): Promise<BrandKitPreviewCard> => {
      if (!captureEnabled) return { html };
      const pngDataUrl = await context.captureCardHtml!(html, { index, width, height });
      return { html, pngDataUrl };
    };

    let previews: BrandKitPreviewResponse["previews"];
    let sampledColors: BrandPaletteColor[] | undefined;
    try {
      const quote = buildQuoteCard({
        text: PREVIEW_QUOTE,
        ratio: "square",
        theme: PREVIEW_THEME,
        align: "left",
      });
      const code = buildCodeCard({
        code: PREVIEW_CODE,
        language: "ts",
        ratio: "medium",
        theme: PREVIEW_THEME,
      });
      const chart = buildChartCard({
        data: PREVIEW_CHART_DATA,
        chartType: "bar",
        ratio: "wide",
        theme: PREVIEW_THEME,
        title: "季度增长",
      });
      const cover = buildWechatCover({
        title: PREVIEW_COVER_TITLE,
        align: "left",
        theme: PREVIEW_THEME,
        focus: { x: 0.5, y: 0.5 },
      });
      if (!quote.ok || !code.ok || !chart.ok || !cover.ok) return fail("RENDER_FAILED");
      const quoteCard = quote.card;
      const codeCard = code.card;
      const chartCard = chart.card;
      const coverCard = cover.cover;
      previews = {
        quote: await capture(
          renderQuoteCardHtml(quoteCard, { theme: PREVIEW_THEME, tokens, fonts }),
          0,
          quoteCard.width,
          quoteCard.height,
        ),
        code: await capture(
          renderCodeCardHtml(codeCard, { theme: PREVIEW_THEME, tokens }),
          1,
          codeCard.width,
          codeCard.height,
        ),
        chart: await capture(
          renderChartCardHtml(chartCard, { theme: PREVIEW_THEME, tokens, fonts }),
          2,
          chartCard.width,
          chartCard.height,
        ),
        cover: await capture(
          renderWechatCoverHtml(coverCard, "hero", { theme: PREVIEW_THEME, tokens, fonts }),
          3,
          coverCard.ratios.hero.width,
          coverCard.ratios.hero.height,
        ),
      };
      const quotePng = previews.quote.pngDataUrl;
      if (quotePng) {
        try {
          const rgba = decodePngToRgba(decodePngDataUrl(quotePng));
          sampledColors = extractBrandPalette(rgba.data, { maxColors: 6 }).colors;
        } catch (error) {
          console.error("[brand-kit] sampled color extraction failed", error);
        }
      }
    } catch {
      return fail("RENDER_FAILED");
    }

    const name = kit?.name ?? (typeof payload.name === "string" && payload.name.trim() ? payload.name : "品牌预览");
    const response: BrandKitPreviewResponse = {
      kitId: kit?.id ?? null,
      name,
      fontPair: pair,
      colors: theme.colors,
      theme: theme.theme,
      warnings: theme.warnings,
      contrasts: theme.contrasts,
      previews,
      ...(sampledColors ? { sampledColors } : {}),
    };
    return ok(response);
  };

  return {
    "studio:brand-kit-list": list,
    "studio:brand-kit-save": save,
    "studio:brand-kit-delete": remove,
    "studio:brand-kit-extract-palette": extract,
    "studio:brand-kit-preview": preview,
  };
}
