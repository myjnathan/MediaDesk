import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import type http from "node:http";
import type { AccountMetricSnapshot } from "../apps/desktop/src/adapters/platforms.ts";
import { AgentRuntimeCache } from "../apps/desktop/src/main/agent-bootstrap.ts";
import { createDesktopServices } from "../apps/desktop/src/main/desktop-services.ts";
import { startHeadlessCore } from "../apps/desktop/src/main/headless-core.ts";
import { startDesktopLocalApi } from "../apps/desktop/src/main/local-api-host.ts";
import { LLM_API_KEY_ID, LLM_CONFIG_ID } from "../apps/desktop/src/main/studio-support.ts";
import {
  MAX_MUSE_PIXEL_RATIO,
} from "../apps/desktop/src/renderer-react/muse/muse-vrm.ts";
import { createMediaDeskTools } from "../packages/core/src/agent/mediadesk-tools.ts";
import type { MediaDeskToolHost } from "../packages/core/src/agent/mediadesk-tools.ts";
import {
  createDynamicMcpAgentTools,
  discoverDynamicMcpAgentTools,
  filterReadOnlyMcpTools,
  formatDynamicMcpToolName,
} from "../packages/core/src/agent/mcp-dynamic-tools.ts";
import type { McpToolDescriptor } from "../packages/core/src/mcp-client/types.ts";
import type { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const READ_TOOLS: McpToolDescriptor[] = [
  { name: "search_notes", description: "Search notes by keyword" },
  { name: "get_page", description: "Read one page" },
  { name: "list_docs", description: "List documents" },
];
const WRITE_TOOLS: McpToolDescriptor[] = [
  { name: "delete_page", description: "Delete a page" },
  { name: "create_doc", description: "Create a document" },
  { name: "updatePage", description: "Update a page" },
  { name: "append_block", description: "Append a block" },
  { name: "share_item", description: "Share an item" },
  { name: "fetch_note", description: "Update a note" },
];

function startManager(tools: McpToolDescriptor[] = [...READ_TOOLS, ...WRITE_TOOLS]): McpClientManager {
  const manager = new McpClientManager({
    createTransport: () => ({
      request: async (method) =>
        method === "tools/list" ? { tools } : { protocolVersion: "2024-11-05" },
      notify: () => undefined,
      close: () => undefined,
    }),
  });
  manager.registerServer({
    id: "notion",
    name: "Notion",
    transport: "http",
    url: "http://127.0.0.1:1/mcp",
  });
  return manager;
}

function toolText(result: { content: Array<{ type: string; text?: string }> }): string {
  const block = result.content[0];
  assert.equal(block?.type, "text");
  return block?.text ?? "";
}

function toolHost(): MediaDeskToolHost {
  return {
    listDrafts: async () => [],
    getDraft: async () => null,
    searchDrafts: async () => [],
    readStyle: async () => "",
    listSchedule: async () => [],
    suggestNextSlot: async () => null,
    listMcpSources: async () => [],
    pullMcpDocument: async () => {
      throw new Error("pullMcpDocument is not exercised");
    },
  };
}

function waitListening(server: http.Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (server.listening) {
      resolve();
      return;
    }
    server.once("listening", resolve);
    server.once("error", reject);
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

test("dynamic MCP tools keep only read-only servers and call via callTool", async () => {
  const calls: Array<{ serverId: string; name: string; args?: Record<string, unknown> }> = [];
  const source = {
    listServers: () => [{ id: "notion", name: "Notion" }],
    listCachedTools: () => [
      ...READ_TOOLS.map((tool) => ({ serverId: "notion", tool })),
      ...WRITE_TOOLS.map((tool) => ({ serverId: "notion", tool })),
    ],
    callTool: async (serverId: string, name: string, args?: Record<string, unknown>) => {
      calls.push({ serverId, name, args });
      return { ok: true, name };
    },
  };

  const entries = source.listCachedTools();
  const readOnly = filterReadOnlyMcpTools(entries);
  assert.equal(readOnly.length, 3);
  assert.deepEqual(readOnly.map((entry) => entry.tool.name).sort(), ["get_page", "list_docs", "search_notes"]);

  assert.equal(formatDynamicMcpToolName("Notion Workspace", "Search/Notes!"), "mcp_notion_workspace_search_notes");
  assert.equal(formatDynamicMcpToolName("x".repeat(40), "y".repeat(40)).length, 64);

  const tools = createDynamicMcpAgentTools(source);
  assert.equal(tools.length, 3);
  assert.deepEqual(
    tools.map((tool) => tool.name).sort(),
    ["mcp_notion_get_page", "mcp_notion_list_docs", "mcp_notion_search_notes"],
  );

  const target = tools.find((tool) => tool.name === "mcp_notion_get_page");
  assert.ok(target);
  const result = await target.execute("call-1", { pageId: "p-1" });
  assert.equal(toolText(result), JSON.stringify({ ok: true, name: "get_page" }));
  assert.deepEqual(calls, [{ serverId: "notion", name: "get_page", args: { pageId: "p-1" } }]);
  assert.deepEqual(result.details, {
    serverId: "notion",
    toolName: "get_page",
    raw: { ok: true, name: "get_page" },
  });

  const truncated = createDynamicMcpAgentTools(source, { maxOutputChars: 5 })[0];
  const truncatedResult = await truncated.execute("call-2", {});
  assert.equal(toolText(truncatedResult).length, 5);

  const mutationTool: McpToolDescriptor = { name: "get_page" };
  const mutationSource = {
    listServers: () => [],
    listCachedTools: () => [{ serverId: "notion", tool: mutationTool }],
    callTool: async () => ({}),
  };
  const mutated = createDynamicMcpAgentTools(mutationSource)[0];
  mutationTool.description = "Delete a page";
  await assert.rejects(mutated.execute("call-3", {}), /pull-only policy/);
});

test("dynamic MCP tools dedupe names, cap counts and discover fail-soft", async () => {
  const seen: string[] = [];
  const cache = new Map<string, McpToolDescriptor>();
  const source = {
    listServers: () => [
      { id: "ok", name: "OK" },
      { id: "down", name: "Down" },
    ],
    listCachedTools: () => [...cache.values()].map((tool) => ({ serverId: "ok", tool })),
    listTools: async (serverId: string) => {
      seen.push(serverId);
      if (serverId === "down") throw new Error("unreachable");
      const tool = { name: "list_docs", description: "List documents" };
      cache.set(tool.name, tool);
      return [tool];
    },
    callTool: async () => ({}),
  };
  const discovered = await discoverDynamicMcpAgentTools(source);
  assert.deepEqual(seen.sort(), ["down", "ok"]);
  assert.equal(discovered.length, 1);

  const duplicateSource = {
    listServers: () => [],
    listCachedTools: () => [
      { serverId: "s", tool: { name: "list_docs" } },
      { serverId: "s", tool: { name: "list_docs" } },
    ],
    callTool: async () => ({}),
  };
  assert.deepEqual(
    createDynamicMcpAgentTools(duplicateSource).map((tool) => tool.name),
    ["mcp_s_list_docs", "mcp_s_list_docs_2"],
  );
  assert.equal(createDynamicMcpAgentTools(duplicateSource, { maxTools: 1 }).length, 1);
});

test("McpClientManager.testConnection caches tools and AgentRuntimeCache refreshes", async () => {
  const manager = startManager();
  assert.deepEqual(manager.listCachedTools(), []);
  const connected = await manager.testConnection("notion");
  assert.equal(connected.status, "connected");
  assert.equal(manager.listCachedTools().length, 9);
  assert.equal(manager.listCachedTools("notion").length, 9);
  assert.equal(manager.listCachedTools("missing").length, 0);
  await assert.rejects(manager.callTool("notion", "delete_page"), /pull-only/);
  assert.equal(filterReadOnlyMcpTools(manager.listCachedTools()).length, 3);
  assert.equal(createDynamicMcpAgentTools(manager).length, 3);
  assert.equal(createMediaDeskTools(toolHost()).length, 12);

  const vault = new LocalCredentialVault("phase9-agent-passphrase");
  vault.setSecret(LLM_API_KEY_ID, "sk-local-phase9");
  vault.setSecret(
    LLM_CONFIG_ID,
    JSON.stringify({ model: "gpt-4o-mini", baseUrl: "https://api.openai.com/v1" }),
  );
  const freshManager = startManager();
  const cache = new AgentRuntimeCache({
    vault,
    storage: new MemoryStorageDriver(),
    runtime: {} as MediaDeskRuntime,
    mcp: freshManager,
  });
  try {
    const before = cache.get();
    assert.equal(cache.get().runtime, before.runtime);
    await freshManager.testConnection("notion");
    const after = cache.get();
    assert.notEqual(after.runtime, before.runtime);
    assert.equal(createDynamicMcpAgentTools(freshManager).length, 3);
  } finally {
    await cache.close();
    await freshManager.close();
    await manager.close();
  }
});

test("shared local API host reads the persistent services on 127.0.0.1", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "phase9-local-api-"));
  const services = createDesktopServices({ dataDir: dir, vaultPassphrase: "phase9-vault" });
  const { plainKey } = services.apiKeyStore.issue();
  assert.match(plainKey, /^md_live_/);
  const snapshot = {
    id: "snap_phase9",
    platform: "douyin",
    accountName: "创作者A",
    followers: 120,
    viewsLast7d: 900,
    syncedAt: "2026-12-19T00:00:00.000Z",
  };
  await services.storage.writeJson("runtime/snapshots.json", [snapshot]);

  const started = await startDesktopLocalApi(services, { port: 0 });
  try {
    assert.equal(started.host, "127.0.0.1");
    assert.match(started.baseUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.equal((await fetch(`${started.baseUrl}/v1/accounts/metrics`)).status, 401);
    const authorized = await fetch(`${started.baseUrl}/v1/accounts/metrics`, {
      headers: { Authorization: `Bearer ${plainKey}` },
    });
    assert.equal(authorized.status, 200);
    const body = (await authorized.json()) as { items: AccountMetricSnapshot[] };
    const { platform, accountName, followers, viewsLast7d, syncedAt } = snapshot;
    assert.deepEqual(body.items, [{ platform, accountName, followers, viewsLast7d, syncedAt }]);

    const headless = startHeadlessCore({ apiPort: 0, services });
    await waitListening(headless.server);
    assert.equal(headless.ledger, services.ledger);
    assert.equal(headless.keyStore, services.apiKeyStore);
    await closeServer(headless.server);
  } finally {
    await started.close();
  }
});

test("headless dataDir persists the ledger and md_live_ key store across restart", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "phase9-headless-"));
  const first = startHeadlessCore({ apiPort: 0, dataDir: dir });
  await waitListening(first.server);
  const issued = first.keyStore.issue();
  assert.match(issued.plainKey, /^md_live_/);
  first.ledger.reserve("phase9-request", 2);
  assert.equal(first.ledger.remaining, 1);
  await first.keyStore.flush();
  await first.ledger.flush();
  await closeServer(first.server);

  const second = startHeadlessCore({ apiPort: 0, dataDir: dir });
  await waitListening(second.server);
  try {
    assert.ok(second.keyStore.verify(issued.plainKey));
    assert.equal(second.ledger.remaining, 1);
  } finally {
    await closeServer(second.server);
  }
});

test("Muse WebGL resilience and background rAF pause contracts", () => {
  assert.equal(MAX_MUSE_PIXEL_RATIO, 2);
  const dir = path.join(ROOT, "apps/desktop/src/renderer-react/muse");
  const vrm = fs.readFileSync(path.join(dir, "muse-vrm.ts"), "utf8");
  assert.match(vrm, /preserveDrawingBuffer: Boolean\(options\?\.preserveDrawingBuffer\)/);
  assert.match(vrm, /combineMorphs\?\.\(vrm\.scene\)/);
  assert.match(vrm, /addEventListener\("webglcontextlost", onContextLost\)/);
  assert.match(vrm, /addEventListener\("webglcontextrestored", onContextRestored\)/);
  assert.match(vrm, /removeEventListener\("webglcontextlost", onContextLost\)/);
  assert.match(vrm, /removeEventListener\("webglcontextrestored", onContextRestored\)/);
  assert.match(vrm, /if \(contextLost\) return;/);
  assert.match(vrm, /Math\.min\(MAX_MUSE_PIXEL_RATIO, Math\.max\(1, nextPixelRatio\)\)/);
  assert.match(vrm, /event\.preventDefault\(\)/);

  const scene = fs.readFileSync(path.join(dir, "MuseScene.tsx"), "utf8");
  assert.match(scene, /if \(raf === 0 && !document\.hidden\) raf = requestAnimationFrame\(loop\);/);
  assert.match(scene, /document\.addEventListener\("visibilitychange", onVisibilityChange\)/);
  assert.match(scene, /document\.removeEventListener\("visibilitychange", onVisibilityChange\)/);
  assert.match(scene, /cancelAnimationFrame\(raf\);\s*\n\s*raf = 0;/);
});
