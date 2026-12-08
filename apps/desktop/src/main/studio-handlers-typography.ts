import {
  TYPOGRAPHY_RULES,
  applyTypographyHunks,
  isTypographyRuleId,
  normalizeTypography,
  type TypographyRuleId,
} from "../../../../packages/core/src/studio/typography.ts";
import { diffParagraphs } from "../../../../packages/core/src/studio/diff.ts";
import { buildDraftContext } from "../../../../packages/core/src/automation/rules.ts";
import { resolveDraftSource } from "./studio-guardrail.ts";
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

type EnabledRules = Partial<Record<TypographyRuleId, boolean>>;

function parseEnabled(value: unknown): EnabledRules | null {
  if (value === undefined) return {};
  if (!isRecord(value)) return null;
  const enabled: EnabledRules = {};
  for (const [key, flag] of Object.entries(value)) {
    if (!isTypographyRuleId(key) || typeof flag !== "boolean") return null;
    enabled[key] = flag;
  }
  return enabled;
}

export function createTypographyHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const runAutomation = async (saved: Parameters<typeof buildDraftContext>[0]): Promise<void> => {
    if (!context.automation) return;
    try {
      await context.automation.run(buildDraftContext(saved));
    } catch (error) {
      // Typography apply must not fail because an automation rule failed.
      console.error("[automation] typography apply run failed", error);
    }
  };

  const check: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const enabled = parseEnabled(payload.enabled);
    if (enabled === null) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const report = normalizeTypography(source.markdown, enabled);
      return ok({
        before: report.before,
        after: report.after,
        rules: [...TYPOGRAPHY_RULES],
        counts: report.counts,
        hunks: report.hunks,
        paragraphHunks: diffParagraphs(report.before, report.after),
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INVALID_PAYLOAD");
    }
  };

  const apply: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const enabled = parseEnabled(payload.enabled);
    if (
      !draftId ||
      enabled === null ||
      typeof payload.markdown !== "string" ||
      !Array.isArray(payload.acceptedHunkIds)
    ) {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    const accepted: string[] = [];
    for (const id of payload.acceptedHunkIds) {
      if (typeof id !== "string") return fail("INVALID_PAYLOAD");
      accepted.push(id);
    }

    try {
      const draft = await loadDraft(context.runtime, draftId);
      const report = normalizeTypography(payload.markdown, enabled);
      const known = new Set(report.hunks.map((hunk) => hunk.id));
      for (const id of accepted) {
        if (!known.has(id)) return fail("INVALID_PAYLOAD");
      }
      let next: string;
      try {
        next = applyTypographyHunks(payload.markdown, report.hunks, accepted);
      } catch {
        return fail("EDIT_FAILED");
      }
      if (next === draft.markdown) {
        return ok({ draftId, content: draft.markdown, title: draft.title, applied: 0 });
      }
      const patch: { markdown: string; title?: string } = { markdown: next };
      if (typeof payload.title === "string") patch.title = payload.title;
      const saved = await context.runtime.saveDraft(draftId, patch);
      if (context.history) {
        await context.history.capture({
          draftId,
          title: saved.title,
          markdown: saved.markdown,
          source: "manual-save",
        });
      }
      await runAutomation(saved);
      return ok({ draftId, content: saved.markdown, title: saved.title, applied: accepted.length });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EDIT_FAILED");
    }
  };

  return {
    "studio:typography-check": check,
    "studio:typography-apply": apply,
  };
}
