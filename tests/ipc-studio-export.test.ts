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
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { PNG_DATA_URL, makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

test("studio:push-drafts enforces the guardrail before invoking the draft transport", async () => {
  const dirty = await makeStudioHarness({
    draftMarkdown: "# 标题\n\n加微信领取福利",
  });
  const blocked = expectError(
    await dirty.handlers["studio:push-drafts"]({ draftId: dirty.draftId, platform: "douyin" }),
  );
  assert.equal(blocked.code, "GUARDRAIL_BLOCKED");
  assert.equal(dirty.pushes.length, 0);

  const harness = await makeStudioHarness();
  const pushed = expectOk<StudioPushResponse>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.equal(pushed.mode, "drafts");
  assert.equal(pushed.autoPublish, false);
  assert.equal(pushed.platform, "xiaohongshu");
  assert.equal(pushed.remoteDraftId, "remote-1");
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]!.platform, "xiaohongshu");
  assert.equal(harness.pushes[0]!.draftId, harness.draftId);
  const persisted = await harness.runtime.getDraft(harness.draftId);
  assert.equal(persisted.status, "pushed");
  assert.equal(persisted.pushMode, "drafts");

  assert.equal(
    expectError(
      await harness.handlers["studio:push-drafts"]({
        draftId: "missing",
        platform: "douyin",
      }),
    ).code,
    "DRAFT_NOT_FOUND",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:push-drafts"]({
        draftId: harness.draftId,
        platform: "weibo",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );

  const off = await makeStudioHarness({ withTransport: false });
  assert.equal(
    expectError(
      await off.handlers["studio:push-drafts"]({ draftId: off.draftId, platform: "douyin" }),
    ).code,
    "PUSH_NOT_CONFIGURED",
  );
});

test("studio:copy-wechat writes compiled text and html to the clipboard exactly once", async () => {
  const calls: Array<{ text: string; html?: string }> = [];
  const harness = await makeStudioHarness({
    clipboard: {
      write: (data) => {
        calls.push(data);
      },
    },
  });
  const result = expectOk<StudioCopyWechatResponse>(
    await harness.handlers["studio:copy-wechat"]({
      markdown: "# 标题\n\n**粗体**正文",
      title: "标题",
      theme: "apple",
    }),
  );
  assert.equal(calls.length, 1);
  assert.equal(result.copied, true);
  assert.equal(result.html, calls[0]!.html);
  assert.ok(calls[0]!.text.includes("标题"));
  assert.ok(calls[0]!.html!.includes('style="'));
  assert.ok(calls[0]!.html!.includes("<strong"));
  assert.ok(calls[0]!.html!.includes("粗体"));
  assert.deepEqual(result.warnings, []);

  const bare = await makeStudioHarness();
  assert.equal(
    expectError(
      await bare.handlers["studio:copy-wechat"]({ markdown: "正文", theme: "apple" }),
    ).code,
    "CLIPBOARD_UNAVAILABLE",
  );
});

test("studio:export-cards writes numbered PNGs, a single ZIP, and honours cancel", async () => {
  const writes = new Map<string, Uint8Array>();
  const pngDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-png-"));
  const zipDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-zip-"));
  let target: string | null = pngDir;
  let chooseCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => {
      chooseCalls += 1;
      return target;
    },
    writeFile: async (filePath, data) => {
      writes.set(filePath, data);
    },
    draftMarkdown: "# 标题\n\n第一页正文",
  });

  const png = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 1,
      format: "png",
    }),
  );
  assert.equal(png.cancelled, false);
  if (png.cancelled) return;
  assert.equal(png.directory, path.resolve(pngDir));
  assert.equal(png.scale, 1);
  assert.ok(png.pageCount >= 2);
  assert.equal(png.files.length, png.pageCount);
  assert.match(path.basename(png.files[0]!), /^01-.+\.png$/);
  for (const file of png.files) {
    assert.match(path.basename(file), /^\d{2}-.+\.png$/);
    const bytes = writes.get(file)!;
    assert.ok(bytes instanceof Uint8Array);
    assert.deepEqual(Array.from(bytes.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  }

  target = zipDir;
  const zip = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 2,
      format: "zip",
    }),
  );
  assert.equal(zip.cancelled, false);
  if (zip.cancelled) return;
  assert.equal(zip.scale, 2);
  assert.ok(zip.zipPath);
  assert.equal(zip.files.length, 1);
  assert.equal(zip.files[0], zip.zipPath);
  assert.match(zip.zipPath!, /\.zip$/);
  const archive = writes.get(zip.zipPath!)!;
  assert.deepEqual(Array.from(archive.subarray(0, 4)), [0x50, 0x4b, 0x03, 0x04]);

  const beforeCancel = writes.size;
  target = null;
  const cancelled = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "apple",
      scale: 1,
      format: "png",
    }),
  );
  assert.deepEqual(cancelled, { cancelled: true });
  assert.equal(writes.size, beforeCancel);
});

test("studio:export-cards rejects documents beyond the page ceiling", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-export-limit-"));
  let chooseCalls = 0;
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => {
      chooseCalls += 1;
      return dir;
    },
    writeFile: async () => {},
  });
  const markdown = Array.from({ length: 4200 }, () => "---").join("\n");
  assert.equal(
    expectError(
      await harness.handlers["studio:export-cards"]({
        markdown,
        title: "超长文档",
        theme: "ink",
        scale: 1,
        format: "png",
      }),
    ).code,
    "EXPORT_FAILED",
  );
  assert.equal(chooseCalls, 0);
});

test("studio:reveal-export only reveals directories registered by a successful export", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-reveal-"));
  const revealed: string[] = [];
  const harness = await makeStudioHarness({
    captureCardHtml: async () => PNG_DATA_URL,
    chooseDirectory: async () => dir,
    writeFile: async () => {},
    revealPath: (filePath) => {
      revealed.push(filePath);
    },
  });

  assert.equal(
    expectError(await harness.handlers["studio:reveal-export"]({ path: dir })).code,
    "PATH_NOT_ALLOWED",
  );
  assert.equal(revealed.length, 0);

  const exported = expectOk<StudioExportCardsResponse>(
    await harness.handlers["studio:export-cards"]({
      draftId: harness.draftId,
      theme: "paper",
      scale: 1,
      format: "png",
    }),
  );
  assert.equal(exported.cancelled, false);
  if (exported.cancelled) return;

  const file = exported.files[0]!;
  const revealResult = expectOk<StudioRevealExportResponse>(
    await harness.handlers["studio:reveal-export"]({ path: file }),
  );
  assert.equal(revealResult.revealed, true);
  assert.deepEqual(revealed, [path.resolve(file)]);

  assert.equal(
    expectError(
      await harness.handlers["studio:reveal-export"]({ path: path.join(dir, "..", "escape.png") }),
    ).code,
    "PATH_NOT_ALLOWED",
  );
  assert.equal(
    expectError(await harness.handlers["studio:reveal-export"]({ path: "/tmp" })).code,
    "PATH_NOT_ALLOWED",
  );
});

test("studio:wechat-theme applies preset layout and rejects invalid selections", async () => {
  const harness = await makeStudioHarness();
  const result = expectOk<StudioWechatRenderResponse>(
    await harness.handlers["studio:wechat-theme"]({
      markdown: "# 标题\n\n段落\n\n---\n\n## 第二节",
      theme: "apple",
      presetId: "magazine",
      layout: {
        lineHeight: 2,
        letterSpacing: "0.5px",
        firstLineIndent: "2em",
        sidePadding: 20,
        justify: true,
      },
    }),
  );
  assert.equal(result.presetId, "magazine");
  assert.equal(result.layout.lineHeight, 2);
  assert.equal(result.layout.firstLineIndent, 2);
  assert.ok(result.blocks.length > 0);
  assert.ok(result.html.includes('data-divider="numbered"'));
  assert.ok(result.html.includes("border-left:4px solid"));
  assert.ok(result.html.includes("text-align:justify;"));
  assert.ok(result.html.includes("text-indent:2em;"));

  assert.equal(
    expectError(
      await harness.handlers["studio:wechat-theme"]({
        markdown: "正文",
        theme: "apple",
        presetId: "nope",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:wechat-theme"]({
        markdown: "正文",
        theme: "apple",
        layout: { lineHeight: "tall" },
      }),
    ).code,
    "INVALID_LAYOUT_SETTINGS",
  );
});

test("studio:copy-wechat writes the preset-styled html to the clipboard", async () => {
  const calls: Array<{ text: string; html?: string }> = [];
  const harness = await makeStudioHarness({
    clipboard: {
      write: (data) => {
        calls.push(data);
      },
    },
  });
  const result = expectOk<StudioCopyWechatResponse>(
    await harness.handlers["studio:copy-wechat"]({
      markdown: "# 标题\n\n段落\n\n---",
      theme: "apple",
      presetId: "magazine",
      layout: { lineHeight: 2, firstLineIndent: "2em" },
    }),
  );
  assert.equal(calls.length, 1);
  assert.equal(result.html, calls[0]!.html);
  assert.ok(result.html.includes('data-divider="numbered"'));
  assert.ok(result.html.includes("line-height:2;"));
});


test("card export identifies the failed stage and never exposes raw errors", async () => {
  for (const step of ["选择目录", "截取第 2 页", "解码第 2 页", "写入 ZIP"]) {
    let writes = 0;
    const crash = (): never => { throw new Error("/private/secret-user/title"); };
    const harness = await makeStudioHarness({
      chooseDirectory: async () => step === "选择目录" ? crash() : os.tmpdir(),
      captureCardHtml: async (_html, page) => {
        if (page.index === 1 && step.startsWith("截取")) crash();
        if (page.index === 1 && step.startsWith("解码")) return "data:,";
        return PNG_DATA_URL;
      },
      writeFile: async () => { writes += 1; crash(); },
    });
    const error = expectError(await harness.handlers["studio:export-cards"]({
      markdown: "正文", title: "标题", theme: "apple", scale: 1, format: "zip",
    }));
    assert.equal(error.code, "EXPORT_FAILED");
    assert.ok(error.message.includes(step), error.message);
    assert.doesNotMatch(error.message, /secret-user/);
    assert.equal(writes, step === "写入 ZIP" ? 1 : 0);
  }
});
