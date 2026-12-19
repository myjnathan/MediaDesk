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
import { expectError, expectOk, makeHarness } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import { makeFakeSessions, sessionContext } from "./helpers/ipc-session-harness.ts";

test("studio:push-drafts-batch rewrites media before guardrail and pushing", async () => {
  const originalFetch = globalThis.fetch;
  const uploads: Array<{ url: string; headers: Record<string, string> }> = [];
  try {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      uploads.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      return new Response(
        JSON.stringify({ url: "https://mp.weixin.qq.com/cgi-bin/media/a.png" }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    const sessions = makeFakeSessions();
    sessions.setState("wechat-mp", "authenticated");
    sessions.setContext(
      sessionContext("wechat-mp", { cookieHeader: "sessionid=media-secret" }),
    );
    const harness = await makeStudioHarness({
      draftMarkdown: "# 标题\n\n![封面](local://cover.png)",
      sessions: sessions.manager,
      readMediaAsset: async () => ({
        bytes: new Uint8Array([1, 2, 3]),
        fileName: "cover.png",
        contentType: "image/png",
      }),
      sleep: async () => {},
    });

    const data = expectOk<{
      draftId: string;
      results: Array<{ platform: string; status: string; warnings?: Array<{ code: string }> }>;
    }>(
      await harness.handlers["studio:push-drafts-batch"]({
        draftId: harness.draftId,
        platforms: ["wechat-mp"],
      }),
    );

    assert.deepEqual(data.results.map((result) => result.status), ["pushed"]);
    assert.equal(data.results[0]!.warnings, undefined);
    assert.equal(uploads.length, 1);
    assert.ok(uploads[0]!.url.includes("mp.weixin.qq.com"));
    assert.equal(uploads[0]!.headers.Cookie, "sessionid=media-secret");
    assert.equal(harness.pushes.length, 1);
    assert.ok(harness.pushes[0]!.markdown.includes("https://mp.weixin.qq.com/cgi-bin/media/a.png"));
    assert.ok(!harness.pushes[0]!.markdown.includes("local://"));
    assert.ok(!JSON.stringify(data).includes("media-secret"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("studio:push-drafts-batch keeps the original image and warns when no session is available", async () => {
  const harness = await makeStudioHarness({
    draftMarkdown: "![封面](local://cover.png)",
    sleep: async () => {},
  });
  const data = expectOk<{
    results: Array<{ platform: string; status: string; warnings?: Array<{ code: string; src: string }> }>;
  }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["xiaohongshu"],
    }),
  );
  assert.equal(data.results[0]!.status, "pushed");
  assert.equal(data.results[0]!.warnings?.[0]?.code, "MEDIA_SESSION_UNAVAILABLE");
  assert.equal(data.results[0]!.warnings?.[0]?.src, "local://cover.png");
  assert.ok(harness.pushes[0]!.markdown.includes("local://cover.png"));
});

test("studio:push-drafts-batch returns copy_required for X without calling the transport", async () => {
  const harness = await makeStudioHarness({ sleep: async () => {} });
  const data = expectOk<{ results: Array<{ platform: string; status: string }> }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["x"],
    }),
  );
  assert.equal(data.results[0]!.status, "copy_required");
  assert.equal(harness.pushes.length, 0);
});

test("studio:push-drafts-batch isolates failures and updates schedule state", async () => {
  const ready: Array<{ draftId: string; platform: string; remoteDraftId?: string }> = [];
  const attention: Array<{ draftId: string; platform: string; reason: string }> = [];
  const harness = await makeStudioHarness({
    transportErrorFor: { "wechat-mp": new SessionExpiredError("wechat-mp") },
    scheduleStore: {
      markReadyForDraft: async (draftId, platform, remoteDraftId) => {
        ready.push({ draftId, platform, remoteDraftId });
        return [];
      },
      markAttentionForDraft: async (draftId, platform, reason) => {
        attention.push({ draftId, platform, reason });
        return [];
      },
    },
    sleep: async () => {},
  });

  const data = expectOk<{ results: Array<{ platform: string; status: string; errorCode?: string }> }>(
    await harness.handlers["studio:push-drafts-batch"]({
      draftId: harness.draftId,
      platforms: ["wechat-mp", "douyin"],
    }),
  );

  assert.deepEqual(data.results.map((result) => result.status), [
    "session_expired",
    "pushed",
  ]);
  assert.equal(data.results[0]!.errorCode, "SESSION_EXPIRED");
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]!.platform, "douyin");
  assert.deepEqual(ready, [
    { draftId: harness.draftId, platform: "douyin", remoteDraftId: "remote-1" },
  ]);
  assert.deepEqual(attention, [
    { draftId: harness.draftId, platform: "wechat-mp", reason: "session_expired" },
  ]);
});

test("studio:push-drafts-batch validates its payload", async () => {
  const harness = await makeStudioHarness({ sleep: async () => {} });
  for (const payload of [
    { platforms: ["douyin"] },
    { draftId: harness.draftId },
    { draftId: harness.draftId, platforms: [] },
    { draftId: harness.draftId, platforms: ["unknown"] },
  ]) {
    const result = await harness.handlers["studio:push-drafts-batch"](payload);
    assert.equal(expectError(result).code, "INVALID_PAYLOAD");
  }
  assert.equal(harness.pushes.length, 0);
});

test("x:copy-compliant-tweet copies once and opens the encoded composer without network", async () => {
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = (async () => {
    fetches += 1;
    throw new Error("unexpected network request");
  }) as typeof fetch;
  try {
    const written: string[] = [];
    const opened: string[] = [];
    const harness = await makeStudioHarness({
      draftMarkdown: "# 标题\n\n看看 https://example.com/a 这个内容",
      clipboard: {
        write: () => {},
        writeText: (text) => written.push(text),
      },
      openExternal: async (url) => {
        opened.push(url);
      },
    });

    const data = expectOk<{
      copied: true;
      text: string;
      composerUrl: string;
      warnings: Array<{ code: string }>;
    }>(
      await harness.handlers["x:copy-compliant-tweet"]({
        draftId: harness.draftId,
      }),
    );

    assert.equal(data.copied, true);
    assert.equal(written.length, 1);
    assert.equal(written[0], data.text);
    assert.ok(!data.text.includes("https://example.com/a"));
    assert.equal(
      data.composerUrl,
      `https://x.com/intent/tweet?text=${encodeURIComponent(data.text)}`,
    );
    assert.deepEqual(opened, [data.composerUrl]);
    assert.equal(data.warnings[0]?.code, "LINK_STRIPPED");
    assert.equal(fetches, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("x:copy-compliant-tweet rejects empty text, missing tooling, and invalid payloads", async () => {
  const clipboardWrites: string[] = [];
  const opened: string[] = [];
  const empty = await makeStudioHarness({
    draftMarkdown: "   ",
    clipboard: { write: () => {}, writeText: (text) => clipboardWrites.push(text) },
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  assert.equal(
    expectError(await empty.handlers["x:copy-compliant-tweet"]({ markdown: "   " })).code,
    "TWEET_EMPTY",
  );
  assert.equal(clipboardWrites.length, 0);
  assert.equal(opened.length, 0);

  const missingTooling = await makeStudioHarness({ draftMarkdown: "正文" });
  assert.equal(
    expectError(
      await missingTooling.handlers["x:copy-compliant-tweet"]({ markdown: "正文" }),
    ).code,
    "COMPOSER_UNAVAILABLE",
  );

  const harness = await makeStudioHarness({
    draftMarkdown: "正文",
    clipboard: { write: () => {}, writeText: (text) => clipboardWrites.push(text) },
    openExternal: async (url) => {
      opened.push(url);
    },
  });
  for (const payload of [{}, { draftId: harness.draftId, markdown: "正文" }, { markdown: 42 }]) {
    assert.equal(
      expectError(await harness.handlers["x:copy-compliant-tweet"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
});

test("drafts:create creates a local draft and rejects invalid or oversized payloads", async () => {
  const runtime = new MediaDeskRuntime({ storage: new MemoryStorageDriver() });
  const harness = await makeHarness();
  const handlers = createIpcHandlers({ ...harness.deps, runtime });

  const blank = expectOk<{ draft: WorkspaceDraft }>(await handlers["drafts:create"]({}));
  assert.ok(blank.draft.id.startsWith("draft_"));
  assert.equal(blank.draft.title, "未命名草稿");
  assert.equal(blank.draft.source, "local");
  assert.equal(blank.draft.serverId, "");

  const second = expectOk<{ draft: WorkspaceDraft }>(
    await handlers["drafts:create"]({ title: "我的草稿", markdown: "# 正文" }),
  );
  assert.notEqual(second.draft.id, blank.draft.id);
  assert.equal(second.draft.title, "我的草稿");
  assert.equal((await runtime.listDrafts()).length, 2);

  assert.equal(
    expectError(await handlers["drafts:create"]({ title: 42 })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["drafts:create"]({ markdown: "x".repeat(20001) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["drafts:create"]("nope")).code,
    "INVALID_PAYLOAD",
  );

  const bare = await makeHarness();
  assert.equal(
    expectError(await createIpcHandlers(bare.deps)["drafts:create"]({})).code,
    "INTERNAL_ERROR",
  );
  await runtime.close();
});

test("llm:test-connection probes the injected client, falls back to the vault, and validates input", async () => {
  const harness = await makeHarness();
  let captured: { apiKey: string; model: string; baseUrl?: string } | undefined;
  const handlers = createIpcHandlers({
    ...harness.deps,
    probeLlm: async (config) => {
      captured = config;
      return { ok: true, latencyMs: 15, model: config.model, status: 200 };
    },
  });

  assert.equal(
    expectError(await handlers["llm:test-connection"]({})).code,
    "MISSING_API_KEY",
  );
  assert.equal(
    expectError(await handlers["llm:test-connection"]({ apiKey: "k" })).code,
    "INVALID_LLM_CONFIG",
  );

  const result = expectOk<{ ok: boolean; latencyMs: number; model: string }>(
    await handlers["llm:test-connection"]({
      apiKey: "k",
      model: "gpt",
      baseUrl: "https://llm.test/v1/",
    }),
  );
  assert.equal(result.ok, true);
  assert.equal(result.latencyMs, 15);
  assert.deepEqual(captured, { apiKey: "k", model: "gpt", baseUrl: "https://llm.test/v1/" });

  await handlers["llm:set-config"]({ apiKey: "vault-key", model: "vault-model" });
  const fromVault = expectOk<{ model: string }>(await handlers["llm:test-connection"]({}));
  assert.equal(fromVault.model, "vault-model");

  const failing = createIpcHandlers({
    ...harness.deps,
    probeLlm: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(
    expectError(await failing["llm:test-connection"]({ apiKey: "k", model: "m" })).code,
    "INTERNAL_ERROR",
  );

  for (const payload of [{ apiKey: 42 }, { model: 42 }, { baseUrl: 42 }, "nope"]) {
    assert.equal(
      expectError(await handlers["llm:test-connection"](payload)).code,
      "INVALID_PAYLOAD",
    );
  }
});

test("x:open-composer opens the fixed composer URL, truncates at 280, and rejects bad input", async () => {
  const harness = await makeHarness();
  const opened: string[] = [];
  const handlers = createIpcHandlers({
    ...harness.deps,
    openExternal: async (url) => {
      opened.push(url);
    },
  });

  const data = expectOk<{ opened: true; url: string }>(
    await handlers["x:open-composer"]({ text: "hello 世界" }),
  );
  assert.equal(data.opened, true);
  assert.equal(data.url, `https://x.com/compose/post?text=${encodeURIComponent("hello 世界")}`);
  assert.deepEqual(opened, [data.url]);

  const truncated = expectOk<{ url: string }>(
    await handlers["x:open-composer"]({
      text: "a".repeat(400),
      url: "https://evil.example/phish",
    }),
  );
  assert.equal(truncated.url, `https://x.com/compose/post?text=${"a".repeat(280)}`);
  assert.ok(!truncated.url.includes("evil"));

  assert.equal(
    expectError(await handlers["x:open-composer"]({ text: 42 })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["x:open-composer"]("nope")).code,
    "INVALID_PAYLOAD",
  );

  const missing = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await missing["x:open-composer"]({ text: "hi" })).code,
    "COMPOSER_UNAVAILABLE",
  );
  const failing = createIpcHandlers({
    ...harness.deps,
    openExternal: async () => {
      throw new Error("no opener");
    },
  });
  assert.equal(
    expectError(await failing["x:open-composer"]({ text: "hi" })).code,
    "COMPOSER_UNAVAILABLE",
  );
});

test("studio:push-drafts maps DraftUnsupportedError to DRAFT_UNSUPPORTED without leaking reason", async () => {
  const harness = await makeStudioHarness({
    transportError: new DraftUnsupportedError("woshipm", "missing bearer token"),
  });
  const result = await harness.handlers["studio:push-drafts"]({
    draftId: harness.draftId,
    platform: "woshipm",
  });
  const error = expectError(result);
  assert.equal(error.code, "DRAFT_UNSUPPORTED");
  assert.ok(!JSON.stringify(result).includes("missing bearer token"));
});

