import crypto from "node:crypto";
import type { PlatformId } from "../adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import type { IpcErrorCode, IpcResult } from "../shared/ipc-contract.ts";

const ERROR_MESSAGES: Record<IpcErrorCode, string> = {
  UNKNOWN_CHANNEL: "Unknown channel",
  INVALID_PAYLOAD: "Invalid payload",
  INTERNAL_ERROR: "Internal error",
  QUOTA_EXCEEDED: "Quota exceeded",
  REQUEST_CONFLICT: "Request conflict",
  SYNC_FAILED: "Platform sync failed",
  VAULT_MISSING_COOKIE: "Platform credentials are missing",
  MISSING_API_KEY: "LLM API key is not configured",
  INVALID_LLM_CONFIG: "Invalid LLM configuration",
  LLM_AUTH_FAILED: "LLM rejected the API key",
  LLM_RATE_LIMITED: "LLM rate limit reached",
  LLM_NETWORK_ERROR: "LLM network request failed",
  LLM_UPSTREAM_ERROR: "LLM upstream error",
  BRIEFING_FAILED: "Briefing generation failed",
  INVALID_LICENSE: "Invalid license",
  LICENSE_NOT_CONFIGURED: "License verification is not configured",
  UNKNOWN_SUBAGENT: "Unknown subagent type",
  MCP_NOT_CONFIGURED: "MCP import is not configured",
  MCP_IMPORT_FAILED: "MCP import failed",
  DRAFT_NOT_FOUND: "Draft not found",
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
  SCHEDULE_NOT_FOUND: "Schedule item not found",
  SCHEDULE_INVALID: "Schedule request is not valid",
  EVERGREEN_INVALID: "Evergreen entry is not valid",
  TWEET_EMPTY: "There is no tweet text to copy",
  COMPOSER_UNAVAILABLE: "The X composer is not available",
  COMPANION_UNAVAILABLE: "Companion service is not available",
  COMPANION_INVALID_MODE: "Companion mode is not valid",
  COMPANION_BIND_FAILED: "Companion server could not bind",
  COMPANION_NOT_RUNNING: "Companion server is not running",
  COMPANION_DEVICE_NOT_FOUND: "Companion device not found",
  INVALID_LAYOUT_SETTINGS: "Invalid layout settings",
  REVIEW_NOT_FOUND: "Review passage not found",
  IDEA_NOT_FOUND: "Idea not found",
  INVALID_VARIANT: "Channel variant is not valid",
  ASSET_IN_USE: "Image asset is still referenced by a draft",
  MEDIA_ASSET_MISSING: "Image asset is missing",
  GOAL_INVALID_PAYLOAD: "Writing goal is not valid",
  NEWSLETTER_INVALID_INPUT: "Newsletter input is not valid",
  INVALID_PERFORMANCE_RECORD: "Performance record is not valid",
  COVER_INVALID_OPTION: "Cover options are not valid",
  COVER_IMAGE_NOT_FOUND: "Cover base image was not found",
  COLLAGE_INVALID_OPTION: "Collage options are not valid",
  MOCKUP_INVALID_OPTION: "Mockup options are not valid",
  BRAND_KIT_INVALID: "Brand kit input is not valid",
  BRAND_KIT_NOT_FOUND: "Brand kit not found",
  BRAND_KIT_LIMIT: "At most five brand kits are allowed",
  BRAND_KIT_IMAGE_INVALID: "The logo image could not be sampled",
  HASHTAG_INVALID_SET: "Hashtag set input is not valid",
  HASHTAG_TAG_LIMIT: "Too many hashtags for this platform",
  HASHTAG_NOT_FOUND: "Hashtag set not found",
  SINGLE_TOKEN_TOO_LONG: "A single token exceeds the thread budget",
  INTERACTIVE_INVALID_BLOCK: "Interactive block is not valid",
  INTERACTIVE_ASSET_MISSING: "Interactive block image asset is missing",
  INVALID_CSV: "The CSV is not valid",
  BULK_MISSING_COLUMN: "A mapped CSV column is missing",
  BULK_ROW_LIMIT: "The bulk table has an unsupported row count",
  INVALID_MIX_TARGETS: "Content mix target shares are not valid",
  UNKNOWN_CATEGORY: "Unknown content category",
  INVALID_TIMEZONE: "The timezone is not a valid IANA zone",
  INVALID_AUTOMATION_ACTION: "The automation action is not allowed on save",
  UTM_INVALID_CONFIG: "The UTM preset is not valid",
  INVALID_ASSET: "The referenced image asset does not exist",
  ARTICLE_IMPORT_EMPTY: "The article HTML is empty",
  ARTICLE_IMPORT_TOO_LARGE: "The article HTML exceeds the size limit",
  LIBRARY_INVALID_VIEW: "The saved view is not valid",
  LIBRARY_VIEW_NOT_FOUND: "Saved view not found",
  LIBRARY_QUEUE_UNAVAILABLE: "The schedule queue is not available",
  UNAUTHORIZED_SENDER: "The IPC sender is not authorized",
};

export class MissingCookieError extends Error {
  constructor() {
    super("Missing platform cookie");
    this.name = "MissingCookieError";
  }
}

export function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

export function fail(code: IpcErrorCode, message?: string): IpcResult<never> {
  const detail = typeof message === "string" && message.trim().length > 0 ? message : ERROR_MESSAGES[code];
  return { ok: false, error: { code, message: detail } };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readOptionalRecord(payload: unknown): Record<string, unknown> | null {
  if (payload === undefined || payload === null) return {};
  return isRecord(payload) ? payload : null;
}

export function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? value : null;
}

export const PLATFORM_IDS: ReadonlySet<string> = new Set(SUPPORTED_PLATFORMS.map((p) => p.id));

export function parsePlatforms(value: unknown): PlatformId[] | null {
  const all = SUPPORTED_PLATFORMS.map((p) => p.id);
  if (value === undefined) return all;
  if (!Array.isArray(value)) return null;
  if (value.length === 0) return all;
  const seen = new Set<PlatformId>();
  const platforms: PlatformId[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !PLATFORM_IDS.has(item)) return null;
    const platform = item as PlatformId;
    if (seen.has(platform)) continue;
    seen.add(platform);
    platforms.push(platform);
  }
  return platforms;
}

export function resolveRequestId(value: unknown): string | null {
  if (value === undefined || value === null) return crypto.randomUUID();
  if (typeof value !== "string" || value.length < 1 || value.length > 128) return null;
  return value;
}
