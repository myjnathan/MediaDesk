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
import { makeWorkspaceHarness, waitForSnapshotSubagent } from "./helpers/ipc-workspace-harness.ts";

test("workspace:snapshot aggregates today, drafts, subagents, MCP servers, and style", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  await harness.runtime.generateBriefing();
  await harness.runtime.syncPlatforms(["douyin"]);
  harness.runtime.subagents.register("echo", async (input) => input);
  await harness.runtime.runSubagent("echo", { value: 1 });

  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.runtime.subagents.register("slow", async () => {
    await gate;
    return "released";
  });
  const live = await harness.runtime.startSubagent("slow", {});

  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(snapshot.today.latestBriefing?.summary, "最新简报");
  assert.equal(snapshot.today.snapshots.length, 1);
  assert.equal(snapshot.today.tier, "pro");
  assert.equal(snapshot.today.remaining, 7);
  assert.deepEqual(snapshot.mcpServers.map((server) => server.id), ["notion"]);
  assert.equal(snapshot.style.exists, false);
  assert.equal(snapshot.style.content, "");

  const persisted = snapshot.subagents.find((record) => record.type === "echo");
  assert.equal(persisted?.state, "succeeded");
  assert.deepEqual(persisted?.result, { value: 1 });
  assert.equal(snapshot.subagents.find((record) => record.id === live.id)?.state, "running");

  release();
  await harness.runtime.close();
});

test("workspace:snapshot returns empty collections when optional dependencies are missing", async () => {
  const { deps } = await makeHarness({ quota: 3 });
  const handlers = createIpcHandlers(deps);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(snapshot.today.latestBriefing, null);
  assert.deepEqual(snapshot.today.snapshots, []);
  assert.deepEqual(snapshot.drafts, []);
  assert.deepEqual(snapshot.subagents, []);
  assert.deepEqual(snapshot.mcpServers, []);
  assert.deepEqual(snapshot.style, { exists: false, content: "" });
  assert.equal(snapshot.today.tier, "pro");
  assert.equal(snapshot.today.remaining, 3);
});

test("workspace:snapshot never serializes injected vault secrets or MCP secrets", async () => {
  const harness = await makeWorkspaceHarness();
  const secret = "super-secret-token-value";
  harness.deps.vault.setSecret("mcp:notion:token", secret);
  const handlers = createIpcHandlers(harness.deps);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.ok(!JSON.stringify(snapshot).includes(secret));
  assert.deepEqual(Object.keys(snapshot.mcpServers[0]!).sort(), [
    "configured",
    "id",
    "name",
    "preset",
    "transport",
  ]);
  await harness.runtime.close();
});

test("style:save persists STYLE.md across drivers and validates content", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  const content = "# 我的风格\n简洁、克制。\n";
  assert.deepEqual(expectOk(await handlers["style:save"]({ content })), { saved: true });

  const reopened = new FileStorageDriver({ rootDir: harness.dir });
  assert.equal(await reopened.readText("style/STYLE.md"), content);
  const afterSave = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.deepEqual(afterSave.style, { exists: true, content });

  const maximum = "a".repeat(20000);
  assert.deepEqual(expectOk(await handlers["style:save"]({ content: maximum })), { saved: true });
  assert.equal(
    expectError(await handlers["style:save"]({ content: "b".repeat(20001) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(expectError(await handlers["style:save"]({ content: 42 })).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await handlers["style:save"](undefined)).code, "INVALID_PAYLOAD");
  const afterInvalid = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.equal(afterInvalid.style.content, maximum);

  const { deps } = await makeHarness();
  assert.equal(
    expectError(await createIpcHandlers(deps)["style:save"]({ content: "x" })).code,
    "INTERNAL_ERROR",
  );
  await harness.runtime.close();
});

test("subagents:start launches registered work and exposes the terminal result", async () => {
  const harness = await makeWorkspaceHarness();
  harness.runtime.subagents.register("echo", async (input) => input);
  harness.runtime.subagents.register("chat-reply", async (input) => {
    const message = input && typeof input === "object" && "message" in input
      ? String((input as { message?: unknown }).message ?? "")
      : "";
    return { reply: `回复：${message}` };
  });
  const handlers = createIpcHandlers(harness.deps);

  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "echo", input: { ok: true } }),
  );
  assert.equal(typeof started.id, "string");
  assert.equal(started.type, "echo");

  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const finished = snapshot.subagents.find((record) => record.id === started.id);
  assert.deepEqual(finished?.result, { ok: true });

  const chat = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const chatSnapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === chat.id && record.state === "succeeded",
  );
  assert.deepEqual(chatSnapshot.subagents.find((record) => record.id === chat.id)?.result, {
    reply: "回复：你好",
  });

  await harness.runtime.close();
});

test("subagents:start rejects unknown, empty, oversized, and malformed requests", async () => {
  const harness = await makeWorkspaceHarness();
  harness.runtime.subagents.register("echo", async (input) => input);
  const handlers = createIpcHandlers(harness.deps);

  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "missing" })).code,
    "UNKNOWN_SUBAGENT",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "   " })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "x".repeat(65) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["subagents:start"]({ type: "echo", input: "a".repeat(17000) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(expectError(await handlers["subagents:start"]("echo")).code, "INVALID_PAYLOAD");
  await harness.runtime.close();
});

test("subagents:cancel cancels running and queued work and reports unknown ids", async () => {
  const harness = await makeWorkspaceHarness();
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  harness.runtime.subagents.register("slow", async () => {
    await gate;
    return "released";
  });
  const handlers = createIpcHandlers(harness.deps);

  const handles: RemoteSubagent[] = [];
  for (let index = 0; index < 5; index += 1) {
    handles.push(
      expectOk<RemoteSubagent>(await handlers["subagents:start"]({ type: "slow", input: index })),
    );
  }
  const running = handles[0]!;
  const queued = handles[4]!;
  assert.equal(harness.runtime.subagents.get(running.id)?.state, "running");
  assert.equal(harness.runtime.subagents.get(queued.id)?.state, "queued");

  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: queued.id })),
    { id: queued.id, cancelled: true },
  );
  assert.equal(harness.runtime.subagents.get(queued.id)?.state, "cancelled");
  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: running.id })),
    { id: running.id, cancelled: true },
  );
  assert.equal(harness.runtime.subagents.get(running.id)?.state, "cancelled");
  assert.deepEqual(
    expectOk(await handlers["subagents:cancel"]({ id: "sub_missing" })),
    { id: "sub_missing", cancelled: false },
  );
  assert.equal(expectError(await handlers["subagents:cancel"]({})).code, "INVALID_PAYLOAD");

  release();
  await harness.runtime.close();
});

