import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BriefingByokConfig, LlmClient } from "../core/briefing-engine.ts";
import { BriefingConfigError } from "../core/briefing-engine.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import {
  MediaDeskRuntime,
  MediaDeskRuntimeError,
} from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  buildCardPages,
  renderCardHtmlPages,
  renderCardPageHtml,
  type CardPage,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  StudioError,
  isDraftTarget,
  type DraftTargetPlatform,
} from "../../../../packages/core/src/studio/draft-first.ts";
import {
  buildEditPrompt,
  buildStyleSection,
  createEditSessionStore,
} from "../../../../packages/core/src/studio/edit-session.ts";
import {
  runGuardrail,
  type GuardrailCardPage,
  type GuardrailReport,
} from "../../../../packages/core/src/studio/guardrail.ts";
import { parseMarkdown } from "../../../../packages/core/src/studio/markdown.ts";
import {
  parseDesignTokens,
  resolveStudioTheme,
  STUDIO_THEMES,
  type StudioTheme,
} from "../../../../packages/core/src/studio/tokens.ts";
import { renderWechatHtml } from "../../../../packages/core/src/studio/wechat-theme.ts";
import { DraftUnsupportedError } from "../adapters/draft-push.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../adapters/session-protocol.ts";
import type { IpcErrorCode, IpcResult } from "../shared/ipc-contract.ts";

export const LLM_API_KEY_ID = "llm:apiKey";
export const LLM_CONFIG_ID = "llm:config";
export const STUDIO_STYLE_KEY = "style/STYLE.md";
const DEFAULT_TEMPERATURE = 0.2;

export interface SecretReader {
  getSecret(keyId: string): string | null;
}

export interface LlmSettings {
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature: number;
}

export function readLlmSettings(vault: SecretReader): LlmSettings | null {
  const apiKey = vault.getSecret(LLM_API_KEY_ID);
  if (!apiKey) return null;
  let model = "";
  let baseUrl = "";
  let temperature = DEFAULT_TEMPERATURE;
  const raw = vault.getSecret(LLM_CONFIG_ID);
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.model === "string") model = record.model;
        if (typeof record.baseUrl === "string") baseUrl = record.baseUrl;
        if (typeof record.temperature === "number" && Number.isFinite(record.temperature)) {
          temperature = record.temperature;
        }
      }
    } catch {
      // Corrupt config keeps the key usable with defaults.
    }
  }
  return { apiKey, model, baseUrl, temperature };
}

export type CardCaptureFn = (
  html: string,
  page: { index: number; width: number; height: number },
) => Promise<string>;

export interface StudioIpcDependencies {
  runtime: MediaDeskRuntime;
  vault: SecretReader;
  llmClient: LlmClient;
  storage?: StorageDriver;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
}

type StudioHandler = (payload: unknown) => Promise<IpcResult<unknown>>;

const STUDIO_ERROR_MESSAGES: Partial<Record<IpcErrorCode, string>> = {
  INVALID_PAYLOAD: "Invalid payload",
  INTERNAL_ERROR: "Internal error",
  DRAFT_NOT_FOUND: "Draft not found",
  MISSING_API_KEY: "LLM API key is not configured",
  INVALID_LLM_CONFIG: "Invalid LLM configuration",
  PUSH_NOT_CONFIGURED: "Draft push is not configured",
  RENDER_FAILED: "Card render failed",
  EDIT_FAILED: "Edit failed",
  GUARDRAIL_BLOCKED: "Guardrail blocked the draft",
  SESSION_NOT_READY: "Platform session is not ready",
  SESSION_EXPIRED: "Platform session expired",
  HUMAN_ACTION_REQUIRED: "Human verification is required",
  DRAFT_UNSUPPORTED: "Draft push is not supported for this platform",
};

class StudioRequestError extends Error {
  readonly code: IpcErrorCode;

  constructor(code: IpcErrorCode) {
    super(code);
    this.name = "StudioRequestError";
    this.code = code;
  }
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(code: IpcErrorCode): IpcResult<never> {
  return { ok: false, error: { code, message: STUDIO_ERROR_MESSAGES[code] ?? code } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function isTheme(value: unknown): value is StudioTheme {
  return typeof value === "string" && (STUDIO_THEMES as readonly string[]).includes(value);
}

function isPlatform(value: unknown): value is DraftTargetPlatform {
  return typeof value === "string" && isDraftTarget(value);
}

function parseCardPages(value: unknown): GuardrailCardPage[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new StudioRequestError("INVALID_PAYLOAD");
  return value.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.width !== "number" ||
      !Number.isFinite(item.width) ||
      typeof item.height !== "number" ||
      !Number.isFinite(item.height)
    ) {
      throw new StudioRequestError("INVALID_PAYLOAD");
    }
    return { width: item.width, height: item.height };
  });
}

async function loadDraft(runtime: MediaDeskRuntime, draftId: string): Promise<DraftRecord> {
  try {
    return await runtime.getDraft(draftId);
  } catch (error) {
    if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
      throw new StudioRequestError("DRAFT_NOT_FOUND");
    }
    throw error;
  }
}

interface StudioInputContext {
  runtime: MediaDeskRuntime;
  vault: SecretReader;
  llmClient: LlmClient;
  storage?: StorageDriver;
  captureCardHtml?: CardCaptureFn;
  rendererDir: string;
}

function defaultRendererDir(): string {
  return fileURLToPath(new URL("../renderer/", import.meta.url));
}

function loadThemeTokens(rendererDir: string, theme: StudioTheme): Record<string, string> {
  const css = fs.readFileSync(path.join(rendererDir, "design-tokens.css"), "utf8");
  return resolveStudioTheme(parseDesignTokens(css), theme);
}

interface DraftSource {
  markdown: string;
  title?: string;
}

async function resolveDraftSource(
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

interface GuardrailPayload {
  markdown: string;
  title?: string;
  platform: DraftTargetPlatform;
  cardPages?: GuardrailCardPage[];
}

async function resolveGuardrailPayload(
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

function toGuardrailReport(payload: GuardrailPayload): GuardrailReport {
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

export function createStudioIpcHandlers(deps: StudioIpcDependencies): Record<string, StudioHandler> {
  const sessions = createEditSessionStore();
  const context: StudioInputContext = {
    runtime: deps.runtime,
    vault: deps.vault,
    llmClient: deps.llmClient,
    storage: deps.storage,
    captureCardHtml: deps.captureCardHtml,
    rendererDir: deps.rendererDir ?? defaultRendererDir(),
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

  const pushDrafts: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId || !isPlatform(payload.platform)) return fail("INVALID_PAYLOAD");
    try {
      const draft = await loadDraft(context.runtime, draftId);
      const cardPages = parseCardPages(payload.cardPages);
      const report = runGuardrail({
        title: draft.title,
        markdown: draft.markdown,
        platform: payload.platform,
        cardPages,
      });
      if (!report.ok) return fail("GUARDRAIL_BLOCKED");
      const pushed = await context.runtime.pushDraftToDrafts(draftId, payload.platform);
      const response: {
        draftId: string;
        platform: DraftTargetPlatform;
        mode: "drafts";
        autoPublish: false;
        remoteDraftId?: string;
        url?: string;
      } = {
        draftId,
        platform: payload.platform,
        mode: "drafts",
        autoPublish: false,
      };
      if (pushed.remoteDraftId !== undefined) response.remoteDraftId = pushed.remoteDraftId;
      if (pushed.url !== undefined) response.url = pushed.url;
      return ok(response);
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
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

  return {
    "studio:edit": edit,
    "studio:render-card": renderCard,
    "studio:wechat-theme": wechatTheme,
    "studio:guardrail": guardrail,
    "studio:push-drafts": pushDrafts,
  };
}
