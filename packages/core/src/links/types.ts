// Cross-draft wiki-link index types. Fully local and deterministic: the parser
// and scanners read draft markdown only, never the network or an LLM.

export type LinksErrorCode = "INVALID_PAYLOAD" | "NOT_FOUND";

export class LinksError extends Error {
  readonly code: LinksErrorCode;

  constructor(code: LinksErrorCode, message: string) {
    super(`LinksError: ${code}: ${message}`);
    this.name = "LinksError";
    this.code = code;
  }
}

export interface WikiLink {
  /** Offset of the opening `[[` in the source markdown. */
  start: number;
  /** Offset just past the closing `]]`. */
  end: number;
  /** Raw target text (draft id or draft title), trimmed. */
  target: string;
  /** Alias after `|`, trimmed, or null when absent/empty. */
  label: string | null;
  /** Exact matched source slice. */
  raw: string;
}

export interface LinkableDraft {
  id: string;
  title: string;
  markdown: string;
}

export interface BacklinkMention {
  draftId: string;
  draftTitle: string;
  start: number;
  end: number;
  target: string;
  label: string | null;
  context: string;
}

export interface UnlinkedMention {
  draftId: string;
  draftTitle: string;
  start: number;
  end: number;
  text: string;
  context: string;
}

export interface ConvertMentionInput {
  start: number;
  end: number;
  expectedText: string;
  targetId: string;
}

export interface ConvertMentionResult {
  markdown: string;
  start: number;
  end: number;
  inserted: string;
}
