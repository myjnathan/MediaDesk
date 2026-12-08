import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildChartCard,
  type ChartCard,
  type ChartCardOptions,
  type ChartNumberFormat,
  type ChartRatio,
  type ChartType,
} from "../../../../packages/core/src/studio/chart-card.ts";
import { renderChartCardHtml, renderChartCardSvg, deriveSeriesPalette } from "../../../../packages/core/src/studio/chart-render.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import { captureChartCard } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const CHART_CARD_FOLDER = "图表卡片";

function readFormat(value: unknown): Partial<ChartNumberFormat> | undefined {
  if (!isRecord(value)) return undefined;
  const format: Partial<ChartNumberFormat> = {};
  if (typeof value.thousands === "boolean") format.thousands = value.thousands;
  if (typeof value.percent === "boolean") format.percent = value.percent;
  if (typeof value.unit === "string") format.unit = value.unit;
  if (typeof value.decimals === "number") format.decimals = value.decimals;
  return format;
}

function readOptions(payload: Record<string, unknown>): ChartCardOptions {
  const options: ChartCardOptions = {
    data: payload.data as string,
    chartType: payload.chartType as ChartType,
    ratio: payload.ratio as ChartRatio,
    theme: payload.theme as StudioTheme,
  };
  if (payload.title !== undefined) options.title = payload.title as string;
  if (payload.subtitle !== undefined) options.subtitle = payload.subtitle as string;
  if (payload.source !== undefined) options.source = payload.source as string;
  const format = readFormat(payload.format);
  if (format) options.format = format;
  return options;
}

function isProvenanceValid(payload: Record<string, unknown>): boolean {
  return payload.draftId === undefined || typeof payload.draftId === "string";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function view(card: ChartCard, html: string, svg: string, colors: string[], pngDataUrl?: string) {
  return {
    width: card.width,
    height: card.height,
    chartType: card.chartType,
    ratio: card.ratio,
    theme: card.theme,
    title: card.title,
    subtitle: card.subtitle,
    source: card.source,
    total: card.total,
    data: card.data,
    plot: card.plot,
    axisTicks: card.axisTicks,
    bars: card.bars,
    points: card.points,
    slices: card.slices,
    legend: card.legend,
    labels: card.labels,
    colors,
    html,
    svg,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createChartCardHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isProvenanceValid(payload)) return fail("INVALID_PAYLOAD");
    const built = buildChartCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const colors = deriveSeriesPalette(tokens, Math.max(1, card.legend.length));
      const svg = renderChartCardSvg(card, { theme: card.theme, tokens });
      const html = renderChartCardHtml(card, { theme: card.theme, tokens });
      if (!context.captureCardHtml) return ok(view(card, html, svg, colors));
      const pngDataUrl = await captureChartCard(card, { theme: card.theme, tokens }, context.captureCardHtml);
      return ok(view(card, html, svg, colors, pngDataUrl));
    } catch (error) {
      return fail("RENDER_FAILED", errorMessage(error));
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isProvenanceValid(payload)) return fail("INVALID_PAYLOAD");
    const built = buildChartCard(readOptions(payload));
    if (!built.ok) return fail("INVALID_PAYLOAD", built.message);
    const card = built.card;
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    let bytes: Uint8Array;
    try {
      const tokens = loadThemeTokens(context.rendererDir, card.theme);
      const dataUrl = await captureChartCard(card, { theme: card.theme, tokens }, context.captureCardHtml);
      bytes = decodePngDataUrl(dataUrl);
    } catch (error) {
      return fail("RENDER_FAILED", errorMessage(error));
    }
    try {
      const before = await context.mediaLibrary.listAssets();
      const asset = await context.mediaLibrary.importImage({
        bytes,
        fileName: `chart-${card.chartType}-${card.width}x${card.height}.png`,
        folder: CHART_CARD_FOLDER,
        tags: ["图表", card.chartType],
        alt: card.title.length > 0 ? card.title : "数据图表卡片",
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
    "studio:chart-card-render": render,
    "studio:chart-card-save": save,
  };
}
