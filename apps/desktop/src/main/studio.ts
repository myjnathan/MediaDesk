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
  type CardPageScale,
} from "../../../../packages/core/src/studio/card-renderer.ts";
import {
  buildCardFileNames,
  decodePngDataUrl,
  slugifyFileName,
} from "../../../../packages/core/src/studio/export.ts";
import { createZipArchive } from "../../../../packages/core/src/studio/zip.ts";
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
import { renderWechatHtml, compileWechatHtml } from "../../../../packages/core/src/studio/wechat-theme.ts";
import { DraftUnsupportedError } from "../adapters/draft-push.ts";
import {
  createSessionMediaUploader,
  type MediaAsset,
  type MediaPlatform,
  type MediaUploader,
} from "../adapters/media-upload.ts";
import { runSerial } from "../../../../packages/core/src/sync/serial-queue.ts";
import {
  rewriteMarkdownMedia,
  type MediaWarning,
} from "../../../../packages/core/src/studio/media-rewrite.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../adapters/session-protocol.ts";
import type { SessionContext } from "../adapters/session-protocol.ts";
import type {
  DraftBatchStatus,
  IpcErrorCode,
  IpcResult,
  StudioPushBatchResponse,
  StudioPushBatchResult,
} from "../shared/ipc-contract.ts";

export const LLM_API_KEY_ID = "llm:apiKey";
export const LLM_CONFIG_ID = "llm:config";
export const STUDIO_STYLE_KEY = "style/STYLE.md";
export const MAX_EXPORT_PAGES = 200;
const DEFAULT_TEMPERATURE = 0.2;

const MAX_EXPORT_ALLOWLIST = 100;
const EXPORT_ALLOWLIST: string[] = [];
const EXPORT_ALLOWLIST_SET = new Set<string>();

export interface ClipboardWriter {
  write(data: { text: string; html?: string }): void;
}

export interface StudioFileDependencies {
  clipboard?: ClipboardWriter;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  now?: () => Date;
}

function rememberExportDirectory(resolved: string): void {
  if (EXPORT_ALLOWLIST_SET.has(resolved)) return;
  EXPORT_ALLOWLIST.push(resolved);
  EXPORT_ALLOWLIST_SET.add(resolved);
  while (EXPORT_ALLOWLIST.length > MAX_EXPORT_ALLOWLIST) {
    const evicted = EXPORT_ALLOWLIST.shift();
    if (evicted) EXPORT_ALLOWLIST_SET.delete(evicted);
  }
}

function isInsideAllowedExport(target: string): boolean {
  const resolved = path.resolve(target);
  for (const allowed of EXPORT_ALLOWLIST) {
    if (resolved === allowed || resolved.startsWith(`${allowed}${path.sep}`)) return true;
  }
  return false;
}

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

export interface ScheduleLinkage {
  markReadyForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    remoteDraftId?: string,
  ): Promise<unknown>;
  markAttentionForDraft(
    draftId: string,
    platform: DraftTargetPlatform,
    reason: string,
  ): Promise<unknown>;
}

export interface StudioIpcDependencies extends StudioFileDependencies {
  runtime: MediaDeskRuntime;
  vault: SecretReader;
  llmClient: LlmClient;
  storage?: StorageDriver;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
  sessions?: { getContext(platform: MediaPlatform): Promise<SessionContext> };
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  mediaUploader?: MediaUploader;
  scheduleStore?: ScheduleLinkage;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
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
  MCP_INVALID_JSON: "MCP configuration is not valid JSON",
  MCP_UNKNOWN_SERVER: "Unknown MCP server",
  MCP_SECRET_MISSING: "MCP secret is missing from the vault",
  CLIPBOARD_UNAVAILABLE: "Clipboard is not available",
  EXPORT_FAILED: "Card export failed",
  PATH_NOT_ALLOWED: "Path is not part of this export",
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
  clipboard?: ClipboardWriter;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  rendererDir: string;
  sessions?: { getContext(platform: MediaPlatform): Promise<SessionContext> };
  readMediaAsset: (src: string) => Promise<MediaAsset | null>;
  mediaUploader?: MediaUploader;
  scheduleStore?: ScheduleLinkage;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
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

const MEDIA_CONTENT_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export async function readLocalMediaAsset(src: string): Promise<MediaAsset | null> {
  if (/^https?:\/\//i.test(src) || src.startsWith("data:")) return null;
  let filePath = src;
  try {
    if (src.startsWith("file://")) filePath = fileURLToPath(src);
  } catch {
    return null;
  }
  try {
    const bytes = await fs.promises.readFile(filePath);
    return {
      bytes: new Uint8Array(bytes),
      fileName: path.basename(filePath),
      contentType: MEDIA_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

function isMediaPlatform(platform: DraftTargetPlatform): platform is MediaPlatform {
  return platform === "wechat-mp" || platform === "xiaohongshu";
}

function mapBatchPushError(error: unknown): {
  status: DraftBatchStatus;
  errorCode: IpcErrorCode;
} {
  if (error instanceof StudioError && error.code === "push_not_configured") {
    return { status: "push_not_configured", errorCode: "PUSH_NOT_CONFIGURED" };
  }
  if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
    return { status: "failed", errorCode: "DRAFT_NOT_FOUND" };
  }
  if (error instanceof DraftUnsupportedError) {
    return { status: "draft_unsupported", errorCode: "DRAFT_UNSUPPORTED" };
  }
  if (error instanceof HumanActionRequiredError) {
    return { status: "human_action_required", errorCode: "HUMAN_ACTION_REQUIRED" };
  }
  if (error instanceof SessionExpiredError) {
    return { status: "session_expired", errorCode: "SESSION_EXPIRED" };
  }
  if (error instanceof SessionNotReadyError) {
    return { status: "session_not_ready", errorCode: "SESSION_NOT_READY" };
  }
  return { status: "failed", errorCode: "INTERNAL_ERROR" };
}

const ATTENTION_STATUSES: ReadonlySet<DraftBatchStatus> = new Set([
  "session_expired",
  "human_action_required",
  "session_not_ready",
]);

export function createStudioIpcHandlers(deps: StudioIpcDependencies): Record<string, StudioHandler> {
  const sessions = createEditSessionStore();
  const context: StudioInputContext = {
    runtime: deps.runtime,
    vault: deps.vault,
    llmClient: deps.llmClient,
    storage: deps.storage,
    captureCardHtml: deps.captureCardHtml,
    clipboard: deps.clipboard,
    chooseDirectory: deps.chooseDirectory,
    writeFile: deps.writeFile,
    revealPath: deps.revealPath,
    rendererDir: deps.rendererDir ?? defaultRendererDir(),
    sessions: deps.sessions,
    readMediaAsset: deps.readMediaAsset ?? readLocalMediaAsset,
    mediaUploader: deps.mediaUploader,
    scheduleStore: deps.scheduleStore,
    sleep: deps.sleep,
    random: deps.random,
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

        let markdown = draft.markdown;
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

        const report = runGuardrail({
          title: draft.title,
          markdown,
          platform,
          cardPages,
        });
        if (!report.ok) return { platform, status: "guardrail_blocked" };

        try {
          const pushed = await context.runtime.pushDraftToDrafts(draftId, platform, { markdown });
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
            status: mapped.status,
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
      results: run.results.map((entry) => entry.result.value!),
    };
    return ok(response);
  };

  const copyWechat: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const theme = payload.theme;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const compiled = compileWechatHtml({
        markdown: source.markdown,
        title: source.title,
        theme,
        tokens,
      });
      if (!context.clipboard) return fail("CLIPBOARD_UNAVAILABLE");
      context.clipboard.write({ text: compiled.text, html: compiled.html });
      return ok({ copied: true, html: compiled.html, warnings: compiled.warnings });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("RENDER_FAILED");
    }
  };

  const exportCards: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isTheme(payload.theme)) return fail("INVALID_PAYLOAD");
    if (payload.scale !== 1 && payload.scale !== 2) return fail("INVALID_PAYLOAD");
    if (payload.format !== "png" && payload.format !== "zip") return fail("INVALID_PAYLOAD");
    if (payload.subtitle !== undefined && typeof payload.subtitle !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const theme = payload.theme;
      const scale: CardPageScale = payload.scale;
      const tokens = loadThemeTokens(context.rendererDir, theme);
      const pages = buildCardPages({
        markdown: source.markdown,
        title: source.title,
        subtitle: typeof payload.subtitle === "string" ? payload.subtitle : undefined,
        theme,
        scale,
      });
      if (pages.length > MAX_EXPORT_PAGES) return fail("EXPORT_FAILED");
      if (!context.chooseDirectory || !context.captureCardHtml) return fail("EXPORT_FAILED");

      const directory = await context.chooseDirectory();
      if (directory === null) return ok({ cancelled: true });

      const writer =
        context.writeFile ??
        ((filePath: string, data: Uint8Array) => fs.promises.writeFile(filePath, data));
      const slug = slugifyFileName(source.title);
      const names = buildCardFileNames(slug, pages.length);
      const outputs: Uint8Array[] = [];
      for (const page of pages) {
        const html = renderCardPageHtml(page, { total: pages.length, theme, tokens });
        const dataUrl = await context.captureCardHtml(html, {
          index: page.index,
          width: page.width,
          height: page.height,
        });
        outputs.push(decodePngDataUrl(dataUrl));
      }

      const resolvedDir = path.resolve(directory);
      if (payload.format === "zip") {
        const zipPath = path.join(resolvedDir, `${slug}-cards.zip`);
        const archive = createZipArchive(
          pages.map((page, index) => ({ name: names[index]!, data: outputs[index]! })),
        );
        await writer(zipPath, archive);
        rememberExportDirectory(resolvedDir);
        return ok({
          cancelled: false,
          directory: resolvedDir,
          files: [zipPath],
          zipPath,
          pageCount: pages.length,
          scale,
        });
      }

      const files: string[] = [];
      for (const [index, name] of names.entries()) {
        const filePath = path.join(resolvedDir, name);
        await writer(filePath, outputs[index]!);
        files.push(filePath);
      }
      rememberExportDirectory(resolvedDir);
      return ok({
        cancelled: false,
        directory: resolvedDir,
        files,
        pageCount: pages.length,
        scale,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      return fail("EXPORT_FAILED");
    }
  };

  const revealExport: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const target = nonEmptyString(payload.path);
    if (!target) return fail("INVALID_PAYLOAD");
    if (!context.revealPath || !isInsideAllowedExport(target)) {
      return fail("PATH_NOT_ALLOWED");
    }
    context.revealPath(path.resolve(target));
    return ok({ revealed: true });
  };

  return {
    "studio:edit": edit,
    "studio:render-card": renderCard,
    "studio:wechat-theme": wechatTheme,
    "studio:guardrail": guardrail,
    "studio:push-drafts": pushDrafts,
    "studio:push-drafts-batch": pushDraftsBatch,
    "studio:copy-wechat": copyWechat,
    "studio:export-cards": exportCards,
    "studio:reveal-export": revealExport,
  };
}
