import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { ArticleImportError } from "../../../../packages/core/src/import/index.ts";
import { convertArticleHtml } from "../../../../packages/core/src/import/index.ts";
import type {
  ArticleImportCreateResponse,
  ArticleImportPreviewResponse,
  IpcResult,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

function readHtml(payload: unknown): string | null {
  if (!isRecord(payload)) return null;
  return typeof payload.html === "string" ? payload.html : null;
}

function mapArticleImportError(error: unknown): IpcResult<never> {
  if (error instanceof ArticleImportError) {
    if (error.code === "ARTICLE_IMPORT_EMPTY") return fail("ARTICLE_IMPORT_EMPTY", error.message);
    return fail("ARTICLE_IMPORT_TOO_LARGE", error.message);
  }
  if (error instanceof MediaDeskRuntimeError && error.code === "invalid_payload") {
    return fail("INVALID_PAYLOAD");
  }
  return fail("INTERNAL_ERROR");
}

export function createArticleImportHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  return {
    "studio:article-import-preview": async (payload) => {
      const html = readHtml(payload);
      if (html === null) return fail("INVALID_PAYLOAD");
      try {
        const converted = convertArticleHtml(html);
        return ok<ArticleImportPreviewResponse>({
          title: converted.title,
          markdown: converted.markdown,
          counts: converted.counts,
          warnings: converted.warnings,
          images: converted.images,
        });
      } catch (error) {
        return mapArticleImportError(error);
      }
    },

    "studio:article-import-create": async (payload) => {
      const html = readHtml(payload);
      if (html === null) return fail("INVALID_PAYLOAD");
      if (!deps.runtime) return fail("INTERNAL_ERROR");
      try {
        const converted = convertArticleHtml(html);
        const draft = await deps.runtime.createDraft({
          title: converted.title.length > 0 ? converted.title : undefined,
          markdown: converted.markdown,
        });
        return ok<ArticleImportCreateResponse>({ draft });
      } catch (error) {
        return mapArticleImportError(error);
      }
    },
  };
}
