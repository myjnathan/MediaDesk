// Top-level entry for WeChat-style article HTML import. Validation runs before
// conversion so empty or oversized input raises a typed error the IPC layer can
// map, and conversion stays deterministic and offline.

import type { ArticleConversionResult } from "./types.ts";
import {
  ArticleImportError,
  MAX_ARTICLE_HTML_BYTES,
} from "./types.ts";
import { tokenizeHtml } from "./html-tokenizer.ts";
import { tokensToMarkdown } from "./html-to-markdown.ts";

export function convertArticleHtml(html: unknown): ArticleConversionResult {
  if (typeof html !== "string" || html.trim().length === 0) {
    throw new ArticleImportError("ARTICLE_IMPORT_EMPTY", "导入的文章内容为空");
  }
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > MAX_ARTICLE_HTML_BYTES) {
    throw new ArticleImportError(
      "ARTICLE_IMPORT_TOO_LARGE",
      `文章内容超出上限：${bytes} 字节 > ${MAX_ARTICLE_HTML_BYTES} 字节`,
    );
  }
  return tokensToMarkdown(tokenizeHtml(html));
}
