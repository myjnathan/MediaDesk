import { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  runGuardrail,
  type GuardrailCardPage,
  type GuardrailReport,
} from "../../../../packages/core/src/studio/guardrail.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  StudioRequestError,
  isPlatform,
  isRecord,
  loadDraft,
  nonEmptyString,
  parseCardPages,
} from "./studio-support.ts";

export interface DraftSource {
  markdown: string;
  title?: string;
}

export async function resolveDraftSource(
  runtime: MediaDeskRuntime,
  payload: Record<string, unknown>,
): Promise<DraftSource> {
  const hasDraft = payload.draftId !== undefined;
  const hasMarkdown = payload.markdown !== undefined;
  if (hasDraft === hasMarkdown) throw new StudioRequestError("INVALID_PAYLOAD");
  if (payload.title !== undefined && typeof payload.title !== "string") {
    throw new StudioRequestError("INVALID_PAYLOAD");
  }
  if (hasDraft) {
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId) throw new StudioRequestError("INVALID_PAYLOAD");
    const draft = await loadDraft(runtime, draftId);
    return {
      markdown: draft.markdown,
      title: typeof payload.title === "string" ? payload.title : draft.title,
    };
  }
  if (typeof payload.markdown !== "string") {
    throw new StudioRequestError("INVALID_PAYLOAD");
  }
  return {
    markdown: payload.markdown,
    title: typeof payload.title === "string" ? payload.title : undefined,
  };
}

export interface GuardrailPayload {
  markdown: string;
  title?: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

export async function resolveGuardrailPayload(
  runtime: MediaDeskRuntime,
  payload: unknown,
): Promise<GuardrailPayload> {
  if (!isRecord(payload)) throw new StudioRequestError("INVALID_PAYLOAD");
  if (!isPlatform(payload.platform)) throw new StudioRequestError("INVALID_PAYLOAD");
  const source = await resolveDraftSource(runtime, payload);
  return {
    markdown: source.markdown,
    title: source.title,
    platform: payload.platform,
    cardPages: parseCardPages(payload.cardPages),
  };
}

export function toGuardrailReport(payload: GuardrailPayload): GuardrailReport {
  return runGuardrail(payload);
}

export function registerGuardrailSubagent(runtime: MediaDeskRuntime): void {
  runtime.subagents.register("guardrail", async (input) => {
    try {
      const payload = await resolveGuardrailPayload(runtime, input);
      return toGuardrailReport(payload);
    } catch (error) {
      if (error instanceof StudioRequestError) {
        throw new Error(`guardrail_${error.code.toLowerCase()}`);
      }
      throw error;
    }
  });
}
