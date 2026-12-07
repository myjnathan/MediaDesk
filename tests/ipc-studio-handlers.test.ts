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
import {
  BriefingEngine,
  BriefingUpstreamError,
} from "../apps/desktop/src/core/briefing-engine.ts";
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
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import { TERMINAL_SUBAGENT_STATES } from "./helpers/ipc-workspace-harness.ts";

test("studio:edit rewrite returns a paragraph diff proposal without touching the draft", async () => {
  const harness = await makeStudioHarness({ styleMarkdown: "语气：克制、少形容词。" });
  const result = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "rewrite",
      message: "更简洁",
      selection: "原始正文",
      history: [
        { role: "user", content: "先把标题改短" },
        { role: "assistant", content: "标题已改短" },
      ],
    }),
  );

  assert.equal(result.draftId, harness.draftId);
  assert.equal(result.content, "# 原始标题\n\n原始正文");
  assert.equal(result.canUndo, false);
  assert.equal(result.canRedo, false);
  assert.equal(result.diff?.base, "# 原始标题\n\n原始正文");
  assert.equal(result.diff?.proposed, "改写后的正文");
  assert.equal(result.diff?.hunks.length, 1);
  assert.equal(result.diff?.hunks[0]!.kind, "replace");
  assert.ok(result.reply?.includes("段落修改建议"));

  assert.equal(harness.prompts.length, 1);
  const { prompt, config } = harness.prompts[0]!;
  assert.ok(prompt.includes("【个人风格】"));
  assert.ok(prompt.includes("语气：克制、少形容词。"));
  assert.ok(prompt.includes("【当前草稿】"));
  assert.ok(prompt.includes("原始正文"));
  assert.ok(prompt.includes("【选段】"));
  assert.ok(prompt.includes("【对话历史】\n用户：先把标题改短\n助手：标题已改短"));
  assert.ok(prompt.includes("【修改要求】\n更简洁"));
  assert.equal(config.apiKey, "sk-test-secret");
  assert.equal(config.model, "gpt-studio");
  assert.ok(!JSON.stringify(result).includes("sk-test-secret"));

  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 原始标题\n\n原始正文");
});

test("studio:edit rewrite sends real multi-turn chat messages to completeChat", async () => {
  const calls: { role: string; content: string }[][] = [];
  const harness = await makeStudioHarness({
    llmClient: {
      complete: async () => "unused",
      completeChat: async (messages) => {
        calls.push(messages);
        return "# 新标题\n\n新正文";
      },
    },
  });
  expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "rewrite",
      message: "再改一次",
      history: [
        { role: "user", content: "第一轮要求" },
        { role: "assistant", content: "第一轮结果" },
      ],
    }),
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(
    calls[0]!.map((message) => message.role),
    ["system", "user", "user", "assistant", "user"],
  );
  assert.equal(calls[0]!.at(-1)!.content, "再改一次");
  assert.equal(calls[0]![2]!.content, "第一轮要求");
  assert.equal(calls[0]![3]!.content, "第一轮结果");
});

test("studio:edit save, undo and redo persist editor history per draft", async () => {
  const harness = await makeStudioHarness();
  const saved = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "save",
      title: "改后标题",
      markdown: "# 改后标题\n\n新正文",
    }),
  );
  assert.equal(saved.content, "# 改后标题\n\n新正文");
  assert.equal(saved.title, "改后标题");
  assert.equal(saved.canUndo, true);
  assert.equal(saved.canRedo, false);

  const undone = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "undo" }),
  );
  assert.equal(undone.content, "# 原始标题\n\n原始正文");
  assert.equal(undone.canUndo, false);
  assert.equal(undone.canRedo, true);
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, "# 原始标题\n\n原始正文");

  const redone = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "redo" }),
  );
  assert.equal(redone.content, "# 改后标题\n\n新正文");
  assert.equal(redone.canUndo, true);
  assert.equal(redone.canRedo, false);

  const fresh = await makeStudioHarness();
  const freshUndo = expectOk<StudioEditResponse>(
    await fresh.handlers["studio:edit"]({ draftId: fresh.draftId, action: "undo" }),
  );
  assert.equal(freshUndo.content, "# 原始标题\n\n原始正文");
  assert.equal(freshUndo.canUndo, false);
});

test("studio:edit reports invalid payloads, missing drafts, missing keys and empty completions", async () => {
  const harness = await makeStudioHarness();
  assert.equal(
    expectError(
      await harness.handlers["studio:edit"]({ draftId: harness.draftId, action: "bogus" }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:edit"]({
        draftId: "missing",
        action: "save",
        markdown: "x",
      }),
    ).code,
    "DRAFT_NOT_FOUND",
  );

  const noKey = await makeStudioHarness({ withApiKey: false });
  assert.equal(
    expectError(
      await noKey.handlers["studio:edit"]({
        draftId: noKey.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "MISSING_API_KEY",
  );

  const empty = await makeStudioHarness({ llmClient: { complete: async () => "   " } });
  assert.equal(
    expectError(
      await empty.handlers["studio:edit"]({
        draftId: empty.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "EDIT_FAILED",
  );
});

test("studio:render-card builds 3:4 pages and captures PNGs when a capture is injected", async () => {
  const seen: string[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async (html) => {
      seen.push(html);
      return "data:image/png;base64,AAAA";
    },
  });
  const result = expectOk<StudioCardRenderResponse>(
    await harness.handlers["studio:render-card"]({ draftId: harness.draftId, theme: "apple" }),
  );

  assert.equal(result.theme, "apple");
  assert.equal(result.captured, true);
  assert.ok(result.pages.length >= 1);
  for (const [index, page] of result.pages.entries()) {
    assert.equal(page.index, index);
    assert.equal(page.width, 1080);
    assert.equal(page.height, 1440);
    assert.equal(page.width * 4, page.height * 3);
    assert.equal(page.pngDataUrl, "data:image/png;base64,AAAA");
    assert.ok(page.html.includes("Content-Security-Policy"));
    assert.ok(page.html.includes("var(--studio-"));
    assert.ok(!page.html.includes("<script"));
  }
  assert.equal(seen.length, result.pages.length);

  const bare = await makeStudioHarness();
  const uncaptured = expectOk<StudioCardRenderResponse>(
    await bare.handlers["studio:render-card"]({
      markdown: "# 标题\n\n正文",
      title: "标题",
      theme: "ink",
    }),
  );
  assert.equal(uncaptured.captured, false);
  assert.ok(uncaptured.pages.every((page) => page.pngDataUrl === undefined));
  assert.ok(uncaptured.pages[0]!.html.includes("studio-theme-ink"));

  assert.equal(
    expectError(
      await bare.handlers["studio:render-card"]({
        draftId: bare.draftId,
        markdown: "x",
        theme: "apple",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await bare.handlers["studio:render-card"]({ markdown: "x", theme: "neon" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await bare.handlers["studio:render-card"]({ draftId: "missing", theme: "apple" }),
    ).code,
    "DRAFT_NOT_FOUND",
  );
});

test("studio:wechat-theme renders semantic HTML with token colors", async () => {
  const harness = await makeStudioHarness();
  const result = expectOk<StudioWechatRenderResponse>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: "# 标题\n\n**粗体**正文",
      title: "标题",
      theme: "paper",
    }),
  );
  assert.equal(result.theme, "paper");
  assert.ok(result.html.includes("<h1"));
  assert.ok(result.html.includes("<strong style="));
  assert.ok(result.html.includes(">粗体</strong>"));
  assert.ok(result.html.includes("style="));
  assert.ok(!result.html.includes("<script"));
  assert.equal(
    expectError(await harness.handlers["studio:wechat-theme"]({ markdown: "x", theme: "bad" }))
      .code,
    "INVALID_PAYLOAD",
  );
});

test("studio:apply-diff applies only accepted hunks and preserves rejected prose", async () => {
  const original = "# 标题\n\n第一段原文\n\n保持不变的段落\n\n第二段原文";
  const revised = "# 标题\n\n第一段改后\n\n保持不变的段落\n\n第二段改后";
  const harness = await makeStudioHarness({
    draftMarkdown: original,
    llmClient: { complete: async () => revised },
  });
  const proposal = expectOk<StudioEditResponse>(
    await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "rewrite",
      message: "改两段",
    }),
  );
  assert.equal(proposal.content, original);
  assert.equal(proposal.diff?.hunks.length, 2);
  const first = proposal.diff!.hunks[0]!;
  const second = proposal.diff!.hunks[1]!;
  assert.equal(first.kind, "replace");
  assert.deepEqual(first.oldLines, ["第一段原文"]);
  assert.deepEqual(first.newLines, ["第一段改后"]);

  const applied = expectOk<StudioEditResponse>(
    await harness.handlers["studio:apply-diff"]({
      draftId: harness.draftId,
      baseContent: proposal.diff!.base,
      proposedContent: proposal.diff!.proposed,
      acceptedHunkIds: [first.id],
    }),
  );
  assert.equal(applied.content, "# 标题\n\n第一段改后\n\n保持不变的段落\n\n第二段原文");
  assert.equal(applied.canUndo, true);
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, applied.content);

  assert.equal(
    expectError(
      await harness.handlers["studio:apply-diff"]({
        draftId: harness.draftId,
        baseContent: original,
        proposedContent: revised,
        acceptedHunkIds: [second.id],
      }),
    ).code,
    "REQUEST_CONFLICT",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:apply-diff"]({
        draftId: harness.draftId,
        baseContent: applied.content,
        proposedContent: revised,
        acceptedHunkIds: ["hunk-99"],
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await harness.handlers["studio:apply-diff"]({ draftId: harness.draftId })).code,
    "INVALID_PAYLOAD",
  );
});

test("studio:edit maps structured provider diagnostics to LLM error codes", async () => {
  const makeFailingHarness = (status: number, reason?: "network" | "timeout") =>
    makeStudioHarness({
      llmClient: {
        complete: async () => {
          throw new BriefingUpstreamError(reason ?? "http", status, {
            provider: "DeepSeek",
            providerMessage: status === 401 ? "Incorrect API key provided" : undefined,
            providerCode: status === 401 ? "invalid_api_key" : undefined,
          });
        },
      },
    });

  const unauthorized = await makeFailingHarness(401);
  const authError = expectError(
    await unauthorized.handlers["studio:edit"]({
      draftId: unauthorized.draftId,
      action: "rewrite",
      message: "改",
    }),
  );
  assert.equal(authError.code, "LLM_AUTH_FAILED");
  assert.ok(authError.message.includes("DeepSeek"));
  assert.ok(authError.message.includes("Incorrect API key provided"));
  assert.ok(authError.message.includes("invalid_api_key"));
  assert.ok(!authError.message.includes("sk-test-secret"));

  const limited = await makeFailingHarness(429);
  assert.equal(
    expectError(
      await limited.handlers["studio:edit"]({
        draftId: limited.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "LLM_RATE_LIMITED",
  );

  const offline = await makeFailingHarness(0, "network");
  assert.equal(
    expectError(
      await offline.handlers["studio:edit"]({
        draftId: offline.draftId,
        action: "rewrite",
        message: "改",
      }),
    ).code,
    "LLM_NETWORK_ERROR",
  );
});

test("studio:guardrail matches the guardrail subagent report", async () => {
  const harness = await makeStudioHarness();
  const input = {
    draftId: harness.draftId,
    platform: "xiaohongshu",
    title: "原始标题",
    cardPages: [
      { width: 1080, height: 1440 },
      { width: 1000, height: 1000 },
    ],
  };
  const ipc = expectOk<GuardrailReport>(await harness.handlers["studio:guardrail"](input));
  assert.equal(ipc.platform, "xiaohongshu");
  assert.equal(ipc.ok, false);
  assert.ok(ipc.findings.some((finding) => finding.code === "CARD_ASPECT_RATIO"));

  const started = expectOk<RemoteSubagent>(
    await harness.handlers["subagents:start"]({ type: "guardrail", input }),
  );
  let record: RemoteSubagent | undefined;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const workspace = expectOk<WorkspaceSnapshot>(
      await harness.handlers["workspace:snapshot"](undefined),
    );
    record = workspace.subagents.find((item) => item.id === started.id);
    if (record && TERMINAL_SUBAGENT_STATES.has(record.state)) break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.deepEqual(record?.result, ipc);

  assert.equal(
    expectError(await harness.handlers["studio:guardrail"]({ markdown: "x", platform: "weibo" }))
      .code,
    "INVALID_PAYLOAD",
  );
});

