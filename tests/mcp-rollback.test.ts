import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createMcpHandlers } from "../apps/desktop/src/main/handlers-mcp.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { persistMcpConfigs } from "../apps/desktop/src/main/index.ts";
import {
  MCP_SERVERS_FILE,
  serializeMcpServers,
  vaultKeyFor,
} from "../packages/core/src/mcp-client/config.ts";
import { McpClientManager } from "../packages/core/src/mcp-client/index.ts";
import {
  MemoryStorageDriver,
  type StorageDriver,
} from "../packages/core/src/storage/storage-driver.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";
import { AUTH_SECRET, baseConfig } from "./helpers/mcp-config-harness.ts";

test("failed save keeps the existing vault secret and removes newly staged secrets", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-secret-rollback-"));
  try {
    const blockedDir = path.join(dir, "not-a-dir");
    await fs.writeFile(blockedDir, "file");
    const driver = new MemoryStorageDriver();
    const passphrase = "rollback-passphrase";
    const vault = new LocalCredentialVault(passphrase, { driver });
    const authorizationKey = vaultKeyFor("notion", "Authorization");
    const newKey = vaultKeyFor("notion", "NEW_API_KEY");
    vault.setSecret(authorizationKey, AUTH_SECRET);
    await vault.flush();

    const existing = baseConfig({
      headers: { Authorization: "${vault:mcp:notion:Authorization}" },
    });
    const mcp = new McpClientManager({ vault });
    mcp.registerServer(existing);
    const handlers = createMcpHandlers({
      dataDir: blockedDir,
      mcp,
      vault,
    } as unknown as DesktopIpcDependencies);

    const res = await handlers["mcp:save-server"]!({
      server: baseConfig({
        url: "https://mcp.notion.com/mcp?v=2",
        headers: { Authorization: "Bearer replacement" },
        env: { NEW_API_KEY: "replacement-key" },
      }),
    });

    assert.equal(res.ok, false);
    assert.deepEqual(mcp.listConfigs(), [existing]);
    assert.equal(vault.getSecret(authorizationKey), AUTH_SECRET);
    assert.equal(vault.getSecret(newKey), null);

    const reopened = await LocalCredentialVault.open(passphrase, { driver });
    assert.equal(reopened.getSecret(authorizationKey), AUTH_SECRET);
    assert.equal(reopened.getSecret(newKey), null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("vault flush failure leaves config disk and memory unchanged and restores vault", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-flush-fail-"));
  try {
    const existing = baseConfig({
      headers: { Authorization: "${vault:mcp:notion:Authorization}" },
    });
    const initialRaw = serializeMcpServers([existing]);
    const configPath = persistMcpConfigs(dir, [existing]);
    assert.equal(await fs.readFile(configPath, "utf8"), initialRaw);

    let flushAttempts = 0;
    const driver: StorageDriver = {
      readJson: async () => null,
      writeJson: async () => {
        flushAttempts += 1;
        throw new Error("vault flush failed");
      },
      readText: async () => null,
      writeText: async () => {
        throw new Error("vault write failed");
      },
      exists: async () => false,
    };
    const vault = new LocalCredentialVault("flush-fail-passphrase", { driver });
    const authorizationKey = vaultKeyFor("notion", "Authorization");
    const newKey = vaultKeyFor("notion", "NEW_API_KEY");
    vault.setSecret(authorizationKey, AUTH_SECRET);

    const mcp = new McpClientManager({ vault });
    mcp.registerServer(existing);
    const handlers = createMcpHandlers({
      dataDir: dir,
      mcp,
      vault,
    } as unknown as DesktopIpcDependencies);

    const res = await handlers["mcp:save-server"]!({
      server: baseConfig({
        url: "https://mcp.notion.com/mcp?v=2",
        headers: { Authorization: "Bearer replacement" },
        env: { NEW_API_KEY: "replacement-key" },
      }),
    });

    assert.equal(res.ok, false);
    assert.equal(flushAttempts, 1);
    assert.deepEqual(mcp.listConfigs(), [existing]);
    assert.equal(vault.getSecret(authorizationKey), AUTH_SECRET);
    assert.equal(vault.getSecret(newKey), null);
    assert.equal(
      await fs.readFile(path.join(dir, MCP_SERVERS_FILE), "utf8"),
      initialRaw,
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
