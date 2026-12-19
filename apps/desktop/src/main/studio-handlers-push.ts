import { MediaDeskRuntimeError } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { StudioError } from "../../../../packages/core/src/studio/draft-first.ts";
import type { DraftTargetPlatform } from "../../../../packages/core/src/studio/draft-first.ts";
import { runGuardrail } from "../../../../packages/core/src/studio/guardrail.ts";
import type { GuardrailCardPage } from "../../../../packages/core/src/studio/guardrail.ts";
import {
  ChannelVariantError,
  resolveChannelVariant,
  type ResolvedChannelVariant,
} from "../../../../packages/core/src/studio/channel-variants.ts";
import { runSerial } from "../../../../packages/core/src/sync/serial-queue.ts";
import {
  rewriteMarkdownMedia,
  type MediaWarning,
} from "../../../../packages/core/src/studio/media-rewrite.ts";
import {
  createSessionMediaUploader,
  type MediaPlatform,
} from "../adapters/media-upload.ts";
import { runSessionPreflight } from "../adapters/session-preflight.ts";
import { DraftUnsupportedError } from "../adapters/draft-push.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
  type SessionContext,
} from "../adapters/session-protocol.ts";
import type {
  StudioPushBatchResponse,
  StudioPushBatchResult,
} from "../shared/ipc-contract.ts";
import {
  ATTENTION_STATUSES,
  isMediaPlatform,
  mapBatchPushError,
} from "./studio-media.ts";
import {
  StudioRequestError,
  fail,
  isPlatform,
  isRecord,
  loadDraft,
  nonEmptyString,
  ok,
  parseCardPages,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createPushHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const applyOutboundUtm = async (
    markdown: string,
    platform: DraftTargetPlatform,
  ): Promise<string> => {
    if (!context.utmStore) return markdown;
    try {
      return (await context.utmStore.tagMarkdown(markdown, platform)).markdown;
    } catch (error) {
      console.warn("Unable to apply UTM tagging; pushing the untagged markdown.", error);
      return markdown;
    }
  };

  const resolveVariant = async (
    draftId: string,
    platform: DraftTargetPlatform,
    draft: DraftRecord,
  ): Promise<ResolvedChannelVariant> => {
    const variant = context.runtime.variantStore
      ? await context.runtime.variantStore.get(draftId, platform)
      : null;
    return resolveChannelVariant({
      platform,
      masterTitle: draft.title,
      masterMarkdown: draft.markdown,
      variant,
    });
  };

  const pushDrafts: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId || !isPlatform(payload.platform)) return fail("INVALID_PAYLOAD");
    try {
      const draft = await loadDraft(context.runtime, draftId);
      const resolved = await resolveVariant(draftId, payload.platform, draft);
      const outboundMarkdown = await applyOutboundUtm(resolved.markdown, payload.platform);
      const cardPages = parseCardPages(payload.cardPages);
      const report = runGuardrail({
        title: resolved.title,
        markdown: outboundMarkdown,
        platform: payload.platform,
        cardPages,
      });
      if (!report.ok) {
        if (context.scheduleStore) {
          try {
            await context.scheduleStore.markAttentionForDraft(draftId, payload.platform, "guardrail_blocked");
          } catch (scheduleError) {
            console.warn("Unable to mark the schedule item for guardrail attention.", scheduleError);
          }
        }
        return fail("GUARDRAIL_BLOCKED");
      }
      if (payload.platform === "x") {
        return ok({
          draftId,
          platform: "x" as DraftTargetPlatform,
          mode: "drafts" as const,
          autoPublish: false as const,
          status: "copy_required" as const,
        });
      }
      if (context.sessions && typeof context.sessions.getContext === "function") {
        let sessionCtx: SessionContext | null = null;
        try {
          sessionCtx = await context.sessions.getContext(payload.platform as MediaPlatform);
        } catch (sessionError) {
          console.warn("Unable to read the saved session for preflight; falling through.", sessionError);
          sessionCtx = null;
        }
        const report = runSessionPreflight(payload.platform, sessionCtx, { now: context.now });
        if (report.status === "stale" || report.status === "empty_cookie") {
          return fail("SESSION_EXPIRED");
        }
      }
      const pushed = await context.runtime.pushDraftToDrafts(draftId, payload.platform, {
        title: resolved.title,
        markdown: outboundMarkdown,
      });
      const response: {
        draftId: string;
        platform: DraftTargetPlatform;
        mode: "drafts";
        autoPublish: false;
        status: "pushed";
        remoteDraftId?: string;
        url?: string;
      } = {
        draftId,
        platform: payload.platform,
        mode: "drafts",
        autoPublish: false,
        status: "pushed",
      };
      if (pushed.remoteDraftId !== undefined) response.remoteDraftId = pushed.remoteDraftId;
      if (pushed.url !== undefined) response.url = pushed.url;
      return ok(response);
    } catch (error) {
      if (error instanceof ChannelVariantError && error.code === "INVALID_VARIANT") return fail("INVALID_VARIANT");
      if (error instanceof StudioRequestError) return fail(error.code);
      if (error instanceof StudioError && error.code === "delivery_unknown") {
        return ok({ draftId, platform: payload.platform, mode: "drafts", autoPublish: false, status: "unknown" });
      }
      if (error instanceof StudioError && error.code === "push_not_configured") {
        return fail("PUSH_NOT_CONFIGURED");
      }
      if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
        return fail("DRAFT_NOT_FOUND");
      }
      if (error instanceof DraftUnsupportedError) return fail("DRAFT_UNSUPPORTED");
      if (error instanceof HumanActionRequiredError) return fail("HUMAN_ACTION_REQUIRED");
      if (error instanceof SessionExpiredError) return fail("SESSION_EXPIRED");
      if (error instanceof SessionNotReadyError) return fail("SESSION_NOT_READY");
      return fail("INTERNAL_ERROR");
    }
  };

  const pushDraftsBatch: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId || !Array.isArray(payload.platforms) || payload.platforms.length === 0) {
      return fail("INVALID_PAYLOAD");
    }
    const platforms: DraftTargetPlatform[] = [];
    for (const item of payload.platforms) {
      if (!isPlatform(item)) return fail("INVALID_PAYLOAD");
      if (!platforms.includes(item)) platforms.push(item);
    }

    let draft: DraftRecord;
    let cardPages: GuardrailCardPage[] | undefined;
    try {
      draft = await loadDraft(context.runtime, draftId);
      cardPages = parseCardPages(payload.cardPages);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("DRAFT_NOT_FOUND");
    }

    const run = await runSerial(
      platforms,
      async (platform): Promise<StudioPushBatchResult> => {
        if (platform === "x") return { platform, status: "copy_required" };

        const resolved = await resolveVariant(draftId, platform, draft);
        let markdown = resolved.markdown;
        let warnings: MediaWarning[] | undefined;
        if (isMediaPlatform(platform)) {
          const rewritten = await rewriteMarkdownMedia({
            markdown,
            platform,
            uploader:
              context.mediaUploader ??
              (context.sessions
                ? createSessionMediaUploader({
                    getSession: (mediaPlatform) => context.sessions!.getContext(mediaPlatform),
                    readAsset: context.readMediaAsset,
                  })
                : undefined),
          });
          markdown = rewritten.markdown;
          if (rewritten.warnings.length > 0) warnings = rewritten.warnings;
        }

        const outboundMarkdown = await applyOutboundUtm(markdown, platform);
        const report = runGuardrail({
          title: resolved.title,
          markdown: outboundMarkdown,
          platform,
          cardPages,
        });
        markdown = outboundMarkdown;
        if (!report.ok) {
          if (context.scheduleStore) {
            try {
              await context.scheduleStore.markAttentionForDraft(draftId, platform, "guardrail_blocked");
            } catch (scheduleError) {
              console.warn("Unable to mark the schedule item for guardrail attention.", scheduleError);
            }
          }
          return { platform, status: "guardrail_blocked" };
        }

        try {
          const pushed = await context.runtime.pushDraftToDrafts(draftId, platform, {
            title: resolved.title,
            markdown,
          });
          const result: StudioPushBatchResult = { platform, status: "pushed" };
          if (pushed.remoteDraftId !== undefined) result.remoteDraftId = pushed.remoteDraftId;
          if (pushed.url !== undefined) result.url = pushed.url;
          if (warnings) result.warnings = warnings;
          if (context.scheduleStore) {
            try {
              await context.scheduleStore.markReadyForDraft(draftId, platform, pushed.remoteDraftId);
            } catch (error) {
              console.warn("Unable to mark the schedule item ready.", error);
            }
          }
          return result;
        } catch (error) {
          const mapped = mapBatchPushError(error);
          const result: StudioPushBatchResult = {
            platform,
            status: mapped.errorCode === "INTERNAL_ERROR" ? "unknown" : mapped.status,
            errorCode: mapped.errorCode,
          };
          if (warnings) result.warnings = warnings;
          if (context.scheduleStore && ATTENTION_STATUSES.has(mapped.status)) {
            try {
              await context.scheduleStore.markAttentionForDraft(draftId, platform, mapped.status);
            } catch (scheduleError) {
              console.warn("Unable to mark the schedule item for attention.", scheduleError);
            }
          }
          return result;
        }
      },
      { sleep: context.sleep, random: context.random },
    );

    const response: StudioPushBatchResponse = {
      draftId,
      results: run.results.map(({ item, result }): StudioPushBatchResult => {
        if (result.ok && result.value) return result.value;
        if (result.error instanceof ChannelVariantError && result.error.code === "INVALID_VARIANT") {
          return { platform: item, status: "guardrail_blocked", errorCode: "INVALID_VARIANT" };
        }
        return { platform: item, status: "failed", errorCode: "INTERNAL_ERROR" };
      }),
    };
    return ok(response);
  };

  // Reserve the complete selection before the first await, including queued targets.
  const active = new Set<string>();
  const protect = (handler: StudioHandler, batch: boolean): StudioHandler => async payload => {
    if (!isRecord(payload)) return handler(payload);
    const id = nonEmptyString(payload.draftId);
    const targets = batch ? payload.platforms : [payload.platform];
    if (!id || !Array.isArray(targets) || !targets.every(isPlatform)) return handler(payload);
    const keys = targets.map(target => JSON.stringify([id, target]));
    if (keys.some(key => active.has(key))) {
      return fail("REQUEST_CONFLICT", "所选平台正在接收这篇草稿，本次未重复提交。");
    }
    keys.forEach(key => active.add(key));
    try {
      return await handler(payload);
    } finally {
      keys.forEach(key => active.delete(key));
    }
  };

  return {
    "studio:push-drafts": protect(pushDrafts, false),
    "studio:push-drafts-batch": protect(pushDraftsBatch, true),
  };
}
