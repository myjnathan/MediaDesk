import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import { decodePngDataUrl } from "../../../../packages/core/src/studio/export.ts";
import {
  buildMockup,
  renderMockupHtml,
  type Mockup,
  type MockupBackground,
  type MockupCanvas,
  type MockupFocus,
  type MockupFrame,
  type MockupSource,
} from "../../../../packages/core/src/studio/mockup.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type {
  StudioMockupRenderResponse,
  StudioMockupSaveResponse,
} from "../shared/ipc-studio-types.ts";
import { captureMockup } from "./card-capture.ts";
import {
  fail,
  isRecord,
  loadThemeTokens,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

const MOCKUP_FOLDER = "截图样机";
const MOCKUP_TAGS = ["截图样机"];

type PrepareFailureCode = "MOCKUP_INVALID_OPTION" | "INTERNAL_ERROR";

type Prepared =
  | { ok: true; mockup: Mockup }
  | { ok: false; code: PrepareFailureCode; message?: string };

async function resolveSource(
  context: StudioInputContext,
  assetId: string,
): Promise<{ ok: true; source: MockupSource } | { ok: false; code: PrepareFailureCode; message?: string }> {
  if (!context.mediaLibrary) return { ok: false, code: "INTERNAL_ERROR" };
  let assets;
  try {
    assets = await context.mediaLibrary.listAssets();
  } catch {
    return { ok: false, code: "INTERNAL_ERROR" };
  }
  const asset = assets.find((item) => item.id === assetId);
  if (!asset) {
    return {
      ok: false,
      code: "MOCKUP_INVALID_OPTION",
      message: `image asset ${assetId} was not found`,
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
      code: "MOCKUP_INVALID_OPTION",
      message: `image asset ${assetId} could not be read`,
    };
  }
  return {
    ok: true,
    source: {
      dataUrl: `data:${asset.mime};base64,${Buffer.from(file.bytes).toString("base64")}`,
      width: asset.width,
      height: asset.height,
    },
  };
}

async function prepare(
  context: StudioInputContext,
  payload: Record<string, unknown>,
): Promise<Prepared> {
  if (typeof payload.assetId !== "string" || payload.assetId.trim().length === 0) {
    return { ok: false, code: "MOCKUP_INVALID_OPTION", message: "assetId is required" };
  }
  const resolved = await resolveSource(context, payload.assetId);
  if (!resolved.ok) return resolved;
  const built = buildMockup({
    source: resolved.source,
    frame: payload.frame as MockupFrame,
    canvas: payload.canvas as MockupCanvas,
    background: payload.background as MockupBackground,
    theme: payload.theme as StudioTheme,
    ...(payload.padding !== undefined ? { padding: payload.padding as number } : {}),
    ...(payload.radius !== undefined ? { radius: payload.radius as number } : {}),
    ...(payload.shadow !== undefined ? { shadow: payload.shadow as number } : {}),
    ...(payload.tilt !== undefined ? { tilt: payload.tilt as number } : {}),
    ...(payload.focus !== undefined ? { focus: payload.focus as MockupFocus } : {}),
    ...(payload.url !== undefined ? { url: payload.url as string } : {}),
    ...(payload.caption !== undefined ? { caption: payload.caption as string } : {}),
  });
  if (!built.ok) return { ok: false, code: built.code, message: built.message };
  return { ok: true, mockup: built.mockup };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function rect(geometry: { x: number; y: number; width: number; height: number }) {
  return {
    x: round2(geometry.x),
    y: round2(geometry.y),
    width: round2(geometry.width),
    height: round2(geometry.height),
  };
}

function view(mockup: Mockup, html: string, pngDataUrl?: string): StudioMockupRenderResponse {
  return {
    width: mockup.width,
    height: mockup.height,
    frame: mockup.frame,
    canvas: mockup.canvas,
    background: mockup.background,
    theme: mockup.theme,
    padding: mockup.padding,
    radius: mockup.radius,
    shadow: mockup.shadow,
    tilt: mockup.tilt,
    focus: mockup.focus,
    url: mockup.url,
    caption: mockup.caption,
    geometry: {
      outer: rect(mockup.geometry.outer),
      screen: rect(mockup.geometry.screen),
      chrome: mockup.geometry.chrome ? rect(mockup.geometry.chrome) : null,
      foot: mockup.geometry.foot ? rect(mockup.geometry.foot) : null,
      caption: rect(mockup.geometry.caption),
      bezel: mockup.geometry.bezel,
    },
    crop: {
      ...rect(mockup.crop),
      scale: round2(mockup.crop.scale),
      scaledWidth: round2(mockup.crop.scaledWidth),
      scaledHeight: round2(mockup.crop.scaledHeight),
    },
    sourceWidth: mockup.source.width,
    sourceHeight: mockup.source.height,
    previewDataUrl: mockup.source.dataUrl,
    html,
    ...(pngDataUrl !== undefined ? { pngDataUrl } : {}),
  };
}

export function createMockupHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const render: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("MOCKUP_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    const mockup = prepared.mockup;
    try {
      const tokens = loadThemeTokens(context.rendererDir, mockup.theme);
      const html = renderMockupHtml(mockup, { theme: mockup.theme, tokens });
      if (payload.capture === false || !context.captureCardHtml) return ok(view(mockup, html));
      const pngDataUrl = await captureMockup(
        mockup,
        { theme: mockup.theme, tokens },
        context.captureCardHtml,
      );
      return ok(view(mockup, html, pngDataUrl));
    } catch {
      return fail("RENDER_FAILED");
    }
  };

  const save: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("MOCKUP_INVALID_OPTION");
    const prepared = await prepare(context, payload);
    if (!prepared.ok) return fail(prepared.code, prepared.message);
    if (!context.captureCardHtml) return fail("RENDER_FAILED");
    if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
    const mockup = prepared.mockup;
    let bytes: Uint8Array;
    try {
      const tokens = loadThemeTokens(context.rendererDir, mockup.theme);
      const dataUrl = await captureMockup(
        mockup,
        { theme: mockup.theme, tokens },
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
        fileName: `mockup-${mockup.frame}-${mockup.canvas}-${Math.round(mockup.width)}x${Math.round(mockup.height)}.png`,
        folder: MOCKUP_FOLDER,
        tags: [...MOCKUP_TAGS],
        alt: "截图样机",
      });
      const response: StudioMockupSaveResponse = {
        asset,
        deduped: before.some((item) => item.id === asset.id),
      };
      return ok(response);
    } catch (error) {
      if (error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD") {
        return fail("MOCKUP_INVALID_OPTION");
      }
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:mockup-render": render,
    "studio:mockup-save": save,
  };
}
