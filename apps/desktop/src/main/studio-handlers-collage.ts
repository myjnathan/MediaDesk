import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildCollage,
  renderCollageHtml,
  type Collage,
  type CollageCanvasRatio,
  type CollageFit,
  type CollageFocus,
  type CollageImageSource,
  type CollagePreset,
} from "../../../../packages/core/src/studio/collage.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  StudioCollageCellView,
  StudioCollageRenderResponse,
} from "../shared/ipc-studio-types.ts";
import { captureCollage } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const COLLAGE_FOLDER = "拼版";
const COLLAGE_TAGS = ["拼版"];

interface CellInput {
  assetId: string;
  fit?: CollageFit;
  focus?: CollageFocus;
  caption?: string;
}

function readImages(value: unknown): CellInput[] | null {
  if (!Array.isArray(value)) return null;
  const images: CellInput[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    if (typeof item.assetId !== "string" || item.assetId.trim().length === 0) return null;
    const input: CellInput = { assetId: item.assetId };
    if (item.fit !== undefined) input.fit = item.fit as CollageFit;
    if (item.focus !== undefined) input.focus = item.focus as CollageFocus;
    if (item.caption !== undefined) input.caption = item.caption as string;
    images.push(input);
  }
  return images;
}

type Resolved =
  | { ok: true; sources: CollageImageSource[] }
  | { ok: false; code: "COLLAGE_INVALID_OPTION" | "INTERNAL_ERROR" | "RENDER_FAILED"; message?: string };

async function resolveSources(context: StudioInputContext, images: CellInput[]): Promise<Resolved> {
  if (!context.mediaLibrary) return { ok: false, code: "INTERNAL_ERROR" };
  let assets;
  try {
    assets = await context.mediaLibrary.listAssets();
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const sources: CollageImageSource[] = [];
  for (const input of images) {
    const asset = byId.get(input.assetId);
    if (!asset) {
      return {
        ok: false,
        code: "COLLAGE_INVALID_OPTION",
        message: `image asset ${input.assetId} was not found`,
      };
    }
    let file;
    try {
      file = await context.readMediaAsset(asset.fileUrl);
    } catch {
      file = null;
    }
    if (!file) {
      return {
        ok: false,
        code: "COLLAGE_INVALID_OPTION",
        message: `image asset ${input.assetId} could not be read`,
      };
    }
    sources.push({
      dataUrl: `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`,
      width: asset.width,
      height: asset.height,
      ...(input.fit !== undefined ? { fit: input.fit } : {}),
      ...(input.focus !== undefined ? { focus: input.focus } : {}),
      ...(input.caption !== undefined ? { caption: input.caption } : {}),
    });
  }
  return { ok: true, sources };
}

type Prepared =
  | { ok: true; collage: Collage }
  | { ok: false; code: "COLLAGE_INVALID_OPTION" | "INTERNAL_ERROR" | "RENDER_FAILED"; message?: string };

async function prepare(context: StudioInputContext, payload: Record<string, unknown>): Promise<Prepared> {
  const images = readImages(payload.images);
  if (!images) {
    return { ok: false, code: "COLLAGE_INVALID_OPTION", message: "images must be an array of asset ids" };
  }
  const resolved = await resolveSources(context, images);
  if (!resolved.ok) return resolved;
  const built = buildCollage({
    images: resolved.sources,
    preset: payload.preset as CollagePreset,
    canvasRatio: payload.canvasRatio as CollageCanvasRatio,
    theme: payload.theme as StudioTheme,
    ...(payload.gutter !== undefined ? { gutter: payload.gutter as number } : {}),
    ...(payload.padding !== undefined ? { padding: payload.padding as number } : {}),
  });
  if (!built.ok) return { ok: false, code: built.code, message: built.message };
  return { ok: true, collage: built.collage };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function view(collage: Collage, html: string, pngDataUrl?: string): StudioCollageRenderResponse {
  const cells: StudioCollageCellView[] = collage.cells.map((cell) => ({
    index: cell.index,
    x: round2(cell.x),
    y: round2(cell.y),
    width: round2(cell.width),
    height: round2(cell.height),
    fit: cell.fit,
    focus: cell.focus,
    caption: cell.caption,
    sourceWidth: cell.source.width,
    sourceHeight: cell.source.height,
    previewDataUrl: cell.source.dataUrl,
  }));
  return {
    width: collage.width,
    height: collage.height,
    preset: collage.preset,
    canvasRatio: collage.canvasRatio,
    gutter: collage.gutter,
    padding: collage.padding,
    columns: collage.columns,
    rows: collage.rows,
    theme: collage.theme,
    cells,
    html,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createCollageHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("COLLAGE_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    const collage = prepared.collage;
    try {
      const tokens = loadThemeTokens(context.rendererDir, collage.theme);
      const html = renderCollageHtml(collage, { theme: collage.theme, tokens });
      if (payload.capture === false || !context.captureCardHtml) return ok(view(collage, html));
      const pngDataUrl = await captureCollage(
        collage,
        { theme: collage.theme, tokens },
        context.captureCardHtml,
      );
      return ok(view(collage, html, pngDataUrl));
    } catch {
      return fail("RENDER_FAILED");
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("COLLAGE_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    const collage = prepared.collage;
    let bytes: Uint8Array;
    try {
      const tokens = loadThemeTokens(context.rendererDir, collage.theme);
      const dataUrl = await captureCollage(
        collage,
        { theme: collage.theme, tokens },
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
        fileName: `collage-${collage.preset}-${Math.round(collage.width)}x${Math.round(collage.height)}.png`,
        folder: COLLAGE_FOLDER,
        tags: [...COLLAGE_TAGS],
        alt: "图片拼版",
      });
      return ok({ asset, deduped: before.some((item) => item.id === asset.id) });
    } catch (error) {
      if (error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD") {
        return fail("COLLAGE_INVALID_OPTION");
      }
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:collage-render": render,
    "studio:collage-save": save,
  };
}
