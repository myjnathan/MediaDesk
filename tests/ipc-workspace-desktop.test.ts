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
import {
  LocalCredentialVault,
  VAULT_STORAGE_KEY,
} from "../apps/desktop/src/vault/credential-vault.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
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

test("mcp:import-draft pulls a draft into the next snapshot without write tools", async () => {
  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);

  const draft = expectOk<WorkspaceDraft>(
    await handlers["mcp:import-draft"]({
      serverId: "notion",
      documentId: "page-1",
      title: "我的页面",
    }),
  );
  assert.equal(draft.source, "notion");
  assert.equal(draft.sourceDocumentId, "page-1");
  assert.equal(draft.title, "我的页面");
  assert.equal(typeof draft.importedAt, "string");

  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.ok(snapshot.drafts.some((item) => item.id === draft.id));
  assert.deepEqual(Object.keys(snapshot.mcpServers[0]!).sort(), [
    "configured",
    "id",
    "name",
    "preset",
    "transport",
  ]);
  await harness.runtime.close();
});

test("mcp:import-draft maps configuration, payload, and redacted upstream failures", async () => {
  const base = await makeHarness();
  const baseHandlers = createIpcHandlers(base.deps);
  assert.equal(
    expectError(await baseHandlers["mcp:import-draft"]({ serverId: "notion", documentId: "p" })).code,
    "MCP_NOT_CONFIGURED",
  );

  const harness = await makeWorkspaceHarness();
  const handlers = createIpcHandlers(harness.deps);
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "notion", documentId: "" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "x".repeat(257), documentId: "p" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await handlers["mcp:import-draft"]({ serverId: "notion", documentId: "p", title: 7 })).code,
    "INVALID_PAYLOAD",
  );

  const failing = await makeWorkspaceHarness({ failingImport: true });
  const failingResult = await createIpcHandlers(failing.deps)["mcp:import-draft"]({
    serverId: "notion",
    documentId: "page-1",
  });
  assert.equal(expectError(failingResult).code, "MCP_IMPORT_FAILED");
  assert.ok(!JSON.stringify(failingResult).includes("super-secret-token"));

  await harness.runtime.close();
  await failing.runtime.close();
});

test("createDesktopServices chat-reply guides the user when BYOK is not configured", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-services-"));
  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
    llmClient: {
      complete: async () => {
        throw new Error("chat-reply must not call the LLM without a key");
      },
    },
  });
  const handlers = createIpcHandlers(services);

  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const result = snapshot.subagents.find((record) => record.id === started.id)?.result as {
    reply: string;
  };
  assert.match(result.reply, /BYOK LLM 配置/);
  assert.ok(!JSON.stringify(result).includes("收到："));
  await services.runtime.close();
  services.storage.close();
});

test("createDesktopServices chat-reply calls the LLM with a contextual deterministic prompt", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-services-"));
  let captured: { prompt: string; config: BriefingByokConfig } | undefined;
  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
    llmClient: {
      complete: async (prompt, config) => {
        captured = { prompt, config };
        return "真实回复内容";
      },
    },
  });
  const rawKey = "chat-reply-secret-key";
  services.vault.setSecret(LLM_API_KEY_ID, rawKey);
  services.vault.setSecret(LLM_CONFIG_ID, JSON.stringify({ model: "gpt-test", baseUrl: "" }));
  await services.storage.writeText("style/STYLE.md", "# 我的风格\n保持真诚");
  await services.runtime.saveBriefing({
    status: "generated",
    generatedAt: "2026-12-06T00:00:00.000Z",
    summary: "今日简报内容",
    model: "gpt-test",
    sourceCount: 1,
  });
  await services.runtime.createDraft({ title: "草稿A", markdown: "# 草稿" });
  await services.storage.writeJson("runtime/snapshots.json", [
    {
      id: "snap_1",
      platform: "douyin",
      accountName: "douyin-account",
      followers: 10,
      viewsLast7d: 20,
      syncedAt: "2026-12-06T00:00:00.000Z",
    },
  ]);

  const handlers = createIpcHandlers(services);
  const started = expectOk<RemoteSubagent>(
    await handlers["subagents:start"]({ type: "chat-reply", input: { message: "你好" } }),
  );
  const snapshot = await waitForSnapshotSubagent(
    handlers,
    (record) => record.id === started.id && record.state === "succeeded",
  );
  const result = snapshot.subagents.find((record) => record.id === started.id)?.result as {
    reply: string;
  };
  assert.equal(result.reply, "真实回复内容");
  assert.ok(captured);
  assert.ok(captured.prompt.includes("# 我的风格"));
  assert.ok(captured.prompt.includes("今日简报内容"));
  assert.ok(captured.prompt.includes("douyin-account"));
  assert.ok(captured.prompt.includes("草稿A"));
  assert.ok(captured.prompt.endsWith("你好"));
  assert.equal(captured.config.maxTokens, 4096);
  assert.equal(captured.config.timeoutMs, 60000);
  assert.ok(!JSON.stringify(result).includes(rawKey));
  await services.runtime.close();
  services.storage.close();
});

test("createDesktopServices loads optional mcp-servers.json without leaking secrets", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-config-"));
  const secret = "super-secret-mcp-token";
  await fsp.writeFile(
    path.join(dir, "mcp-servers.json"),
    JSON.stringify([
      {
        id: "notion",
        name: "Notion",
        transport: "stdio",
        command: "npx notion-mcp",
        preset: "notion",
        vaultKeyId: "mcp:notion:token",
        env: { NOTION_TOKEN: secret },
        headers: { Authorization: `Bearer ${secret}` },
      },
      { id: "invalid", transport: "stdio" },
      "not-a-config",
    ]),
    "utf8",
  );

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  const servers = services.mcp.listServers();
  assert.deepEqual(servers.map((server) => server.id), ["notion"]);
  assert.equal(servers[0]!.preset, "notion");
  assert.equal(servers[0]!.configured, false);

  const handlers = createIpcHandlers(services);
  const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
  assert.deepEqual(snapshot.mcpServers.map((server) => server.id), ["notion"]);
  assert.ok(!JSON.stringify(snapshot).includes(secret));
  for (const server of snapshot.mcpServers) {
    assert.deepEqual(Object.keys(server).sort(), ["configured", "id", "name", "preset", "transport"]);
  }
  await services.runtime.close();
  services.storage.close();
});

test("createDesktopServices tolerates a missing or corrupt mcp-servers.json", async () => {
  const missingDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-missing-"));
  const missing = createDesktopServices({
    dataDir: missingDir,
    snapshotFilePath: path.join(missingDir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  assert.deepEqual(missing.mcp.listServers(), []);
  await missing.runtime.close();
  missing.storage.close();

  const corruptDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-corrupt-"));
  await fsp.writeFile(path.join(corruptDir, "mcp-servers.json"), "{not json", "utf8");
  const corrupt = createDesktopServices({
    dataDir: corruptDir,
    snapshotFilePath: path.join(corruptDir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
  });
  assert.deepEqual(corrupt.mcp.listServers(), []);
  await corrupt.runtime.close();
  corrupt.storage.close();
});

test("legacy raw MCP secrets are migrated to the vault and scrubbed from disk on startup", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-mcp-legacy-"));
  const notionSecret = "ntn_legacy_raw_key_1234567890";
  const authorization = "Bearer legacy-bearer-secret-abcdef";
  await fsp.writeFile(
    path.join(dir, "mcp-servers.json"),
    JSON.stringify([
      {
        id: "notion-legacy",
        name: "Notion Legacy",
        transport: "stdio",
        command: "npx notion-mcp",
        env: { NOTION_API_KEY: notionSecret },
        headers: { Authorization: authorization },
      },
    ]),
    "utf8",
  );

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "legacy-passphrase",
  });
  const handlers = createIpcHandlers(services);

  // Startup must synchronously replace the raw legacy file with placeholders.
  const atStartup = fs.readFileSync(path.join(dir, "mcp-servers.json"), "utf8");
  assert.ok(!atStartup.includes(notionSecret), "raw env secret stayed on disk");
  assert.ok(!atStartup.includes(authorization), "raw header secret stayed on disk");
  assert.ok(atStartup.includes("${vault:mcp:notion-legacy:NOTION_API_KEY}"));
  assert.ok(atStartup.includes("${vault:mcp:notion-legacy:Authorization}"));

  // Saving an unrelated server must not re-serialize any raw secret.
  const saved = expectOk<{ server: { id: string } }>(
    await handlers["mcp:save-server"]({
      server: {
        id: "filesystem",
        name: "Filesystem",
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp"],
      },
    }),
  );
  assert.equal(saved.server.id, "filesystem");

  const onDisk = fs.readFileSync(path.join(dir, "mcp-servers.json"), "utf8");
  assert.ok(!onDisk.includes(notionSecret), "raw env secret re-serialized to disk");
  assert.ok(!onDisk.includes(authorization), "raw header secret re-serialized to disk");
  assert.ok(onDisk.includes("${vault:mcp:notion-legacy:NOTION_API_KEY}"));
  assert.ok(onDisk.includes("${vault:mcp:notion-legacy:Authorization}"));

  // Migrated originals live in the vault so placeholders resolve after restart.
  assert.equal(services.vault.getSecret("mcp:notion-legacy:NOTION_API_KEY"), notionSecret);
  assert.equal(services.vault.getSecret("mcp:notion-legacy:Authorization"), authorization);
  await services.runtime.close();
  services.storage.close();
});

test("LocalCredentialVault secrets persist across desktop service restarts", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-restart-"));
  const passphrase = "restart-passphrase";
  const first = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: passphrase,
  });
  const secret = "restart-secret-value-123456";
  first.vault.setSecret("llm:apiKey", secret);
  await first.vault.flush();
  await first.runtime.close();
  first.storage.close();

  const vaultReader = new SqliteStorageDriver({ rootDir: dir });
  const snapshot = vaultReader.readTextSync(VAULT_STORAGE_KEY);
  vaultReader.close();
  assert.ok(snapshot !== null, "vault snapshot must be persisted in SQLite");
  assert.ok(!snapshot.includes(secret), "vault snapshot must never store plaintext");

  const second = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: passphrase,
  });
  assert.equal(second.vault.getSecret("llm:apiKey"), secret);
  const previews = second.vault.listPreviews();
  assert.equal(previews.length, 1);
  assert.ok(!JSON.stringify(previews).includes(secret));
  await second.runtime.close();
  second.storage.close();
});

test("resolveVaultPassphrase persists and reloads the encrypted passphrase across restarts", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-bootstrap-"));
  const safeStorage: SafeStorageLike = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: (value) => value.toString("utf8").replace(/^enc:/, ""),
  };

  const first = resolveVaultPassphrase({
    dataDir: dir,
    env: {},
    safeStorage,
    randomUUID: () => "passphrase-from-first-run",
  });
  assert.deepEqual(first, { passphrase: "passphrase-from-first-run", persisted: true });

  const filePath = path.join(dir, VAULT_PASSPHRASE_FILE);
  assert.equal(await fsp.readFile(filePath, "utf8"), "enc:passphrase-from-first-run");

  const second = resolveVaultPassphrase({
    dataDir: dir,
    env: {},
    safeStorage,
    randomUUID: () => "must-not-be-generated",
  });
  assert.deepEqual(second, { passphrase: "passphrase-from-first-run", persisted: true });
});

test("resolveVaultPassphrase throws without overwriting when an existing file cannot be decrypted", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-vault-bootstrap-corrupt-"));
  const filePath = path.join(dir, VAULT_PASSPHRASE_FILE);
  const corrupt = Buffer.from("not-decryptable", "utf8");
  await fsp.writeFile(filePath, corrupt);

  const safeStorage: SafeStorageLike = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(`enc:${value}`, "utf8"),
    decryptString: () => {
      throw new Error("keychain locked");
    },
  };

  assert.throws(
    () => resolveVaultPassphrase({ dataDir: dir, env: {}, safeStorage }),
    /Failed to decrypt existing vault passphrase file/,
  );
  assert.deepEqual(await fsp.readFile(filePath), corrupt);
});

