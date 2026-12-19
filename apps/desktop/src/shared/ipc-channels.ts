export const IPC_CHANNELS = [
  "platforms:list",
  "platforms:sync",
  "platforms:sync-batch",
  "platforms:qr-login",
  "platforms:session-start",
  "platforms:session-status",
  "platforms:session-close",
  "vault:list",
  "vault:set",
  "llm:get-config",
  "llm:set-config",
  "llm:providers-list",
  "llm:provider-save",
  "llm:provider-activate",
  "llm:provider-duplicate",
  "llm:provider-delete",
  "llm:provider-reorder",
  "llm:fetch-models",
  "llm:speedtest-endpoints",
  "llm:import-ccswitch",
  "briefing:generate",
  "billing:status",
  "billing:activate",
  "apikeys:list",
  "apikeys:issue",
  "apikeys:revoke",
  "workspace:snapshot",
  "cli:exec",
  "subagents:start",
  "subagents:cancel",
  "creator:tools",
  "mcp:import-draft",
  "mcp:list-servers",
  "mcp:import-json",
  "mcp:save-server",
  "mcp:remove-server",
  "mcp:test-connection",
  "mcp:list-tools",
  "style:save",
  "studio:edit",
  "studio:apply-diff",
  "studio:render-card",
  "studio:wechat-theme",
  "studio:guardrail",
  "studio:style-check",
  "studio:typography-check",
  "studio:typography-apply",
  "studio:title-score",
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "studio:copy-wechat",
  "studio:export-cards",
  "studio:reveal-export",
  "studio:get-variant",
  "studio:save-variant",
  "studio:remove-variant",
  "studio:quote-card-render",
  "studio:quote-card-save",
  "studio:follow-card-render",
  "studio:follow-card-save",
  "studio:code-card-render",
  "studio:code-card-save",
  "studio:chart-card-render",
  "studio:chart-card-save",
  "studio:newsletter-preview",
  "studio:newsletter-export",
  "studio:cover-render",
  "studio:cover-save",
  "studio:collage-render",
  "studio:collage-save",
  "studio:mockup-render",
  "studio:mockup-save",
  "studio:brand-kit-list",
  "studio:brand-kit-save",
  "studio:brand-kit-delete",
  "studio:brand-kit-extract-palette",
  "studio:brand-kit-preview",
  "studio:hashtag-list",
  "studio:hashtag-save",
  "studio:hashtag-delete",
  "studio:hashtag-audit",
  "studio:hashtag-insert",
  "studio:proofread-scan",
  "studio:proofread-apply",
  "studio:proofread-ignore",
  "studio:history-list",
  "studio:history-preview",
  "studio:history-snapshot",
  "studio:history-restore",
  "studio:thread-plan",
  "studio:outline",
  "studio:wechat-interactive",
  "studio:bulk-preview",
  "studio:bulk-export",
  "studio:utm-config-get",
  "studio:utm-config-save",
  "studio:utm-preview",
  "studio:article-import-preview",
  "studio:article-import-create",
  "x:copy-compliant-tweet",
  "x:open-composer",
  "drafts:create",
  "templates:list",
  "templates:save",
  "templates:delete",
  "templates:resolve",
  "calendar:list-nodes",
  "calendar:create-draft",
  "calendar:schedule-node",
  "llm:test-connection",
  "schedule:list",
  "schedule:create",
  "schedule:reschedule",
  "schedule:complete",
  "schedule:queue-state",
  "schedule:queue-save",
  "schedule:queue-next-slot",
  "schedule:evergreen-list",
  "schedule:evergreen-save",
  "schedule:evergreen-remove",
  "schedule:evergreen-recycle",
  "schedule:feed-plan",
  "schedule:feed-cover",
  "schedule:feed-reorder",
  "schedule:content-mix-get",
  "schedule:content-mix-save",
  "schedule:content-mix-assign",
  "schedule:content-mix-suggest",
  "schedule:content-mix-fill",
  "schedule:bulk-import-preview",
  "schedule:bulk-import-apply",
  "review:daily",
  "review:save-passage",
  "review:grade",
  "ideas:list",
  "ideas:create",
  "ideas:update",
  "ideas:delete",
  "ideas:convert-to-draft",
  "ideas:schedule",
  "media:import",
  "media:list",
  "media:search",
  "media:update-meta",
  "media:delete",
  "media:suggest-illustrations",
  "links:backlinks",
  "links:unlinked",
  "links:convert",
  "goals:summary",
  "goals:set-daily-target",
  "goals:set-deadline",
  "goals:remove-deadline",
  "analytics:overview",
  "analytics:record-performance",
  "analytics:apply-bucket",
  "companion:status",
  "companion:configure",
  "companion:pairing-offer",
  "companion:cancel-pairing",
  "companion:revoke-device",
  "agent:prompt",
  "agent:abort",
  "agent:reset",
  "automation:list-rules",
  "automation:save-rule",
  "automation:toggle-rule",
  "automation:delete-rule",
  "automation:preview",
  "automation:run-log",
  "library:rows",
  "library:view-save",
  "library:view-list",
  "library:view-delete",
  "library:queue-selection",
  "muse:read-asset",
  "viral:get-state",
  "viral:set-key",
  "viral:check-balance",
  "viral:load-demo",
  "viral:collect",
  "viral:synthesize",
  "viral:generate-cover",
  "tailremote:status",
  "tailremote:install",
  "tailremote:start",
  "tailremote:stop",
  "tailremote:open-app",
  "tailremote:direct",
  "tailremote:display",
  "tailremote:wake",
] as const;

export type IpcChannel = (typeof IPC_CHANNELS)[number];

export type IpcErrorCode =
  | "UNKNOWN_CHANNEL"
  | "INVALID_PAYLOAD"
  | "INTERNAL_ERROR"
  | "QUOTA_EXCEEDED"
  | "REQUEST_CONFLICT"
  | "SYNC_FAILED"
  | "VAULT_MISSING_COOKIE"
  | "MISSING_API_KEY"
  | "INVALID_LLM_CONFIG"
  | "LLM_AUTH_FAILED"
  | "LLM_RATE_LIMITED"
  | "LLM_NETWORK_ERROR"
  | "LLM_UPSTREAM_ERROR"
  | "BRIEFING_FAILED"
  | "INVALID_LICENSE"
  | "LICENSE_NOT_CONFIGURED"
  | "UNKNOWN_SUBAGENT"
  | "MCP_NOT_CONFIGURED"
  | "MCP_IMPORT_FAILED"
  | "DRAFT_NOT_FOUND"
  | "PUSH_NOT_CONFIGURED"
  | "RENDER_FAILED"
  | "EDIT_FAILED"
  | "GUARDRAIL_BLOCKED"
  | "SESSION_NOT_READY"
  | "SESSION_EXPIRED"
  | "HUMAN_ACTION_REQUIRED"
  | "DRAFT_UNSUPPORTED"
  | "MCP_INVALID_JSON"
  | "MCP_UNKNOWN_SERVER"
  | "MCP_SECRET_MISSING"
  | "CLIPBOARD_UNAVAILABLE"
  | "EXPORT_FAILED"
  | "PATH_NOT_ALLOWED"
  | "SCHEDULE_NOT_FOUND"
  | "SCHEDULE_INVALID"
  | "EVERGREEN_INVALID"
  | "TWEET_EMPTY"
  | "COMPOSER_UNAVAILABLE"
  | "COMPANION_UNAVAILABLE"
  | "COMPANION_INVALID_MODE"
  | "COMPANION_BIND_FAILED"
  | "COMPANION_NOT_RUNNING"
  | "COMPANION_DEVICE_NOT_FOUND"
  | "INVALID_LAYOUT_SETTINGS"
  | "REVIEW_NOT_FOUND"
  | "IDEA_NOT_FOUND"
  | "INVALID_VARIANT"
  | "ASSET_IN_USE"
  | "MEDIA_ASSET_MISSING"
  | "GOAL_INVALID_PAYLOAD"
  | "NEWSLETTER_INVALID_INPUT"
  | "INVALID_PERFORMANCE_RECORD"
  | "COVER_INVALID_OPTION"
  | "COVER_IMAGE_NOT_FOUND"
  | "COLLAGE_INVALID_OPTION"
  | "MOCKUP_INVALID_OPTION"
  | "BRAND_KIT_INVALID"
  | "BRAND_KIT_NOT_FOUND"
  | "BRAND_KIT_LIMIT"
  | "BRAND_KIT_IMAGE_INVALID"
  | "HASHTAG_INVALID_SET"
  | "HASHTAG_TAG_LIMIT"
  | "HASHTAG_NOT_FOUND"
  | "SINGLE_TOKEN_TOO_LONG"
  | "INTERACTIVE_INVALID_BLOCK"
  | "INTERACTIVE_ASSET_MISSING"
  | "INVALID_CSV"
  | "BULK_MISSING_COLUMN"
  | "BULK_ROW_LIMIT"
  | "INVALID_MIX_TARGETS"
  | "UNKNOWN_CATEGORY"
  | "INVALID_TIMEZONE"
  | "INVALID_AUTOMATION_ACTION"
  | "UTM_INVALID_CONFIG"
  | "INVALID_ASSET"
  | "ARTICLE_IMPORT_EMPTY"
  | "ARTICLE_IMPORT_TOO_LARGE"
  | "LIBRARY_INVALID_VIEW"
  | "LIBRARY_VIEW_NOT_FOUND"
  | "LIBRARY_QUEUE_UNAVAILABLE"
  | "UNAUTHORIZED_SENDER";

export const IPC_ERROR_CODES: readonly IpcErrorCode[] = [
  "UNKNOWN_CHANNEL",
  "INVALID_PAYLOAD",
  "INTERNAL_ERROR",
  "QUOTA_EXCEEDED",
  "REQUEST_CONFLICT",
  "SYNC_FAILED",
  "VAULT_MISSING_COOKIE",
  "MISSING_API_KEY",
  "INVALID_LLM_CONFIG",
  "LLM_AUTH_FAILED",
  "LLM_RATE_LIMITED",
  "LLM_NETWORK_ERROR",
  "LLM_UPSTREAM_ERROR",
  "BRIEFING_FAILED",
  "INVALID_LICENSE",
  "LICENSE_NOT_CONFIGURED",
  "UNKNOWN_SUBAGENT",
  "MCP_NOT_CONFIGURED",
  "MCP_IMPORT_FAILED",
  "DRAFT_NOT_FOUND",
  "PUSH_NOT_CONFIGURED",
  "RENDER_FAILED",
  "EDIT_FAILED",
  "GUARDRAIL_BLOCKED",
  "SESSION_NOT_READY",
  "SESSION_EXPIRED",
  "HUMAN_ACTION_REQUIRED",
  "DRAFT_UNSUPPORTED",
  "MCP_INVALID_JSON",
  "MCP_UNKNOWN_SERVER",
  "MCP_SECRET_MISSING",
  "CLIPBOARD_UNAVAILABLE",
  "EXPORT_FAILED",
  "PATH_NOT_ALLOWED",
  "SCHEDULE_NOT_FOUND",
  "SCHEDULE_INVALID",
  "EVERGREEN_INVALID",
  "TWEET_EMPTY",
  "COMPOSER_UNAVAILABLE",
  "COMPANION_UNAVAILABLE",
  "COMPANION_INVALID_MODE",
  "COMPANION_BIND_FAILED",
  "COMPANION_NOT_RUNNING",
  "COMPANION_DEVICE_NOT_FOUND",
  "INVALID_LAYOUT_SETTINGS",
  "REVIEW_NOT_FOUND",
  "IDEA_NOT_FOUND",
  "INVALID_VARIANT",
  "ASSET_IN_USE",
  "MEDIA_ASSET_MISSING",
  "GOAL_INVALID_PAYLOAD",
  "NEWSLETTER_INVALID_INPUT",
  "INVALID_PERFORMANCE_RECORD",
  "COVER_INVALID_OPTION",
  "COVER_IMAGE_NOT_FOUND",
  "COLLAGE_INVALID_OPTION",
  "MOCKUP_INVALID_OPTION",
  "BRAND_KIT_INVALID",
  "BRAND_KIT_NOT_FOUND",
  "BRAND_KIT_LIMIT",
  "BRAND_KIT_IMAGE_INVALID",
  "HASHTAG_INVALID_SET",
  "HASHTAG_TAG_LIMIT",
  "HASHTAG_NOT_FOUND",
  "SINGLE_TOKEN_TOO_LONG",
  "INTERACTIVE_INVALID_BLOCK",
  "INTERACTIVE_ASSET_MISSING",
  "INVALID_CSV",
  "BULK_MISSING_COLUMN",
  "BULK_ROW_LIMIT",
  "INVALID_MIX_TARGETS",
  "UNKNOWN_CATEGORY",
  "INVALID_TIMEZONE",
  "INVALID_AUTOMATION_ACTION",
  "UTM_INVALID_CONFIG",
  "INVALID_ASSET",
  "ARTICLE_IMPORT_EMPTY",
  "ARTICLE_IMPORT_TOO_LARGE",
  "LIBRARY_INVALID_VIEW",
  "LIBRARY_VIEW_NOT_FOUND",
  "LIBRARY_QUEUE_UNAVAILABLE",
  "UNAUTHORIZED_SENDER",
];

export interface IpcError {
  code: IpcErrorCode;
  message: string;
}

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };

const CHANNEL_SET: ReadonlySet<string> = new Set(IPC_CHANNELS);

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === "string" && CHANNEL_SET.has(value);
}
