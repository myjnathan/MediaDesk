// Local WeChat-style article HTML import model. Conversion is dependency-free,
// deterministic and fully offline: this domain never imports an HTTP client and
// remote image sources are only reported as candidates, never fetched.

export const MAX_ARTICLE_HTML_BYTES = 2 * 1024 * 1024;

export type ArticleImportErrorCode = "ARTICLE_IMPORT_EMPTY" | "ARTICLE_IMPORT_TOO_LARGE";

export class ArticleImportError extends Error {
  readonly code: ArticleImportErrorCode;

  constructor(code: ArticleImportErrorCode, message: string) {
    super(message);
    this.name = "ArticleImportError";
    this.code = code;
  }
}

export type ArticleImageKind = "data" | "remote" | "other";

export interface ArticleImageCandidate {
  src: string;
  kind: ArticleImageKind;
  alt: string;
  mime: string;
  byteSize: number;
  contentHash: string;
  importable: boolean;
}

export interface ArticleImportWarning {
  code: "UNKNOWN_TAG";
  tag: string;
  text: string;
  message: string;
}

export interface ArticleImportCounts {
  headings: number;
  paragraphs: number;
  images: number;
  lists: number;
  quotes: number;
  codeBlocks: number;
  links: number;
}

export interface ArticleConversionResult {
  title: string;
  markdown: string;
  counts: ArticleImportCounts;
  warnings: ArticleImportWarning[];
  images: ArticleImageCandidate[];
}
