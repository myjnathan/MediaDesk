import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildQuoteCard,
  renderQuoteCardHtml,
  type QuoteCard,
  type QuoteCardAlign,
  type QuoteCardOptions,
  type QuoteCardRatio,
} from "../../../../packages/core/src/studio/quote-card.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import { captureQuoteCard } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

function readOptions(payload: Record<string, unknown>): QuoteCardOptions {
  const options: QuoteCardOptions = {
    text: payload.text as string,
    ratio: payload.ratio as QuoteCardRatio,
    theme: payload.theme as StudioTheme,
    align: payload.align as QuoteCardAlign,
  };
  if (payload.padding !== undefined) options.padding = payload.padding as number;
  if (payload.author !== undefined) options.author = payload.author as string;
  if (payload.source !== undefined) options.source = payload.source as string;
  return options;
}

function view(card: QuoteCard, html: string, pngDataUrl?: string) {
  return {
    width: card.width,
    height: card.height,
    ratio: card.ratio,
    theme: card.theme,
    align: card.align,
    padding: card.padding,
    fontSize: card.fontSize,
    lineHeight: card.lineHeight,
    lines: card.lines,
    lineCount: card.lineCount,
    truncated: card.truncated,
    attribution: card.attribution,
    html,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createQuoteCardHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const built = buildQuoteCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const html = renderQuoteCardHtml(card, { theme: card.theme, tokens });
      if (!context.captureCardHtml) return ok(view(card, html));
      const pngDataUrl = await captureQuoteCard(
        card,
        { theme: card.theme, tokens },
        context.captureCardHtml,
      );
      return ok(view(card, html, pngDataUrl));
    } catch {
      return fail("RENDER_FAILED");
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const built = buildQuoteCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    let bytes: Uint8Array;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const dataUrl = await captureQuoteCard(
        card,
        { theme: card.theme, tokens },
        context.captureCardHtml,
      );
      bytes = decodePngDataUrl(dataUrl);
    } catch {
      return fail("RENDER_FAILED");
    }
    try {
      const before = await context.mediaLibrary.listAssets();
      const asset = await context.mediaLibrary.importImage({
        bytes,
        fileName: `quote-${card.ratio}-${card.width}x${card.height}.png`,
        folder: "金句卡片",
        tags: ["金句", card.ratio],
        alt: card.attribution.length > 0 ? card.attribution : "金句卡片",
      });
      return ok({ asset, deduped: before.some((item) => item.id === asset.id) });
    } catch (error) {
      if (error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD") {
        return fail("INVALID_PAYLOAD");
      }
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:quote-card-render": render,
    "studio:quote-card-save": save,
  };
}
