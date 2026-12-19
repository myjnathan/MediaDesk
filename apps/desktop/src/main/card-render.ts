// Main-process studio:render-card handler. Shares the auto-media page builder
// with export so preview and exported PNGs derive from identical HTML inputs.

import { plainText } from "../../../../packages/core/src/studio/markdown.ts";
import { cardPhotoPattern, renderCardHtmlPages } from "../../../../packages/core/src/studio/card-renderer.ts";
import { CardImageError } from "./card-images.ts";
import { buildStudioCardPages, readCardVisualOptions } from "./card-media.ts";
import { resolveDraftSource } from "./studio-guardrail.ts";
import {
  StudioRequestError,
  fail,
  isRecord,
  isTheme,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createCardRenderHandler(context: StudioInputContext): StudioHandler {
  return async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    if (!isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    if (payload.subtitle !== undefined && typeof payload.subtitle !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    const visuals = readCardVisualOptions(payload);
    if (!visuals) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const { pages, imageSources } = await buildStudioCardPages(context, {
        markdown: source.markdown,
        ...(source.title !== undefined ? { title: source.title } : {}),
        ...(typeof payload.subtitle === "string" ? { subtitle: payload.subtitle } : {}),
        theme,
        visuals,
      });
      const htmls = renderCardHtmlPages(pages, { theme, tokens, imageSources });
      const views = [];
      for (const [index, page] of pages.entries()) {
        const html = htmls[index]!;
        const sourceText = (page.kind === "cover" ? page.title ?? "" : plainText(page.blocks))
          .replace(cardPhotoPattern(), "【图片】")
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/\*\*([^*]+)\*\*/g, "$1");
        const view: {
          sourceText: string;
          index: number;
          width: number;
          height: number;
          html: string;
          pngDataUrl?: string;
        } = { index: page.index, width: page.width, height: page.height, html, sourceText };
        if (context.captureCardHtml) {
          view.pngDataUrl = await context.captureCardHtml(html, {
            index: page.index,
            width: page.width,
            height: page.height,
          });
        }
        views.push(view);
      }
      return ok({
        theme,
        pages: views,
        captured: context.captureCardHtml !== undefined,
      });
    } catch (error) {
      if (error instanceof CardImageError) return fail("MEDIA_ASSET_MISSING", error.message);
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("RENDER_FAILED");
    }
  };
}
