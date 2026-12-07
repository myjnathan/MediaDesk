import fs from "node:fs";
import path from "node:path";
import {
  buildCardPages,
  renderCardPageHtml,
  type CardPageScale,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  buildCardFileNames,
  decodePngDataUrl,
  slugifyFileName,
} from "../../../../packages/core/src/studio/export.ts";
import { createZipArchive } from "../../../../packages/core/src/studio/zip.ts";
import { compileWechatHtml } from "../../../../packages/core/src/studio/wechat-theme.ts";
import { resolveInteractiveBlocks } from "./studio-handlers-interactive.ts";
import { resolveDraftSource } from "./studio-guardrail.ts";
import {
  MAX_EXPORT_PAGES,
  StudioRequestError,
  fail,
  isInsideAllowedExport,
  isRecord,
  isTheme,
  loadThemeTokens,
  nonEmptyString,
  ok,
  readLayoutSelection,
  rememberExportDirectory,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createExportHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const copyWechat: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.footnotes !== undefined && typeof payload.footnotes !== "boolean") {
      return fail("INVALID_PAYLOAD");
    }
    const selection = readLayoutSelection(payload);
    if (!selection.ok) return fail(selection.code);
    const interactive =
      payload.interactive === undefined
        ? { ok: true as const, blocks: [] }
        : await resolveInteractiveBlocks(context, payload.interactive);
    if (!interactive.ok) return fail(interactive.code, interactive.message);
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const compiled = compileWechatHtml({
        markdown: source.markdown,
        title: source.title,
        theme,
        tokens,
        presetId: selection.presetId,
        layout: selection.layout,
        interactive: interactive.blocks,
        footnotes: payload.footnotes === true,
      });
      if (!context.clipboard) return fail("CLIPBOARD_UNAVAILABLE");
      context.clipboard.write({ text: compiled.text, html: compiled.html });
      return ok({ copied: true, html: compiled.html, warnings: compiled.warnings });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("RENDER_FAILED");
    }
  };

  const exportCards: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    if (payload.scale !== 1 && payload.scale !== 2) return fail("INVALID_PAYLOAD");
    if (payload.format !== "png" && payload.format !== "zip") return fail("INVALID_PAYLOAD");
    if (payload.subtitle !== undefined && typeof payload.subtitle !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const theme = payload.theme;
      const scale: CardPageScale = payload.scale;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const pages = buildCardPages({
        markdown: source.markdown,
        title: source.title,
        subtitle: typeof payload.subtitle === "string" ? payload.subtitle : undefined,
        theme,
        scale,
      });
      if (pages.length > MAX_EXPORT_PAGES) return fail("EXPORT_FAILED");
      if (!context.chooseDirectory || !context.captureCardHtml) return fail("EXPORT_FAILED");

      const directory = await context.chooseDirectory();
      if (directory === null) return ok({ cancelled: true });

      const writer =
        context.writeFile ??
        ((filePath: string, data: Uint8Array) => fs.promises.writeFile(filePath, data));
      const slug = slugifyFileName(source.title);
      const names = buildCardFileNames(slug, pages.length);
      const outputs: Uint8Array[] = [];
      for (const page of pages) {
        const html = renderCardPageHtml(page, { total: pages.length, theme, tokens });
        const dataUrl = await context.captureCardHtml(html, {
          index: page.index,
          width: page.width,
          height: page.height,
        });
        outputs.push(decodePngDataUrl(dataUrl));
      }

      const resolvedDir = path.resolve(directory);
      if (payload.format === "zip") {
        const zipPath = path.join(resolvedDir, `${slug}-cards.zip`);
        const archive = createZipArchive(
          pages.map((page, index) => ({ name: names[index]!, data: outputs[index]! })),
        );
        await writer(zipPath, archive);
        rememberExportDirectory(resolvedDir);
        return ok({
          cancelled: false,
          directory: resolvedDir,
          files: [zipPath],
          zipPath,
          pageCount: pages.length,
          scale,
        });
      }

      const files: string[] = [];
      for (const [index, name] of names.entries()) {
        const filePath = path.join(resolvedDir, name);
        await writer(filePath, outputs[index]!);
        files.push(filePath);
      }
      rememberExportDirectory(resolvedDir);
      return ok({
        cancelled: false,
        directory: resolvedDir,
        files,
        pageCount: pages.length,
        scale,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EXPORT_FAILED");
    }
  };

  const revealExport: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const target = nonEmptyString(payload.path);
    if (!target) return fail("INVALID_PAYLOAD");
    if (!context.revealPath || !isInsideAllowedExport(target)) {
      return fail("PATH_NOT_ALLOWED");
    }
    context.revealPath(path.resolve(target));
    return ok({ revealed: true });
  };

  return {
    "studio:copy-wechat": copyWechat,
    "studio:export-cards": exportCards,
    "studio:reveal-export": revealExport,
  };
}
