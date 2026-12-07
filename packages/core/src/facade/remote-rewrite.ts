import type { DraftRecord } from "./media-desk-runtime.ts";

export type DraftRewriteFn = (draft: DraftRecord, instruction: string) => Promise<string>;

export interface DraftRewriteResult {
  item: DraftRecord;
  previousMarkdown: string;
}

export type DraftRewriteErrorCode =
  | "rewrite_not_configured"
  | "rewrite_failed"
  | "invalid_instruction";

export class DraftRewriteError extends Error {
  readonly code: DraftRewriteErrorCode;

  constructor(code: DraftRewriteErrorCode, message: string) {
    super(`DraftRewriteError: ${code}: ${message}`);
    this.name = "DraftRewriteError";
    this.code = code;
  }
}

export interface DraftRewriteSource {
  getDraft(draftId: string): Promise<DraftRecord>;
  saveDraft(draftId: string, patch: { markdown?: string; title?: string }): Promise<DraftRecord>;
}

const MAX_REWRITE_INSTRUCTION = 4000;

export async function rewriteDraftRecord(
  source: DraftRewriteSource,
  rewrite: DraftRewriteFn | undefined,
  draftId: string,
  instruction: string,
): Promise<DraftRewriteResult> {
  const trimmed = typeof instruction === "string" ? instruction.trim() : "";
  if (trimmed.length === 0 || trimmed.length > MAX_REWRITE_INSTRUCTION) {
    throw new DraftRewriteError(
      "invalid_instruction",
      "rewrite instruction must be between 1 and 4000 characters",
    );
  }
  if (!rewrite) {
    throw new DraftRewriteError("rewrite_not_configured", "no rewrite engine is configured");
  }
  const draft = await source.getDraft(draftId);
  let completion: string;
  try {
    completion = await rewrite(draft, trimmed);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "rewrite request failed";
    throw new DraftRewriteError("rewrite_failed", detail);
  }
  const markdown = typeof completion === "string" ? completion.trim() : "";
  if (markdown.length === 0) {
    throw new DraftRewriteError("rewrite_failed", "rewrite returned empty content");
  }
  const item =
    markdown === draft.markdown ? draft : await source.saveDraft(draftId, { markdown });
  return { item, previousMarkdown: draft.markdown };
}
