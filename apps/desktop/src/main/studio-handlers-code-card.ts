import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildCodeCard,
  renderCodeCardHtml,
  type CodeCard,
  type CodeCardOptions,
  type CodeCardRatio,
} from "../../../../packages/core/src/studio/code-card.ts";
import type { CodeLanguage } from "../../../../packages/core/src/studio/code-highlight.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import { captureCodeCard } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const CODE_CARD_FOLDER = "代码卡片";

function readOptions(payload: Record<string, unknown>): CodeCardOptions {
  const options: CodeCardOptions = {
    code: payload.code as string,
    language: payload.language as CodeLanguage,
    ratio: payload.ratio as CodeCardRatio,
    theme: payload.theme as StudioTheme,
  };
  if (payload.padding !== undefined) options.padding = payload.padding as number;
  if (payload.lineNumbers !== undefined) options.lineNumbers = payload.lineNumbers as boolean;
  if (payload.filename !== undefined) options.filename = payload.filename as string;
  if (payload.windowChrome !== undefined) options.windowChrome = payload.windowChrome as boolean;
  return options;
}

function isProvenanceValid(payload: Record<string, unknown>): boolean {
  return payload.draftId === undefined || typeof payload.draftId === "string";
}

function view(card: CodeCard, html: string, pngDataUrl?: string) {
  return {
    width: card.width,
    height: card.height,
    ratio: card.ratio,
    theme: card.theme,
    language: card.language,
    padding: card.padding,
    fontSize: card.fontSize,
    lineHeight: card.lineHeight,
    lineCount: card.lineCount,
    lineNumbers: card.lineNumbers,
    filename: card.filename,
    windowChrome: card.windowChrome,
    headerHeight: card.headerHeight,
    lines: card.lines,
    html,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createCodeCardHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isProvenanceValid(payload)) return fail("INVALID_PAYLOAD");
    const built = buildCodeCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const html = renderCodeCardHtml(card, { theme: card.theme, tokens });
      if (!context.captureCardHtml) return ok(view(card, html));
      const pngDataUrl = await captureCodeCard(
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
    if (!isRecord(payload) || !isProvenanceValid(payload)) return fail("INVALID_PAYLOAD");
    const built = buildCodeCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    let bytes: Uint8Array;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const dataUrl = await captureCodeCard(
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
        fileName: `code-${card.language}-${card.width}x${card.height}.png`,
        folder: CODE_CARD_FOLDER,
        tags: ["代码", card.language],
        alt: card.filename.length > 0 ? card.filename : "代码卡片",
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
    "studio:code-card-render": render,
    "studio:code-card-save": save,
  };
}
