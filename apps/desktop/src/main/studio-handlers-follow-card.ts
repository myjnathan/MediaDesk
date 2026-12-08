import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  countDarkModules,
  planFollowCard,
  type FollowCardOptions,
  type FollowCardPlan,
  type FollowCardPreset,
} from "../../../../packages/core/src/studio/follow-card.ts";
import { renderFollowCardHtml } from "../../../../packages/core/src/studio/follow-card-render.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { IpcErrorCode } from "../shared/ipc-channels.ts";
import { captureFollowCard } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const FOLLOW_FOLDER = "关注卡片";
const FOLLOW_TAGS = ["关注卡片"];

function readOptions(payload: Record<string, unknown>): FollowCardOptions {
  const options: FollowCardOptions = {
    payload: payload.payload as string,
    preset: payload.preset as FollowCardPreset,
    theme: payload.theme as StudioTheme,
    caption: payload.caption as string,
  };
  if (payload.handle !== undefined) options.handle = payload.handle as string;
  if (payload.tagline !== undefined) options.tagline = payload.tagline as string;
  return options;
}

type Prepared =
  | { ok: true; card: FollowCardPlan; tokens: Record<string, string> }
  | { ok: false; code: IpcErrorCode; message?: string };

async function resolveImage(
  context: StudioInputContext,
  id: string,
): Promise<string | "missing" | "unavailable"> {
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
    return `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`;
  } catch {
    return "missing";
  }
}

async function prepare(
  context: StudioInputContext,
  payload: Record<string, unknown>,
): Promise<Prepared> {
  const options = readOptions(payload);
  for (const field of ["avatarAssetId", "logoAssetId"] as const) {
    const id = payload[field];
    if (id === undefined) continue;
    if (typeof id !== "string" || id.trim().length === 0) {
      return { ok: false, code: "INVALID_PAYLOAD" };
    }
    const image = await resolveImage(context, id);
    if (image === "unavailable") return { ok: false, code: "INTERNAL_ERROR" };
    if (image === "missing") return { ok: false, code: "MEDIA_ASSET_MISSING" };
    if (field === "avatarAssetId") options.avatarDataUrl = image;
    else options.logoDataUrl = image;
  }
  let tokens: Record<string, string>;
  try {
    tokens = loadThemeTokens(context.rendererDir, options.theme);
  } catch {
    return { ok: false, code: "RENDER_FAILED" };
  }
  const planned = planFollowCard(options, tokens);
  if (!planned.ok) return { ok: false, code: "INVALID_PAYLOAD", message: planned.message };
  return { ok: true, card: planned.card, tokens };
}

function view(card: FollowCardPlan, html: string, pngDataUrl?: string) {
  return {
    width: card.width,
    height: card.height,
    preset: card.preset,
    theme: card.theme,
    caption: card.caption.text,
    captionTruncated: card.caption.truncated,
    handle: card.handle.text,
    handleTruncated: card.handle.truncated,
    tagline: card.tagline.text,
    taglineTruncated: card.tagline.truncated,
    matrixSize: card.qr.size,
    moduleCount: countDarkModules(card),
    quietZone: card.quietZone,
    contrastRatio: card.palette.contrastRatio,
    contrastRepaired: card.palette.repaired,
    logo: card.logo ? { x: card.logo.x, y: card.logo.y, size: card.logo.size } : null,
    html,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createFollowCardHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    const card = prepared.card;
    try {
      const html = renderFollowCardHtml(card, { theme: card.theme, tokens: prepared.tokens });
      if (!context.captureCardHtml) return ok(view(card, html));
      const pngDataUrl = await captureFollowCard(
        card,
        { theme: card.theme, tokens: prepared.tokens },
        context.captureCardHtml,
      );
      return ok(view(card, html, pngDataUrl));
    } catch {
      return fail("RENDER_FAILED");
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    const card = prepared.card;
    let bytes: Uint8Array;
    try {
      const dataUrl = await captureFollowCard(
        card,
        { theme: card.theme, tokens: prepared.tokens },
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
        fileName: `follow-${card.preset}-${card.width}x${card.height}.png`,
        folder: FOLLOW_FOLDER,
        tags: [...FOLLOW_TAGS, card.preset],
        alt: card.caption.text.length > 0 ? card.caption.text : "关注卡片",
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
    "studio:follow-card-render": render,
    "studio:follow-card-save": save,
  };
}
