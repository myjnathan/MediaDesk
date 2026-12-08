import {
  ProofreadError,
  applyProofreadHunks,
  scanProofread,
  type ProofreadHunk,
  type ProofreadIgnoreEntry,
} from "../../../../packages/core/src/studio/proofread.ts";
import { buildDraftContext } from "../../../../packages/core/src/automation/rules.ts";
import type {
  ProofreadApplyResponse,
  ProofreadIgnoreResponse,
  ProofreadScanResponse,
} from "../shared/ipc-studio-proofread-types.ts";
import {
  StudioRequestError,
  fail,
  isRecord,
  loadDraft,
  nonEmptyString,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

function parseHunks(value: unknown): ProofreadHunk[] | null {
  if (!Array.isArray(value)) return null;
  const hunks: ProofreadHunk[] = [];
  for (const item of value) {
    if (!isRecord(item)) return null;
    const { start, end, before, suggestion } = item;
    if (
      typeof start !== "number" ||
      !Number.isInteger(start) ||
      typeof end !== "number" ||
      !Number.isInteger(end) ||
      typeof before !== "string" ||
      typeof suggestion !== "string"
    ) {
      return null;
    }
    hunks.push({ start, end, before, suggestion });
  }
  return hunks;
}

export function createProofreadHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const readIgnore = async (draftId: string): Promise<ProofreadIgnoreEntry[]> =>
    context.proofreadStore ? context.proofreadStore.list(draftId) : [];

  const runAutomation = async (saved: Parameters<typeof buildDraftContext>[0]): Promise<void> => {
    if (!context.automation) return;
    try {
      await context.automation.run(buildDraftContext(saved));
    } catch (error) {
      // A proofreading apply must not fail because an automation rule failed.
      console.error("[automation] proofread apply run failed", error);
    }
  };

  const scan: StudioHandler = async (payload) => {
    if (!isRecord(payload) || typeof payload.markdown !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    let draftId: string | undefined;
    if (payload.draftId !== undefined) {
      const resolved = nonEmptyString(payload.draftId);
      if (!resolved) return fail("INVALID_PAYLOAD");
      draftId = resolved;
    }
    try {
      const ignored = draftId ? await readIgnore(draftId) : [];
      const report = scanProofread(payload.markdown, ignored);
      const response: ProofreadScanResponse = { ...report, ignored };
      return ok(response);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  const apply: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const hunks = parseHunks(payload.hunks);
    if (!draftId || typeof payload.markdown !== "string" || !hunks || hunks.length === 0) {
      return fail("INVALID_PAYLOAD");
    }
    try {
      await loadDraft(context.runtime, draftId);
      const ignored = await readIgnore(draftId);
      let next: string;
      try {
        next = applyProofreadHunks(payload.markdown, hunks);
      } catch (error) {
        if (error instanceof ProofreadError) {
          return fail(error.code === "PROOFREAD_STALE" ? "REQUEST_CONFLICT" : "INVALID_PAYLOAD");
        }
        return fail("INVALID_PAYLOAD");
      }
      const saved = await context.runtime.saveDraft(draftId, { markdown: next });
      if (context.history) {
        await context.history.capture({
          draftId,
          title: saved.title,
          markdown: saved.markdown,
          source: "manual-save",
        });
      }
      await runAutomation(saved);
      const response: ProofreadApplyResponse = {
        draftId,
        content: saved.markdown,
        title: saved.title,
        applied: hunks.length,
        report: { ...scanProofread(saved.markdown, ignored), ignored },
      };
      return ok(response);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EDIT_FAILED");
    }
  };

  const ignore: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !context.proofreadStore) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const ruleId = nonEmptyString(payload.ruleId);
    const term = nonEmptyString(payload.term);
    if (!draftId || !ruleId || !term || typeof payload.ignored !== "boolean") {
      return fail("INVALID_PAYLOAD");
    }
    try {
      await loadDraft(context.runtime, draftId);
      const entries = await context.proofreadStore.set(draftId, { ruleId, term }, payload.ignored);
      const response: ProofreadIgnoreResponse = { draftId, ignored: entries };
      return ok(response);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:proofread-scan": scan,
    "studio:proofread-apply": apply,
    "studio:proofread-ignore": ignore,
  };
}
