import fs from "node:fs";
import path from "node:path";
import {
  buildNewsletterEml,
  compileNewsletterHtml,
  type NewsletterAssetInput,
} from "../../../../packages/core/src/studio/newsletter.ts";
import { assetIdFromRef, isAssetRef } from "../../../../packages/core/src/media/markdown.ts";
import { MediaLibraryError } from "../../../../packages/core/src/media/types.ts";
import { parseMarkdown, type MarkdownBlock } from "../../../../packages/core/src/studio/markdown.ts";
import { slugifyFileName } from "../../../../packages/core/src/studio/export.ts";
import { resolveDraftSource, type DraftSource } from "./studio-guardrail.ts";
import {
  StudioRequestError,
  fail,
  isPlatform,
  isRecord,
  isTheme,
  loadThemeTokens,
  ok,
  rememberExportDirectory,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";
import type { StudioTheme } from "../../../../packages/core/src/studio/tokens.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";

interface NewsletterInput {
  subject: string;
  preheader: string;
  theme: StudioTheme;
  utmPlatform?: DraftTargetPlatform;
}

interface CompiledEdition {
  subject: string;
  preheader: string;
  theme: StudioTheme;
  heading: string;
  blocks: MarkdownBlock[];
  html: string;
  text: string;
  cidIds: string[];
  assets: NewsletterAssetInput[];
}

function readNewsletterInput(payload: Record<string, unknown>): NewsletterInput | null {
  if (!isTheme(payload.theme)) return null;
  if (typeof payload.subject !== "string") return null;
  const preheader = payload.preheader === undefined ? "" : payload.preheader;
  if (typeof preheader !== "string") return null;
  const input: NewsletterInput = { subject: payload.subject, preheader, theme: payload.theme };
  if (payload.utmPlatform !== undefined) {
    if (!isPlatform(payload.utmPlatform)) return null;
    input.utmPlatform = payload.utmPlatform;
  }
  return input;
}

function collectAssetIds(markdown: string): string[] {
  const ids: string[] = [];
  for (const match of markdown.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)\s*\)/g)) {
    const src = match[1] ?? "";
    if (!isAssetRef(src)) continue;
    const id = assetIdFromRef(src);
    if (id.length > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

async function loadAssets(
  context: StudioInputContext,
  ids: readonly string[],
): Promise<NewsletterAssetInput[]> {
  if (ids.length === 0) return [];
  if (!context.mediaLibrary) throw new StudioRequestError("MEDIA_ASSET_MISSING");
  const assets: NewsletterAssetInput[] = [];
  for (const id of ids) {
    let resolved;
    try {
      resolved = await context.mediaLibrary.resolveAssetForUpload(id);
    } catch (error) {
      if (error instanceof MediaLibraryError && error.code === "MEDIA_ASSET_MISSING") {
        throw new StudioRequestError("MEDIA_ASSET_MISSING");
      }
      throw error;
    }
    const bytes = await fs.promises.readFile(resolved.path);
    assets.push({
      id: resolved.id,
      mime: resolved.mime,
      fileName: resolved.fileName,
      bytes: new Uint8Array(bytes),
    });
  }
  return assets;
}

async function compileEdition(
  context: StudioInputContext,
  source: DraftSource,
  input: NewsletterInput,
): Promise<CompiledEdition> {
  const tokens = loadThemeTokens(context.rendererDir, input.theme);
  let markdown = source.markdown;
  if (input.utmPlatform && context.utmStore) {
    try {
      markdown = (await context.utmStore.tagMarkdown(source.markdown, input.utmPlatform)).markdown;
    } catch (error) {
      console.warn("Unable to apply UTM tagging to the newsletter edition.", error);
    }
  }
  const assets = await loadAssets(context, collectAssetIds(markdown));
  const compiled = compileNewsletterHtml({
    markdown,
    title: source.title,
    subject: input.subject,
    preheader: input.preheader,
    theme: input.theme,
    tokens,
    assets,
  });
  if (!compiled.ok) {
    if (compiled.code === "MEDIA_ASSET_MISSING") {
      throw new StudioRequestError("MEDIA_ASSET_MISSING");
    }
    throw new StudioRequestError("NEWSLETTER_INVALID_INPUT");
  }
  const heading =
    source.title !== undefined && source.title.trim().length > 0 ? source.title : compiled.subject;
  return {
    subject: compiled.subject,
    preheader: compiled.preheader,
    theme: compiled.theme,
    heading,
    blocks: parseMarkdown(markdown),
    html: compiled.html,
    text: compiled.text,
    cidIds: compiled.cidIds,
    assets,
  };
}

export function createNewsletterHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const preview: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const input = readNewsletterInput(payload);
    if (!input) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const edition = await compileEdition(context, source, input);
      return ok({
        subject: edition.subject,
        preheader: edition.preheader,
        theme: edition.theme,
        heading: edition.heading,
        blocks: edition.blocks,
        html: edition.html,
        text: edition.text,
        cidIds: edition.cidIds,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  const exportEdition: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const input = readNewsletterInput(payload);
    if (!input) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const edition = await compileEdition(context, source, input);
      if (!context.chooseDirectory) return fail("EXPORT_FAILED");
      const directory = await context.chooseDirectory();
      if (directory === null) return ok({ cancelled: true });

      const writer =
        context.writeFile ??
        ((filePath: string, data: Uint8Array) => fs.promises.writeFile(filePath, data));
      const resolvedDir = path.resolve(directory);
      const slug = slugifyFileName(edition.subject, "newsletter");
      const htmlPath = path.join(resolvedDir, `${slug}.html`);
      const emlPath = path.join(resolvedDir, `${slug}.eml`);
      const eml = buildNewsletterEml({
        subject: edition.subject,
        preheader: edition.preheader,
        html: edition.html,
        text: edition.text,
        assets: edition.assets,
      });
      await writer(htmlPath, new TextEncoder().encode(edition.html));
      await writer(emlPath, new TextEncoder().encode(eml));
      rememberExportDirectory(resolvedDir);
      return ok({ cancelled: false, directory: resolvedDir, files: [htmlPath, emlPath] });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EXPORT_FAILED");
    }
  };

  return {
    "studio:newsletter-preview": preview,
    "studio:newsletter-export": exportEdition,
  };
}
