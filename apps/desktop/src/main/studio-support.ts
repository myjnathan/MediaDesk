import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LlmClient } from "../core/briefing-engine.ts";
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

export type StudioHandler = (payload: unknown) => Promise<IpcResult<unknown>>;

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

export function fail(code: IpcErrorCode): IpcResult<never> {
  return { ok: false, error: { code, message: STUDIO_ERROR_MESSAGES[code] ?? code } };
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
