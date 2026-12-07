import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildWechatCover,
  coverRatioOrder,
  renderWechatCoverHtml,
  type CoverAlign,
  type CoverFocus,
  type CoverSourceImage,
  type WechatCover,
  type WechatCoverOptions,
} from "../../../../packages/core/src/studio/cover.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  StudioCoverPreview,
  StudioCoverSavedItem,
} from "../shared/ipc-studio-types.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const COVER_FOLDER = "公众号封面";
const COVER_TAGS = ["封面"];

function readOptions(payload: Record<string, unknown>): WechatCoverOptions {
  const options: WechatCoverOptions = {
    title: payload.title as string,
    align: payload.align as CoverAlign,
    theme: payload.theme as StudioTheme,
    focus: payload.focus as CoverFocus,
  };
  if (payload.subtitle !== undefined) options.subtitle = payload.subtitle as string;
  if (payload.scrimStrength !== undefined) options.scrimStrength = payload.scrimStrength as number;
  return options;
}

type Prepared =
  | { ok: true; cover: WechatCover }
  | {
      ok: false;
      code: "COVER_INVALID_OPTION" | "COVER_IMAGE_NOT_FOUND" | "INTERNAL_ERROR";
      message?: string;
    };

async function resolveBaseImage(
  context: StudioInputContext,
  id: string,
): Promise<CoverSourceImage | "missing" | "unavailable"> {
  if (!context.mediaLibrary) return "unavailable";
  let assets;
  try {
    assets = await context.mediaLibrary.listAssets();
  } catch {
    return "unavailable";
  }
  const asset = assets.find((item) => item.id === id);
  if (!asset) return "missing";
  try {
    const file = await context.readMediaAsset(asset.fileUrl);
    if (!file) return "missing";
    return {
      dataUrl: `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`,
      width: asset.width,
      height: asset.height,
    };
  } catch {
    return "missing";
  }
}

async function prepare(
  context: StudioInputContext,
  payload: Record<string, unknown>,
): Promise<Prepared> {
  const baseImageId = payload.baseImageId;
  if (baseImageId !== undefined) {
    if (typeof baseImageId !== "string" || baseImageId.trim().length === 0) {
      return { ok: false, code: "COVER_INVALID_OPTION" };
    }
  }
  const options = readOptions(payload);
  if (typeof baseImageId === "string") {
    const image = await resolveBaseImage(context, baseImageId);
    if (image === "unavailable") return { ok: false, code: "INTERNAL_ERROR" };
    if (image === "missing") return { ok: false, code: "COVER_IMAGE_NOT_FOUND" };
    options.image = image;
  }
  const built = buildWechatCover(options);
  if (!built.ok) {
    return { ok: false, code: "COVER_INVALID_OPTION", message: built.message };
  }
  return { ok: true, cover: built.cover };
}

export function createCoverHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("COVER_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    const cover = prepared.cover;
    let tokens;
    try {
      tokens = loadThemeTokens(context.rendererDir, cover.theme);
    } catch {
      return fail("RENDER_FAILED");
    }
    const previews: StudioCoverPreview[] = [];
    for (const [index, ratio] of coverRatioOrder().entries()) {
      const spec = cover.ratios[ratio];
      const html = renderWechatCoverHtml(cover, ratio, { theme: cover.theme, tokens });
      let pngDataUrl: string | undefined;
      if (context.captureCardHtml) {
        try {
          pngDataUrl = await context.captureCardHtml(html, {
            index,
            width: spec.width,
            height: spec.height,
          });
        } catch {
          return fail("RENDER_FAILED");
        }
      }
      previews.push({
        ratio,
        width: spec.width,
        height: spec.height,
        html,
        ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
      });
    }
    return ok({
      usedFallback: cover.source === null,
      source: cover.source
        ? { width: cover.source.width, height: cover.source.height }
        : null,
      focus: cover.focus,
      previews,
    });
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("COVER_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    const cover = prepared.cover;
    let tokens;
    try {
      tokens = loadThemeTokens(context.rendererDir, cover.theme);
    } catch {
      return fail("RENDER_FAILED");
    }
    let before;
    try {
      before = await context.mediaLibrary.listAssets();
    } catch {
      return fail("INTERNAL_ERROR");
    }
    const covers: StudioCoverSavedItem[] = [];
    for (const [index, ratio] of coverRatioOrder().entries()) {
      const spec = cover.ratios[ratio];
      let bytes: Uint8Array;
      try {
        const html = renderWechatCoverHtml(cover, ratio, { theme: cover.theme, tokens });
        const dataUrl = await context.captureCardHtml(html, {
          index,
          width: spec.width,
          height: spec.height,
        });
        bytes = decodePngDataUrl(dataUrl);
      } catch {
        return fail("RENDER_FAILED");
      }
      try {
        const asset = await context.mediaLibrary.importImage({
          bytes,
          fileName: `wechat-cover-${ratio}-${spec.width}x${spec.height}.png`,
          folder: COVER_FOLDER,
          tags: [...COVER_TAGS, ratio],
          alt: cover.title,
        });
        covers.push({
          ratio,
          asset,
          deduped: before.some((item) => item.id === asset.id),
        });
      } catch (error) {
        if (error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD") {
          return fail("COVER_INVALID_OPTION");
        }
        return fail("INTERNAL_ERROR");
      }
    }
    return ok({ covers });
  };

  return {
    "studio:cover-render": render,
    "studio:cover-save": save,
  };
}
