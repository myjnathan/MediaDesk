import { plainText } from "../../../../packages/core/src/studio/markdown.ts";
import { CardImageError, resolveCardImages } from "./card-images.ts";
import type { BriefingByokConfig } from "../core/briefing-engine.ts";
import {
  buildCardPages,
  cardPhotoPattern,
  renderCardHtmlPages,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  buildEditMessages,
  buildEditPrompt,
  buildStyleSection,
  createEditSessionStore,
  type EditHistoryTurn,
} from "../../../../packages/core/src/studio/edit-session.ts";
import {
  applyParagraphHunks,
  diffParagraphs,
} from "../../../../packages/core/src/studio/diff.ts";
import { compileWechatHtml } from "../../../../packages/core/src/studio/wechat-theme.ts";
import { normalizeAssistantReply } from "../../../../packages/core/src/agent/output-normalizer.ts";
import { resolveInteractiveBlocks } from "./studio-handlers-interactive.ts";
import { runStyleCheck } from "../../../../packages/core/src/studio/style-check.ts";
import { buildDraftContext } from "../../../../packages/core/src/automation/rules.ts";
import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  resolveDraftSource,
  resolveGuardrailPayload,
  toGuardrailReport,
} from "./studio-guardrail.ts";
import {
  STUDIO_STYLE_KEY,
  StudioRequestError,
  fail,
  isRecord,
  isTheme,
  loadDraft,
  loadThemeTokens,
  mapLlmError,
  nonEmptyString,
  ok,
  readLayoutSelection,
  readLlmSettings,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createEditHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const sessions = createEditSessionStore();

  const runAutomation = async (saved: DraftRecord): Promise<void> => {
    if (!context.automation) return;
    try {
      await context.automation.run(buildDraftContext(saved));
    } catch (error) {
      // A save must not fail because a rule failed; the run log records action
      // failures, while a storage failure only reaches the shell log here.
      console.error("[automation] draft-save run failed", error);
    }
  };

  const edit: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const action = payload.action;
    if (
      !draftId ||
      (action !== "save" && action !== "rewrite" && action !== "undo" && action !== "redo")
    ) {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.markdown !== undefined && typeof payload.markdown !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.message !== undefined && typeof payload.message !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.selection !== undefined && typeof payload.selection !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    const history: EditHistoryTurn[] = [];
    if (payload.history !== undefined) {
      if (!Array.isArray(payload.history)) return fail("INVALID_PAYLOAD");
      for (const turn of payload.history) {
        if (
          !isRecord(turn) ||
          (turn.role !== "user" && turn.role !== "assistant") ||
          typeof turn.content !== "string"
        ) {
          return fail("INVALID_PAYLOAD");
        }
        history.push({ role: turn.role, content: turn.content });
      }
    }
    if (action === "save" && typeof payload.markdown !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (action === "rewrite" && nonEmptyString(payload.message) === null) {
      return fail("INVALID_PAYLOAD");
    }

    try {
      const draft = await loadDraft(context.runtime, draftId);
      const status = sessions.ensure(draftId, draft.markdown);

      if (action === "save") {
        sessions.apply(draftId, payload.markdown as string);
      } else if (action === "undo") {
        sessions.undo(draftId);
      } else if (action === "redo") {
        sessions.redo(draftId);
      } else {
        const settings = readLlmSettings(context.vault);
        if (!settings) return fail("MISSING_API_KEY");
        if (settings.model.trim().length === 0) return fail("INVALID_LLM_CONFIG");
        let styleMarkdown = "";
        if (context.storage) {
          styleMarkdown = (await context.storage.readText(STUDIO_STYLE_KEY)) ?? "";
        }
        const promptInput = {
          styleMarkdown: buildStyleSection(styleMarkdown),
          draftMarkdown: status.content,
          message: payload.message as string,
          selection: typeof payload.selection === "string" ? payload.selection : undefined,
          history,
        };
        const config: BriefingByokConfig = {
          apiKey: settings.apiKey,
          model: settings.model,
          baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
          ...(settings.apiFormat ? { apiFormat: settings.apiFormat } : {}),
          ...(settings.customHeaders ? { headers: settings.customHeaders } : {}),
          temperature: settings.temperature,
        };
        let completion: string;
        try {
          completion = context.llmClient.completeChat
            ? await context.llmClient.completeChat(buildEditMessages(promptInput), config)
            : await context.llmClient.complete(buildEditPrompt(promptInput), config);
        } catch (error) {
          const failure = mapLlmError(error);
          return fail(failure.code, failure.message);
        }
        const proposed = normalizeAssistantReply(completion).reply;
        if (proposed.length === 0) return fail("EDIT_FAILED");
        const hunks = diffParagraphs(status.content, proposed);
        return ok({
          draftId,
          content: status.content,
          title: draft.title,
          canUndo: status.canUndo,
          canRedo: status.canRedo,
          reply:
            hunks.length > 0
              ? `已生成 ${hunks.length} 处段落修改建议，请逐条接受或拒绝。`
              : "AI 未给出段落级修改，草稿保持不变。",
          diff: { base: status.content, proposed, hunks },
        });
      }

      const nextStatus = sessions.status(draftId);
      const patch: { markdown: string; title?: string } = { markdown: nextStatus.content };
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
      return ok({
        draftId,
        content: nextStatus.content,
        title: saved.title,
        canUndo: nextStatus.canUndo,
        canRedo: nextStatus.canRedo,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EDIT_FAILED");
    }
  };

  const renderCard: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    if (!isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const imageSources = await resolveCardImages(context, source.markdown);
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const pages = buildCardPages({
        markdown: source.markdown,
        title: source.title,
        theme,
      });
      const htmls = renderCardHtmlPages(pages, { theme, tokens, imageSources });
      const views = [];
      for (const [index, page] of pages.entries()) {
        const html = htmls[index]!;
        const sourceText = (page.kind === "cover" ? page.title ?? "" : plainText(page.blocks))
          .replace(cardPhotoPattern(), "【图片】")
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/\*\*([^*]+)\*\*/g, "$1");
        const view: {
          sourceText: string;
          index: number;
          width: number;
          height: number;
          html: string;
          pngDataUrl?: string;
        } = { index: page.index, width: page.width, height: page.height, html, sourceText };
        if (context.captureCardHtml) {
          view.pngDataUrl = await context.captureCardHtml(html, {
            index: page.index,
            width: page.width,
            height: page.height,
          });
        }
        views.push(view);
      }
      return ok({
        theme,
        pages: views,
        captured: context.captureCardHtml !== undefined,
      });
    } catch (error) {
      if (error instanceof CardImageError) return fail("MEDIA_ASSET_MISSING", error.message);
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("RENDER_FAILED");
    }
  };

  const wechatTheme: StudioHandler = async (payload) => {
    if (!isRecord(payload) || typeof payload.markdown !== "string" || !isTheme(payload.theme)) {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.footnotes !== undefined && typeof payload.footnotes !== "boolean") {
      return fail("INVALID_PAYLOAD");
    }
    const selection = readLayoutSelection(payload);
    if (!selection.ok) return fail(selection.code);
    const interactive =
      payload.interactive === undefined
        ? { ok: true as const, blocks: [] }
        : await resolveInteractiveBlocks(context, payload.interactive);
    if (!interactive.ok) return fail(interactive.code, interactive.message);
    try {
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const compiled = compileWechatHtml({
        markdown: payload.markdown,
        title: typeof payload.title === "string" ? payload.title : undefined,
        theme,
        tokens,
        presetId: selection.presetId,
        layout: selection.layout,
        interactive: interactive.blocks,
        footnotes: payload.footnotes === true,
      });
      return ok({
        theme,
        html: compiled.html,
        presetId: compiled.presetId,
        layout: compiled.layout,
        blocks: compiled.blocks,
        footnotes: compiled.footnotes,
      });
    } catch {
      return fail("RENDER_FAILED");
    }
  };

  const guardrail: StudioHandler = async (payload) => {
    try {
      const parsed = await resolveGuardrailPayload(context.runtime, payload);
      return ok(toGuardrailReport(parsed));
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INVALID_PAYLOAD");
    }
  };

  const styleCheck: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      return ok(runStyleCheck(source.markdown));
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("INVALID_PAYLOAD");
    }
  };

  const applyDiff: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (
      !draftId ||
      typeof payload.baseContent !== "string" ||
      typeof payload.proposedContent !== "string" ||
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
      const status = sessions.ensure(draftId, draft.markdown);
      if (status.content !== payload.baseContent) return fail("REQUEST_CONFLICT");
      const hunks = diffParagraphs(payload.baseContent, payload.proposedContent);
      const known = new Set(hunks.map((hunk) => hunk.id));
      for (const id of accepted) {
        if (!known.has(id)) return fail("INVALID_PAYLOAD");
      }
      let next: string;
      try {
        next = applyParagraphHunks(payload.baseContent, hunks, accepted);
      } catch {
        return fail("EDIT_FAILED");
      }
      if (next !== status.content) sessions.apply(draftId, next);
      const nextStatus = sessions.status(draftId);
      const patch: { markdown: string; title?: string } = { markdown: nextStatus.content };
      if (typeof payload.title === "string") patch.title = payload.title;
      if (context.history && next !== payload.baseContent) {
        await context.history.capture({
          draftId,
          title: typeof payload.title === "string" ? payload.title : draft.title,
          markdown: payload.baseContent,
          source: "pre-ai-apply",
        });
      }
      const saved = await context.runtime.saveDraft(draftId, patch);
      await runAutomation(saved);
      return ok({
        draftId,
        content: nextStatus.content,
        title: saved.title,
        canUndo: nextStatus.canUndo,
        canRedo: nextStatus.canRedo,
        reply: `已应用 ${accepted.length} 处段落修改。`,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EDIT_FAILED");
    }
  };

  return {
    "studio:edit": edit,
    "studio:apply-diff": applyDiff,
    "studio:render-card": renderCard,
    "studio:wechat-theme": wechatTheme,
    "studio:guardrail": guardrail,
    "studio:style-check": styleCheck,
  };
}
