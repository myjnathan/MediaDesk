import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LlmClient } from "../core/briefing-engine.ts";
import {
  BriefingConfigError,
  BriefingUpstreamError,
  MissingApiKeyError,
} from "../core/briefing-engine.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import {
  MediaDeskRuntime,
  MediaDeskRuntimeError,
} from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftRecord } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import {
  parseDesignTokens,
  resolveStudioTheme,
  STUDIO_THEMES,
  type StudioTheme,
} from "../../../../packages/core/src/studio/tokens.ts";
import {
  isDraftTarget,
  type DraftTargetPlatform,
} from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  MediaAsset,
  MediaPlatform,
  MediaUploader,
} from "../adapters/media-upload.ts";
import type { SessionContext } from "../adapters/session-protocol.ts";
import type { GuardrailCardPage } from "../../../../packages/core/src/studio/guardrail.ts";
import type { MediaLibrary } from "../../../../packages/core/src/media/media-library.ts";
import {
  isLayoutPresetId,
  normalizeLayoutSettings,
  type LayoutPresetId,
  type LayoutSettings,
} from "../../../../packages/core/src/studio/layout-presets.ts";
import type { VersionHistoryStore } from "../../../../packages/core/src/history/index.ts";
import type { UtmPresetStore } from "../../../../packages/core/src/studio/utm-store.ts";
import type { BrandKitStore } from "../../../../packages/core/src/studio/brand-kit-store.ts";
import type { HashtagStore } from "../../../../packages/core/src/studio/hashtag-store.ts";
import type { ProofreadIgnoreStore } from "../../../../packages/core/src/studio/proofread-store.ts";
import type { RgbaImage } from "../../../../packages/core/src/studio/brand-kit-png.ts";
import type { AutomationEngine } from "../../../../packages/core/src/automation/engine.ts";
import type { IpcErrorCode, IpcResult } from "../shared/ipc-contract.ts";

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

export function rememberExportDirectory(resolved: string): void {
  if (EXPORT_ALLOWLIST_SET.has(resolved)) return;
  EXPORT_ALLOWLIST.push(resolved);
  EXPORT_ALLOWLIST_SET.add(resolved);
  while (EXPORT_ALLOWLIST.length > MAX_EXPORT_ALLOWLIST) {
    const evicted = EXPORT_ALLOWLIST.shift();
    if (evicted) EXPORT_ALLOWLIST_SET.delete(evicted);
  }
}

export function isInsideAllowedExport(target: string): boolean {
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
  apiFormat?: "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai";
  customHeaders?: Record<string, string>;
}

const VALID_API_FORMATS = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

export function readLlmSettings(vault: SecretReader): LlmSettings | null {
  const apiKey = vault.getSecret(LLM_API_KEY_ID);
  if (!apiKey) return null;
  let model = "";
  let baseUrl = "";
  let temperature = DEFAULT_TEMPERATURE;
  let apiFormat: LlmSettings["apiFormat"];
  let customHeaders: Record<string, string> | undefined;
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
        if (typeof record.apiFormat === "string" && VALID_API_FORMATS.has(record.apiFormat)) {
          apiFormat = record.apiFormat as LlmSettings["apiFormat"];
        }
        if (
          typeof record.customHeaders === "object" &&
          record.customHeaders !== null &&
          !Array.isArray(record.customHeaders)
        ) {
          const clean: Record<string, string> = {};
          for (const [key, value] of Object.entries(record.customHeaders as Record<string, unknown>)) {
            if (typeof value === "string" && key.trim().length > 0) clean[key.trim()] = value;
          }
          if (Object.keys(clean).length > 0) customHeaders = clean;
        }
      }
    } catch {
      // Corrupt config keeps the key usable with defaults.
    }
  }
  return {
    apiKey,
    model,
    baseUrl,
    temperature,
    ...(apiFormat ? { apiFormat } : {}),
    ...(customHeaders ? { customHeaders } : {}),
  };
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
  dataDir?: string;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
  sessions?: { getContext(platform: MediaPlatform): Promise<SessionContext> };
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  mediaUploader?: MediaUploader;
  mediaLibrary?: MediaLibrary;
  scheduleStore?: ScheduleLinkage;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => Date;
  automation?: AutomationEngine;
  sampleImageRgba?: (bytes: Uint8Array) => Promise<RgbaImage>;
}

export type StudioHandler = (payload: unknown) => Promise<IpcResult<unknown>>;

const STUDIO_ERROR_MESSAGES: Partial<Record<IpcErrorCode, string>> = {
  INVALID_PAYLOAD: "Invalid payload",
  INTERNAL_ERROR: "Internal error",
  DRAFT_NOT_FOUND: "Draft not found",
  MISSING_API_KEY: "LLM API key is not configured",
  INVALID_LLM_CONFIG: "Invalid LLM configuration",
  LLM_AUTH_FAILED: "LLM rejected the API key",
  LLM_RATE_LIMITED: "LLM rate limit reached",
  LLM_NETWORK_ERROR: "LLM network request failed",
  LLM_UPSTREAM_ERROR: "LLM upstream error",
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
  INVALID_LAYOUT_SETTINGS: "Invalid layout settings",
  INVALID_VARIANT: "Channel variant is not valid",
  UTM_INVALID_CONFIG: "UTM preset is not valid",
  NEWSLETTER_INVALID_INPUT: "Newsletter input is not valid",
  MEDIA_ASSET_MISSING: "Image asset is missing",
  COVER_INVALID_OPTION: "Cover options are not valid",
  COVER_IMAGE_NOT_FOUND: "Cover base image was not found",
  COLLAGE_INVALID_OPTION: "Collage options are not valid",
  MOCKUP_INVALID_OPTION: "Mockup options are not valid",
  INTERACTIVE_INVALID_BLOCK: "Interactive block is not valid",
  INTERACTIVE_ASSET_MISSING: "Interactive block image asset is missing",
  INVALID_CSV: "The CSV is not valid",
  BULK_MISSING_COLUMN: "A mapped CSV column is missing",
  BULK_ROW_LIMIT: "The bulk table has an unsupported row count",
  BRAND_KIT_INVALID: "Brand kit input is not valid",
  BRAND_KIT_NOT_FOUND: "Brand kit not found",
  BRAND_KIT_LIMIT: "At most five brand kits are allowed",
  BRAND_KIT_IMAGE_INVALID: "The logo image could not be sampled",
};

export class StudioRequestError extends Error {
  readonly code: IpcErrorCode;

  constructor(code: IpcErrorCode) {
    super(code);
    this.name = "StudioRequestError";
    this.code = code;
  }
}

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function fail(code: IpcErrorCode, message?: string): IpcResult<never> {
  const detail =
    typeof message === "string" && message.trim().length > 0
      ? message
      : (STUDIO_ERROR_MESSAGES[code] ?? code);
  return { ok: false, error: { code, message: detail } };
}

export interface LlmFailure {
  code: IpcErrorCode;
  message?: string;
}

export function mapLlmError(error: unknown): LlmFailure {
  if (error instanceof MissingApiKeyError) return { code: "MISSING_API_KEY" };
  if (error instanceof BriefingConfigError) return { code: "INVALID_LLM_CONFIG" };
  if (!(error instanceof BriefingUpstreamError)) return { code: "EDIT_FAILED" };
  const provider = error.provider || "LLM";
  const providerMessage = error.providerMessage ? `：${error.providerMessage}` : "";
  const providerCode = error.providerCode ? ` (${error.providerCode})` : "";
  if (error.status === 401 || error.status === 403) {
    return {
      code: "LLM_AUTH_FAILED",
      message: `${provider} 拒绝了 API Key（HTTP ${error.status}）${providerMessage}${providerCode}`,
    };
  }
  if (error.status === 429) {
    return {
      code: "LLM_RATE_LIMITED",
      message: `${provider} 请求频率受限（HTTP 429）${providerMessage}${providerCode}`,
    };
  }
  if (error.reason === "network") {
    return { code: "LLM_NETWORK_ERROR", message: `${provider} 网络请求失败，请检查 Base URL 与网络` };
  }
  if (error.reason === "timeout") {
    return { code: "LLM_NETWORK_ERROR", message: `${provider} 请求超时，请检查 Base URL 与网络` };
  }
  if (error.reason === "malformed") {
    return { code: "LLM_UPSTREAM_ERROR", message: `${provider} 返回了非法 JSON 响应` };
  }
  if (error.reason === "empty") {
    return { code: "LLM_UPSTREAM_ERROR", message: `${provider} 未返回可用的正文内容` };
  }
  const status = error.status ? `HTTP ${error.status}` : "服务错误";
  return { code: "LLM_UPSTREAM_ERROR", message: `${provider} ${status}${providerMessage}${providerCode}` };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function isTheme(value: unknown): value is StudioTheme {
  return typeof value === "string" && (STUDIO_THEMES as readonly string[]).includes(value);
}

export type LayoutSelectionResult =
  | { ok: true; presetId?: LayoutPresetId; layout: LayoutSettings }
  | { ok: false; code: "INVALID_PAYLOAD" | "INVALID_LAYOUT_SETTINGS" };

export function readLayoutSelection(payload: Record<string, unknown>): LayoutSelectionResult {
  let presetId: LayoutPresetId | undefined;
  if (payload.presetId !== undefined) {
    if (!isLayoutPresetId(payload.presetId)) return { ok: false, code: "INVALID_PAYLOAD" };
    presetId = payload.presetId;
  }
  const normalized = normalizeLayoutSettings(payload.layout);
  if (!normalized.ok) return { ok: false, code: "INVALID_LAYOUT_SETTINGS" };
  return { ok: true, presetId, layout: normalized.settings };
}

export function isPlatform(value: unknown): value is DraftTargetPlatform {
  return typeof value === "string" && isDraftTarget(value);
}

export function parseCardPages(value: unknown): GuardrailCardPage[] | undefined {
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

export async function loadDraft(runtime: MediaDeskRuntime, draftId: string): Promise<DraftRecord> {
  try {
    return await runtime.getDraft(draftId);
  } catch (error) {
    if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
      throw new StudioRequestError("DRAFT_NOT_FOUND");
    }
    throw error;
  }
}
export interface StudioInputContext {
  runtime: MediaDeskRuntime;
  vault: SecretReader;
  llmClient: LlmClient;
  storage?: StorageDriver;
  dataDir?: string;
  captureCardHtml?: CardCaptureFn;
  clipboard?: ClipboardWriter;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  rendererDir: string;
  sessions?: { getContext(platform: MediaPlatform): Promise<SessionContext> };
  readMediaAsset: (src: string) => Promise<MediaAsset | null>;
  mediaUploader?: MediaUploader;
  mediaLibrary?: MediaLibrary;
  scheduleStore?: ScheduleLinkage;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => Date;
  history?: VersionHistoryStore;
  automation?: AutomationEngine;
  utmStore?: UtmPresetStore;
  brandKitStore?: BrandKitStore;
  hashtagStore?: HashtagStore;
  proofreadStore?: ProofreadIgnoreStore;
  sampleImageRgba?: (bytes: Uint8Array) => Promise<RgbaImage>;
}

export function defaultRendererDir(): string {
  return fileURLToPath(new URL("../renderer/", import.meta.url));
}

export function loadThemeTokens(
  rendererDir: string,
  theme: StudioTheme,
): Record<string, string> {
  const css = fs.readFileSync(path.join(rendererDir, "design-tokens.css"), "utf8");
  return resolveStudioTheme(parseDesignTokens(css), theme);
}
