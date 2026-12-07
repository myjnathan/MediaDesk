import {
  buildInteractiveBlocks,
  type InteractiveResolvedSlide,
  type WechatInteractiveBlock,
  type WechatInteractiveDraft,
} from "../../../../packages/core/src/studio/wechat-interactive.ts";
import type {
  StudioInteractiveBlockView,
  StudioWechatInteractiveResponse,
} from "../shared/ipc-studio-types.ts";
import {
  fail,
  isRecord,
  nonEmptyString,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const STORAGE_PREFIX = "studio/interactive/";

function interactiveStorageKey(draftId: string): string {
  const safe = draftId.replace(/[^A-Za-z0-9_-]/g, "_");
  return `${STORAGE_PREFIX}${safe}.json`;
}

type AssetIndex = Map<string, { id: string; fileUrl: string; alt: string; mime: string }>;

/** `null` means no media library is wired; `"unavailable"` surfaces a
 *  listAssets() failure so callers report INTERNAL_ERROR instead of silently
 *  returning empty previews. */
async function assetIndex(
  context: StudioInputContext,
): Promise<AssetIndex | null | "unavailable"> {
  if (!context.mediaLibrary) return null;
  try {
    const assets = await context.mediaLibrary.listAssets();
    return new Map(assets.map((asset) => [asset.id, asset]));
  } catch {
    return "unavailable";
  }
}

export type InteractiveResolution =
  | { ok: true; blocks: WechatInteractiveBlock[] }
  | {
      ok: false;
      code: "INTERACTIVE_INVALID_BLOCK" | "INTERACTIVE_ASSET_MISSING" | "INTERNAL_ERROR";
      message?: string;
    };

async function resolveDrafts(
  context: StudioInputContext,
  drafts: WechatInteractiveDraft[],
): Promise<InteractiveResolution> {
  const needsAssets = drafts.some((draft) => draft.kind === "gallery");
  const resolved = needsAssets ? await assetIndex(context) : null;
  if (resolved === "unavailable") return { ok: false, code: "INTERNAL_ERROR" };
  const index = resolved;
  if (needsAssets && index === null) return { ok: false, code: "INTERNAL_ERROR" };
  const blocks: WechatInteractiveBlock[] = [];
  for (const draft of drafts) {
    if (draft.kind !== "gallery") {
      blocks.push({ kind: draft.kind, title: draft.title, body: draft.body });
      continue;
    }
    const slides: InteractiveResolvedSlide[] = [];
    for (const slide of draft.slides) {
      const asset = index?.get(slide.assetId);
      if (!asset) {
        return {
          ok: false,
          code: "INTERACTIVE_ASSET_MISSING",
          message: `image asset ${slide.assetId} was not found`,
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
          code: "INTERACTIVE_ASSET_MISSING",
          message: `image asset ${slide.assetId} could not be read`,
        };
      }
      slides.push({
        assetId: slide.assetId,
        src: `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`,
        alt: slide.caption ?? asset.alt,
        ...(slide.caption !== undefined ? { caption: slide.caption } : {}),
      });
    }
    blocks.push({
      kind: "gallery",
      slides,
      padding: draft.padding ?? 16,
      radius: draft.radius ?? 12,
    });
  }
  return { ok: true, blocks };
}

/** Parse a composer payload and resolve every gallery slide to a self-contained
 *  data URL so pasted WeChat HTML keeps working offline. */
export async function resolveInteractiveBlocks(
  context: StudioInputContext,
  value: unknown,
): Promise<InteractiveResolution> {
  const parsed = buildInteractiveBlocks(value);
  if (!parsed.ok) return { ok: false, code: parsed.code, message: parsed.message };
  return resolveDrafts(context, parsed.drafts);
}

function toViews(
  drafts: WechatInteractiveDraft[],
  index: AssetIndex | null,
): StudioInteractiveBlockView[] {
  return drafts.map((draft) => {
    if (draft.kind !== "gallery") {
      return { kind: draft.kind, title: draft.title, body: draft.body };
    }
    return {
      kind: "gallery",
      padding: draft.padding ?? 16,
      radius: draft.radius ?? 12,
      slides: draft.slides.map((slide) => ({
        assetId: slide.assetId,
        caption: slide.caption ?? "",
        previewDataUrl: index?.get(slide.assetId)?.fileUrl ?? "",
      })),
    };
  });
}

export function createInteractiveHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const handler: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId) return fail("INVALID_PAYLOAD");
    const action = payload.action === undefined ? "load" : payload.action;
    if (action !== "load" && action !== "save") return fail("INVALID_PAYLOAD");
    if (!context.storage) return fail("INTERNAL_ERROR");
    const index = await assetIndex(context);
    if (index === "unavailable") return fail("INTERNAL_ERROR");

    if (action === "load") {
      let raw: unknown = null;
      try {
        raw = await context.storage.readJson(interactiveStorageKey(draftId));
      } catch {
        return fail("INTERACTIVE_INVALID_BLOCK");
      }
      let drafts: WechatInteractiveDraft[] = [];
      if (raw !== null) {
        const parsed = buildInteractiveBlocks(raw);
        if (!parsed.ok) return fail(parsed.code, parsed.message);
        drafts = parsed.drafts;
      }
      const response: StudioWechatInteractiveResponse = {
        draftId,
        blocks: toViews(drafts, index),
      };
      return ok(response);
    }

    const parsed = buildInteractiveBlocks(payload.blocks);
    if (!parsed.ok) return fail(parsed.code, parsed.message);
    const needsAssets = parsed.drafts.some((draft) => draft.kind === "gallery");
    if (needsAssets && index === null) return fail("INTERNAL_ERROR");
    for (const draft of parsed.drafts) {
      if (draft.kind !== "gallery") continue;
      for (const slide of draft.slides) {
        if (!index?.has(slide.assetId)) {
          return fail(
            "INTERACTIVE_ASSET_MISSING",
            `image asset ${slide.assetId} was not found`,
          );
        }
      }
    }
    try {
      await context.storage.writeJson(interactiveStorageKey(draftId), parsed.drafts);
    } catch {
      return fail("INTERNAL_ERROR");
    }
    const response: StudioWechatInteractiveResponse = {
      draftId,
      blocks: toViews(parsed.drafts, index),
    };
    return ok(response);
  };

  return { "studio:wechat-interactive": handler };
}
