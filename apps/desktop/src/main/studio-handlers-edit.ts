import type { BriefingByokConfig } from "../core/briefing-engine.ts";
import { BriefingConfigError } from "../core/briefing-engine.ts";
import {
  buildCardPages,
  renderCardHtmlPages,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  buildEditPrompt,
  buildStyleSection,
  createEditSessionStore,
} from "../../../../packages/core/src/studio/edit-session.ts";
import { parseMarkdown } from "../../../../packages/core/src/studio/markdown.ts";
import { renderWechatHtml } from "../../../../packages/core/src/studio/wechat-theme.ts";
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
  nonEmptyString,
  ok,
  readLlmSettings,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createEditHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const sessions = createEditSessionStore();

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
        const prompt = buildEditPrompt({
          styleMarkdown: buildStyleSection(styleMarkdown),
          draftMarkdown: status.content,
          message: payload.message as string,
          selection: typeof payload.selection === "string" ? payload.selection : undefined,
        });
        const config: BriefingByokConfig = {
          apiKey: settings.apiKey,
          model: settings.model,
          baseUrl: settings.baseUrl.length > 0 ? settings.baseUrl : undefined,
          temperature: settings.temperature,
        };
        let completion: string;
        try {
          completion = await context.llmClient.complete(prompt, config);
        } catch (error) {
          return fail(error instanceof BriefingConfigError ? "INVALID_LLM_CONFIG" : "EDIT_FAILED");
        }
        const next = completion.trim();
        if (next.length === 0) return fail("EDIT_FAILED");
        sessions.apply(draftId, next);
      }

      const nextStatus = sessions.status(draftId);
      const patch: { markdown: string; title?: string } = { markdown: nextStatus.content };
      if (typeof payload.title === "string") patch.title = payload.title;
      const saved = await context.runtime.saveDraft(draftId, patch);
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
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const pages = buildCardPages({
        markdown: source.markdown,
        title: source.title,
        theme,
      });
      const htmls = renderCardHtmlPages(pages, { theme, tokens });
      const views = [];
      for (const [index, page] of pages.entries()) {
        const html = htmls[index]!;
        const view: {
          index: number;
          width: number;
          height: number;
          html: string;
          pngDataUrl?: string;
        } = { index: page.index, width: page.width, height: page.height, html };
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
    try {
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const html = renderWechatHtml(parseMarkdown(payload.markdown), {
        title: typeof payload.title === "string" ? payload.title : undefined,
        theme,
        tokens,
      });
      return ok({ theme, html });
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

  return {
    "studio:edit": edit,
    "studio:render-card": renderCard,
    "studio:wechat-theme": wechatTheme,
    "studio:guardrail": guardrail,
  };
}
