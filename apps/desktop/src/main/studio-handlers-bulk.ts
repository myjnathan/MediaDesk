import fs from "node:fs";
import path from "node:path";
import { MediaLibraryError } from "../../../../packages/core/src/media/index.ts";
import {
  BULK_RATIOS,
  buildBulkCards,
  buildBulkZip,
  renderBulkCardHtml,
  type BulkColumnMap,
  type BulkErrorCode,
  type BulkRatio,
  type BulkRenderedCard,
} from "../../../../packages/core/src/studio/bulk-create.ts";
import { decodePngDataUrl, slugifyFileName } from "../../../../packages/core/src/studio/export.ts";
import type {
  StudioBulkPreviewCard,
  StudioBulkPreviewRequest,
} from "../shared/ipc-studio-types.ts";
import {
  fail,
  isRecord,
  isTheme,
  loadThemeTokens,
  ok,
  rememberExportDirectory,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

interface BulkRequest extends StudioBulkPreviewRequest {
  target: "zip" | "library";
}

type ReadResult =
  | { ok: true; request: BulkRequest }
  | { ok: false; code: "INVALID_PAYLOAD" };

function isBulkRatio(value: unknown): value is BulkRatio {
  return typeof value === "string" && Object.hasOwn(BULK_RATIOS, value);
}

function readColumnMap(value: unknown): BulkColumnMap | null {
  if (!isRecord(value)) return null;
  if (typeof value.title !== "string" || value.title.trim().length === 0) return null;
  if (typeof value.body !== "string" || value.body.trim().length === 0) return null;
  if (value.byline !== undefined && typeof value.byline !== "string") return null;
  const map: BulkColumnMap = { title: value.title, body: value.body };
  if (typeof value.byline === "string" && value.byline.length > 0) map.byline = value.byline;
  return map;
}

function readRequest(payload: unknown): ReadResult {
  if (!isRecord(payload)) return { ok: false, code: "INVALID_PAYLOAD" };
  if (typeof payload.csv !== "string") return { ok: false, code: "INVALID_PAYLOAD" };
  const map = readColumnMap(payload.map);
  if (!map) return { ok: false, code: "INVALID_PAYLOAD" };
  if (!isBulkRatio(payload.ratio)) return { ok: false, code: "INVALID_PAYLOAD" };
  if (!isTheme(payload.theme)) return { ok: false, code: "INVALID_PAYLOAD" };
  let target: "zip" | "library" = "zip";
  if (payload.target !== undefined) {
    if (payload.target !== "zip" && payload.target !== "library") {
      return { ok: false, code: "INVALID_PAYLOAD" };
    }
    target = payload.target;
  }
  return {
    ok: true,
    request: { csv: payload.csv, map, ratio: payload.ratio, theme: payload.theme, target },
  };
}

function mapBulkError(code: BulkErrorCode): "INVALID_CSV" | "BULK_MISSING_COLUMN" | "BULK_ROW_LIMIT" | "INVALID_PAYLOAD" {
  return code === "INVALID_BULK_OPTIONS" ? "INVALID_PAYLOAD" : code;
}

function archiveName(firstTitle: string | undefined): string {
  return `${slugifyFileName(firstTitle, "bulk-cards")}-bulk.zip`;
}

export function createBulkHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const preview: StudioHandler = async (payload) => {
    const read = readRequest(payload);
    if (!read.ok) return fail(read.code);
    const request = read.request;
    const built = buildBulkCards({
      csv: request.csv,
      map: request.map,
      ratio: request.ratio,
    });
    if (!built.ok) return fail(mapBulkError(built.code), built.message);
    let tokens;
    try {
      tokens = loadThemeTokens(context.rendererDir, request.theme);
    } catch {
      return fail("RENDER_FAILED");
    }
    const cards: StudioBulkPreviewCard[] = [];
    for (const spec of built.cards) {
      const html = renderBulkCardHtml(spec, { theme: request.theme, tokens });
      const card: StudioBulkPreviewCard = {
        index: spec.index,
        row: spec.row,
        title: spec.title,
        byline: spec.byline,
        fileName: spec.fileName,
        width: spec.width,
        height: spec.height,
        html,
      };
      if (context.captureCardHtml) {
        try {
          card.pngDataUrl = await context.captureCardHtml(html, {
            index: spec.index,
            width: spec.width,
            height: spec.height,
          });
        } catch {
          return fail("RENDER_FAILED");
        }
      }
      cards.push(card);
    }
    return ok({
      ratio: request.ratio,
      width: built.manifest.width,
      height: built.manifest.height,
      headers: built.headers,
      cards,
      manifest: built.manifest,
    });
  };

  const exportCards: StudioHandler = async (payload) => {
    const read = readRequest(payload);
    if (!read.ok) return fail(read.code);
    const request = read.request;
    const built = buildBulkCards({
      csv: request.csv,
      map: request.map,
      ratio: request.ratio,
    });
    if (!built.ok) return fail(mapBulkError(built.code), built.message);
    if (!context.captureCardHtml) return fail("EXPORT_FAILED");
    let tokens;
    try {
      tokens = loadThemeTokens(context.rendererDir, request.theme);
    } catch {
      return fail("RENDER_FAILED");
    }

    let rendered: BulkRenderedCard[];
    try {
      rendered = [];
      for (const spec of built.cards) {
        const html = renderBulkCardHtml(spec, { theme: request.theme, tokens });
        const dataUrl = await context.captureCardHtml(html, {
          index: spec.index,
          width: spec.width,
          height: spec.height,
        });
        rendered.push({ spec, png: decodePngDataUrl(dataUrl) });
      }
    } catch {
      return fail("RENDER_FAILED");
    }

    if (request.target === "library") {
      if (!context.mediaLibrary) return fail("INTERNAL_ERROR");
      try {
        const assets = [];
        for (const card of rendered) {
          assets.push(
            await context.mediaLibrary.importImage({
              bytes: card.png,
              fileName: card.spec.fileName,
              folder: "批量卡片",
              tags: ["批量卡片"],
              alt: card.spec.title,
            }),
          );
        }
        return ok({ cancelled: false, target: "library", assets, rowCount: rendered.length });
      } catch (error) {
        if (error instanceof MediaLibraryError && error.code === "INVALID_PAYLOAD") {
          return fail("INVALID_PAYLOAD");
        }
        return fail("INTERNAL_ERROR");
      }
    }

    if (!context.chooseDirectory) return fail("EXPORT_FAILED");
    try {
      const directory = await context.chooseDirectory();
      if (directory === null) return ok({ cancelled: true });
      const resolvedDir = path.resolve(directory);
      const zipPath = path.join(resolvedDir, archiveName(built.cards[0]?.title));
      const writer =
        context.writeFile ??
        ((filePath: string, data: Uint8Array) => fs.promises.writeFile(filePath, data));
      const archive = buildBulkZip(rendered, built.manifest);
      await writer(zipPath, archive);
      rememberExportDirectory(resolvedDir);
      return ok({
        cancelled: false,
        target: "zip",
        directory: resolvedDir,
        zipPath,
        fileCount: rendered.length + 1,
        rowCount: rendered.length,
      });
    } catch {
      return fail("EXPORT_FAILED");
    }
  };

  return {
    "studio:bulk-preview": preview,
    "studio:bulk-export": exportCards,
  };
}
