import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";
import { ApiKeyStore } from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";
import type { BriefingByokConfig, LlmClient } from "../apps/desktop/src/core/briefing-engine.ts";
import { BriefingEngine } from "../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../apps/desktop/src/core/snapshot-store.ts";
import type { LicenseClaims } from "../apps/license-server/src/server.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import type {
  DesktopIpcDependencies,
  IpcHandlers,
} from "../apps/desktop/src/main/index.ts";
import type { SessionCaptureManager } from "../apps/desktop/src/main/session-capture.ts";
import { DraftUnsupportedError } from "../apps/desktop/src/adapters/draft-push.ts";
import type { MediaAsset } from "../apps/desktop/src/adapters/media-upload.ts";
import {
  SessionExpiredError,
  SessionNotReadyError,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import type {
  SessionContext,
  SessionPhase,
  SessionStatusView,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import {
  SECURE_WEB_PREFERENCES,
  createDesktopServices,
  createIpcHandlers,
  launchDesktopApp,
  secureWebPreferences,
  startHeadlessCore,
  windowChromeOptions,
} from "../apps/desktop/src/main/index.ts";
import type {
  IpcResult,
  StudioAction,
  StudioCardRenderRequest,
  StudioCardRenderResponse,
  StudioCopyWechatResponse,
  StudioEditRequest,
  StudioEditResponse,
  StudioExportCardsResponse,
  StudioRevealExportResponse,
  StudioGuardrailRequest,
  StudioGuardrailResponse,
  StudioPushRequest,
  StudioPushResponse,
  StudioWechatRenderRequest,
  StudioWechatRenderResponse,
  WorkspaceDraft,
  WorkspaceSnapshot,
  DraftTargetPlatform,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import {
  IPC_CHANNELS,
  IPC_ERROR_CODES,
  isIpcChannel,
} from "../apps/desktop/src/shared/ipc-contract.ts";
import type { RemoteSubagent } from "../packages/core/src/contracts/remote-api.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import type { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import type {
  McpContentSource,
  McpDraft,
  McpDraftRequest,
  McpServerSummary,
} from "../packages/core/src/mcp-client/index.ts";
import { FileStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { ScheduleStore, SCHEDULE_STORAGE_KEY } from "../packages/core/src/schedule/index.ts";
import type { ScheduleNotification } from "../packages/core/src/schedule/index.ts";
import {
  createElectronNotifier,
  createScheduleServices,
} from "../apps/desktop/src/main/schedule.ts";
import type { DraftPushInput, DraftPushTransport } from "../packages/core/src/studio/draft-first.ts";
import type { GuardrailReport } from "../packages/core/src/studio/guardrail.ts";
import {
  LLM_API_KEY_ID,
  LLM_CONFIG_ID,
  registerGuardrailSubagent,
} from "../apps/desktop/src/main/studio.ts";
import {
  createElectronCardCapture,
  renderCardPagesToPng,
} from "../apps/desktop/src/main/card-capture.ts";
import { buildCardPages } from "../packages/core/src/studio/card-renderer.ts";
import { createPreloadApi, installPreloadBridge } from "../apps/desktop/src/preload/index.ts";
import type { SafeStorageLike } from "../apps/desktop/src/main/vault-bootstrap.ts";
import {
  VAULT_PASSPHRASE_FILE,
  resolveVaultPassphrase,
} from "../apps/desktop/src/main/vault-bootstrap.ts";
// --- Task 1: shared IPC contract ------------------------------------------------

test("IPC contract covers exactly the 191 documented channels", () => {
  const expected = [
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
    "x:copy-compliant-tweet",
    "x:open-composer",
    "drafts:create",
    "templates:list",
    "templates:save",
    "templates:delete",
    "templates:resolve",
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
    "companion:status",
    "companion:configure",
    "companion:pairing-offer",
    "companion:cancel-pairing",
    "companion:revoke-device",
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
    "calendar:list-nodes",
    "calendar:create-draft",
    "calendar:schedule-node",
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
  ];
  assert.equal(IPC_CHANNELS.length, expected.length);
  assert.equal(IPC_CHANNELS.length, 191);
  assert.deepEqual([...IPC_CHANNELS].sort(), [...expected].sort());
  assert.equal(new Set(IPC_CHANNELS).size, IPC_CHANNELS.length);
  for (const channel of IPC_CHANNELS) {
    assert.equal(isIpcChannel(channel), true);
  }
});

test("IPC error codes cover exactly the 81 documented codes", () => {
  const expected = [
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
    "INVALID_TIMEZONE",
    "INVALID_AUTOMATION_ACTION",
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
    "SINGLE_TOKEN_TOO_LONG",
    "INTERACTIVE_INVALID_BLOCK",
    "INTERACTIVE_ASSET_MISSING",
    "INVALID_CSV",
    "BULK_MISSING_COLUMN",
    "BULK_ROW_LIMIT",
    "INVALID_MIX_TARGETS",
    "UNKNOWN_CATEGORY",
    "UTM_INVALID_CONFIG",
    "INVALID_ASSET",
    "ARTICLE_IMPORT_EMPTY",
    "ARTICLE_IMPORT_TOO_LARGE",
    "BRAND_KIT_INVALID",
    "BRAND_KIT_NOT_FOUND",
    "BRAND_KIT_LIMIT",
    "BRAND_KIT_IMAGE_INVALID",
    "HASHTAG_INVALID_SET",
    "HASHTAG_TAG_LIMIT",
    "HASHTAG_NOT_FOUND",
    "LIBRARY_INVALID_VIEW",
    "LIBRARY_VIEW_NOT_FOUND",
    "LIBRARY_QUEUE_UNAVAILABLE",
    "UNAUTHORIZED_SENDER",
  ];
  assert.equal(IPC_ERROR_CODES.length, 82);
  assert.deepEqual([...IPC_ERROR_CODES].sort(), [...expected].sort());
  assert.equal(new Set(IPC_ERROR_CODES).size, IPC_ERROR_CODES.length);
});

test("studio request/response shapes are declared for all five channels", () => {
  const edit: StudioEditResponse = {
    draftId: "draft_1",
    content: "# hi",
    title: "标题",
    canUndo: true,
    canRedo: false,
  };
  const card: StudioCardRenderResponse = {
    theme: "apple",
    captured: false,
    pages: [{ index: 0, width: 1080, height: 1440, html: "<html></html>" }],
  };
  const wechat: StudioWechatRenderResponse = {
    theme: "paper",
    html: "<h1>x</h1>",
    presetId: "minimal",
    layout: {
      lineHeight: 1.75,
      letterSpacing: 0,
      paragraphSpacing: 16,
      firstLineIndent: 0,
      sidePadding: 0,
      justify: false,
    },
    blocks: [{ type: "heading", level: 1, text: "x" }],
    footnotes: [],
  };
  const guardrail: StudioGuardrailResponse = {
    platform: "douyin",
    ok: true,
    findings: [],
    counts: { block: 0, warn: 0 },
  };
  const push: StudioPushResponse = {
    draftId: "draft_1",
    platform: "xiaohongshu",
    mode: "drafts",
    autoPublish: false,
  };
  const action: StudioAction = "rewrite";
  assert.equal(edit.canUndo, true);
  assert.equal(card.pages[0]!.width * 4, card.pages[0]!.height * 3);
  assert.equal(wechat.theme, "paper");
  assert.equal(guardrail.ok, true);
  assert.equal(push.autoPublish, false);
  assert.equal(action, "rewrite");

  const editRequest: StudioEditRequest = {
    draftId: "draft_1",
    action: "rewrite",
    message: "更简洁",
    selection: "选段",
  };
  const cardRequest: StudioCardRenderRequest = { markdown: "# hi", theme: "apple" };
  const wechatRequest: StudioWechatRenderRequest = { markdown: "# hi", theme: "paper" };
  const guardrailRequest: StudioGuardrailRequest = {
    markdown: "# hi",
    platform: "xiaohongshu",
    cardPages: [{ width: 1080, height: 1440 }],
  };
  const pushRequest: StudioPushRequest = {
    draftId: "draft_1",
    platform: "douyin",
    cardPages: [{ width: 1080, height: 1440 }],
  };
  assert.equal(editRequest.action, "rewrite");
  assert.equal(cardRequest.theme, "apple");
  assert.equal(wechatRequest.markdown, "# hi");
  assert.equal(guardrailRequest.platform, "xiaohongshu");
  assert.deepEqual(pushRequest.cardPages, [{ width: 1080, height: 1440 }]);
});

test("isIpcChannel accepts known channels and rejects unknown values", () => {
  for (const channel of IPC_CHANNELS) {
    assert.equal(isIpcChannel(channel), true);
  }
  for (const bad of ["nope", "", "platforms:list ", 42, null, undefined, {}]) {
    assert.equal(isIpcChannel(bad), false);
  }
});

