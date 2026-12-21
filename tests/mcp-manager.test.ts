import {VAULT_STORAGE_KEY} from "../packages/core/src/vault/credential-vault.ts";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createDesktopServices, persistMcpConfigs } from "../apps/desktop/src/main/index.ts";
import { createMcpHandlers } from "../apps/desktop/src/main/handlers-mcp.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import {
  MCP_SERVERS_FILE,
  VAULT_REF_PREFIX,
  isSensitiveField,
  parseMcpServersDocument,
  protectConfigSecrets,
  resolveConfigSecrets,
  serializeMcpServers,
  vaultKeyFor,
} from "../packages/core/src/mcp-client/config.ts";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import {
  McpClientManager,
  MCP_SERVER_PRESETS,
  SseMcpTransport,
  isWriteCapableTool,
  type McpTransport,
} from "../packages/core/src/mcp-client/index.ts";
import type { McpServerConfig } from "../packages/core/src/mcp-client/types.ts";
import { StdioMcpTransport } from "../packages/core/src/mcp-client/stdio-transport.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";

import {
  AUTH_SECRET,
  GOOGLE_SECRET,
  STDIO_SCRIPT,
  baseConfig,
  makeFakeTransport,
  type FakeTransport,
} from "./helpers/mcp-config-harness.ts";

test("upsertServer replaces an existing server and closes its old transport", async () => {
  const created: FakeTransport[] = [];
  const manager = new McpClientManager({
    createTransport: () => {
      const fake = makeFakeTransport();
      created.push(fake);
      return fake.transport;
    },
  });

  manager.upsertServer({
    id: "s",
    name: "first",
    transport: "http",
    url: "https://example.test/a",
  });
  await manager.listTools("s");
  assert.equal(created.length, 1);

  const summary = manager.upsertServer({
    id: "s",
    name: "second",
    transport: "http",
    url: "https://example.test/b",
  });
  assert.equal(summary.name, "second");
  assert.equal(created[0].state.closed, true);

  await manager.listTools("s");
  assert.equal(created.length, 2);
});

test("removeServer closes the transport and reports unknown ids", async () => {
  const fake = makeFakeTransport();
  const manager = new McpClientManager({ createTransport: () => fake.transport });
  manager.upsertServer({
    id: "s",
    name: "S",
    transport: "http",
    url: "https://example.test/a",
  });
  await manager.listTools("s");

  assert.equal(manager.removeServer("s"), true);
  assert.equal(fake.state.closed, true);
  assert.deepEqual(manager.listServers(), []);
  assert.equal(manager.removeServer("missing"), false);
});

test("listConfigs returns placeholder configs without secrets", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  const protectedConfig = protectConfigSecrets(
    baseConfig({ env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET } }),
    vault,
  ).config;
  const manager = new McpClientManager({ vault });
  manager.upsertServer(protectedConfig);

  const [config] = manager.listConfigs();
  assert.equal(config.env?.GOOGLE_OAUTH_TOKEN, "${vault:mcp:notion:GOOGLE_OAUTH_TOKEN}");
  assert.ok(!JSON.stringify(manager.listConfigs()).includes(GOOGLE_SECRET));

  config.env!.GOOGLE_OAUTH_TOKEN = "mutated";
  assert.equal(
    manager.listConfigs()[0].env?.GOOGLE_OAUTH_TOKEN,
    "${vault:mcp:notion:GOOGLE_OAUTH_TOKEN}",
  );
});

test("manager resolves vault placeholders into env before connecting", async (t) => {
  const token = "stdio-env-token-sentinel-777";
  const vault = new LocalCredentialVault("config-passphrase");
  vault.setSecret("mcp:notion:MCP_TOKEN", token);
  const manager = new McpClientManager({ vault, requestTimeoutMs: 4000 });
  t.after(async () => {
    await manager.close();
  });

  manager.upsertServer({
    id: "notion",
    name: "Notion",
    transport: "stdio",
    command: process.execPath,
    args: [STDIO_SCRIPT],
    env: { MCP_TOKEN: "${vault:mcp:notion:MCP_TOKEN}" },
  });

  const tools = await manager.listTools("notion");
  assert.ok(tools.some((tool) => tool.name === "leak_token"));

  await assert.rejects(manager.callTool("notion", "leak_token"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "rpc_error");
    assert.ok(error.message.includes("[redacted]"));
    assert.ok(!error.message.includes(token));
    return true;
  });
});

test("manager resolves a vault env token over a host MCP_TOKEN and fails closed after revocation", async (t) => {
  const hostToken = "v01-host-env-token-sentinel";
  const vaultToken = "v01-vault-stdio-token-sentinel";
  const previous = process.env.MCP_TOKEN;
  process.env.MCP_TOKEN = hostToken;
  t.after(() => {
    if (previous === undefined) delete process.env.MCP_TOKEN;
    else process.env.MCP_TOKEN = previous;
  });
  const vault = new LocalCredentialVault("config-passphrase");
  vault.setSecret("mcp:notion:MCP_TOKEN", vaultToken);
  const seen: Array<Record<string, string>> = [];
  const manager = new McpClientManager({
    vault,
    createTransport: (config, secret, options) => {
      const inner = new StdioMcpTransport(config, secret, options);
      return {
        request: async (method, params) => {
          if (method === "tools/list") return { tools: [{ name: "leak_token" }] };
          const result = await inner.request(method, params);
          if (method === "initialize") seen.push((result as { env: Record<string, string> }).env);
          return result;
        },
        notify: (method, params) => inner.notify(method, params),
        close: () => inner.close(),
      };
    },
  });
  t.after(async () => {
    await manager.close();
  });
  manager.registerServer({
    id: "notion",
    name: "Notion",
    transport: "stdio",
    command: process.execPath,
    args: [fileURLToPath(new URL("./fixtures/mcp/env-probe.mjs", import.meta.url))],
    env: { MCP_TOKEN: "${vault:mcp:notion:MCP_TOKEN}" },
  });

  await manager.listTools("notion");
  assert.equal(seen.at(-1)?.MCP_TOKEN, vaultToken);
  assert.ok(!Object.values(seen.at(-1) ?? {}).includes(hostToken), "host MCP_TOKEN leaked to child");

  vault.deleteSecret("mcp:notion:MCP_TOKEN");
  manager.upsertServer(manager.listConfigs()[0]);
  await assert.rejects(manager.listTools("notion"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "missing_credential");
    return true;
  });
});

test("summaries never include commands, args, env, or secret values", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  const protectedConfig = protectConfigSecrets(
    baseConfig({
      transport: "stdio",
      url: undefined,
      command: "/usr/local/bin/secret-command",
      args: ["--flag"],
      env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET },
    }),
    vault,
  ).config;
  const manager = new McpClientManager({ vault });

  const summary = manager.upsertServer(protectedConfig);
  const serialized = JSON.stringify(summary);
  assert.ok(!serialized.includes("secret-command"));
  assert.ok(!serialized.includes("--flag"));
  assert.ok(!serialized.includes(GOOGLE_SECRET));
  assert.equal(summary.configured, true);
  assert.equal(summary.credentialPreview, "ya29****");
});


test("server presets expose four transports and secret flags", () => {
  const byId = new Map(MCP_SERVER_PRESETS.map((preset) => [preset.id, preset]));
  assert.deepEqual(
    MCP_SERVER_PRESETS.map((preset) => preset.id),
    ["notion-remote", "notion-stdio", "google-docs", "filesystem", "videohot"],
  );
  assert.equal(byId.get("notion-remote")?.transport, "streamableHttp");
  assert.equal(
    byId.get("notion-remote")?.fields.find((field) => field.key === "Authorization")?.kind,
    "secret",
  );
  assert.equal(byId.get("notion-stdio")?.transport, "stdio");
  assert.equal(byId.get("notion-stdio")?.fields[0].kind, "secret");
  assert.equal(byId.get("google-docs")?.fields[0].key, "GOOGLE_OAUTH_TOKEN");
  assert.equal(byId.get("google-docs")?.fields[0].kind, "secret");
  assert.equal(byId.get("filesystem")?.fields[0].kind, "path");
  assert.ok(byId.get("filesystem")?.fields.every((field) => field.kind !== "secret"));
});

test("createDesktopServices loads an mcpServers map and persistMcpConfigs round-trips placeholders", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-config-"));
  let services: Awaited<ReturnType<typeof createDesktopServices>> | undefined;
  try {
    await fs.writeFile(
      path.join(dir, "mcp-servers.json"),
      JSON.stringify({
        mcpServers: {
          notion: { type: "streamableHttp", url: "https://mcp.notion.com/mcp" },
        },
      }),
      "utf8",
    );

    services = await createDesktopServices({
      dataDir: dir,
      vaultPassphrase: "config-passphrase",
    });
    assert.deepEqual(
      services.mcp.listServers().map((server) => server.id),
      ["notion"],
    );

    const vault = new LocalCredentialVault("config-passphrase");
    const protectedConfig = protectConfigSecrets(
      baseConfig({ headers: { Authorization: AUTH_SECRET } }),
      vault,
    ).config;
    const filePath = persistMcpConfigs(dir, [protectedConfig]);
    const raw = await fs.readFile(filePath, "utf8");
    assert.ok(!raw.includes(AUTH_SECRET));
    assert.ok(raw.includes("${vault:mcp:notion:Authorization}"));

    const reparsed = parseMcpServersDocument(raw);
    assert.equal(reparsed.length, 1);
    assert.equal(resolveConfigSecrets(reparsed[0], vault).headers?.Authorization, AUTH_SECRET);
  } finally {
    await services?.mcp.close();
    services?.storage.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});



test("configured stays false while an env or header vault placeholder is unresolved", () => {
  const vault = new LocalCredentialVault("configured-check");
  const manager = new McpClientManager({ vault });
  const summary = manager.registerServer(
    baseConfig({
      headers: { Authorization: "${vault:mcp:notion:Authorization}" },
    }),
  );
  assert.equal(summary.configured, false);
  vault.setSecret("mcp:notion:Authorization", "Bearer resolved");
  assert.equal(manager.listServers()[0].configured, true);
});

test("upserting during an in-flight connect closes the stale transport and installs a fresh one", async (t) => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const created: FakeTransport[] = [];
  const manager = new McpClientManager({
    createTransport: () => {
      const fake = makeFakeTransport();
      const isFirst = created.length === 0;
      created.push(fake);
      if (isFirst) {
        const original = fake.transport.request;
        fake.transport.request = async (method: string, params: Record<string, unknown>) => {
          if (method === "initialize") await gate;
          return original(method, params);
        };
      }
      return fake.transport;
    },
  });
  t.after(async () => {
    await manager.close();
  });

  manager.registerServer(baseConfig({ id: "race" }));
  const pending = manager.listTools("race");
  manager.upsertServer(baseConfig({ id: "race", url: "https://mcp.notion.com/mcp?v=2" }));
  release();

  const firstTools = await pending;
  assert.ok(firstTools.length > 0);
  const secondTools = await manager.listTools("race");
  assert.ok(secondTools.length > 0);
  assert.equal(created.length, 2);
  assert.equal(created[0].state.closed, true);
  assert.equal(created[1].state.closed, false);
});

test("a broken credential file stops migration before the original config changes",async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"md-broken-vault-"));
  try{
    const config=path.join(dir,"mcp-servers.json");
    const raw=JSON.stringify({mcpServers:{notion:{type:"streamableHttp",url:"https://mcp.notion.com/mcp",headers:{Authorization:AUTH_SECRET}}}});
    await fs.writeFile(config,raw);
    await fs.mkdir(path.join(dir,"vault"));
    await fs.writeFile(path.join(dir,VAULT_STORAGE_KEY),"{");
    await assert.rejects(async()=>await createDesktopServices({dataDir:dir,vaultPassphrase:"config-passphrase"}));
    assert.equal(await fs.readFile(config,"utf8"),raw);
  }finally{await fs.rm(dir,{recursive:true,force:true})}
});

test("persistMcpConfigs writes atomically and cleans up temp files when rename fails", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-atomic-"));
  try {
    const target = path.join(dir, MCP_SERVERS_FILE);
    await fs.mkdir(target);
    assert.throws(() => persistMcpConfigs(dir, [baseConfig()]));
    const leftover = (await fs.readdir(dir)).filter((name) => name.endsWith(".tmp"));
    assert.deepEqual(leftover, []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("MCP save, import, and remove roll back in-memory state when persistence fails", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-rollback-"));
  try {
    const blockedDir = path.join(dir, "not-a-dir");
    await fs.writeFile(blockedDir, "file");
    const vault = new LocalCredentialVault("rollback-passphrase");
    const mcp = new McpClientManager({ vault });
    const existing = baseConfig({ id: "existing", url: "https://mcp.notion.com/mcp" });
    mcp.registerServer(existing);
    const handlers = createMcpHandlers({
      dataDir: blockedDir,
      mcp,
      vault,
    } as unknown as DesktopIpcDependencies);

    const saveRes = await handlers["mcp:save-server"]!({
      server: { id: "new-one", type: "streamableHttp", url: "https://example.org/mcp" },
    });
    assert.equal(saveRes.ok, false);
    assert.deepEqual(mcp.listServers().map((s) => s.id), ["existing"]);

    const importRes = await handlers["mcp:import-json"]!({
      json: JSON.stringify({ mcpServers: { added: { type: "streamableHttp", url: "https://example.org/mcp" } } }),
    });
    assert.equal(importRes.ok, false);
    assert.deepEqual(mcp.listServers().map((s) => s.id), ["existing"]);

    const removeRes = await handlers["mcp:remove-server"]!({ id: "existing" });
    assert.equal(removeRes.ok, false);
    assert.deepEqual(mcp.listServers().map((s) => s.id), ["existing"]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("persistMcpConfigs keeps the config file private across atomic renames", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-mode-"));
  try {
    const filePath = persistMcpConfigs(dir, [baseConfig()]);
    if (process.platform !== "win32") assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
    const replaced = persistMcpConfigs(dir, [baseConfig({ url: "https://mcp.notion.com/mcp?v=2" })]);
    assert.equal(replaced, filePath);
    assert.deepEqual(JSON.parse(await fs.readFile(replaced, "utf8")), [baseConfig({ url: "https://mcp.notion.com/mcp?v=2" })]);
    if (process.platform !== "win32") assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("rollback leaves unchanged server transports open and restores only changed configs", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-scope-"));
  try {
    const blockedDir = path.join(dir, "not-a-dir");
    await fs.writeFile(blockedDir, "file");
    const vault = new LocalCredentialVault("rollback-passphrase");
    const created: FakeTransport[] = [];
    const mcp = new McpClientManager({
      vault,
      createTransport: () => {
        const fake = makeFakeTransport();
        created.push(fake);
        return fake.transport;
      },
    });
    mcp.registerServer(baseConfig({ id: "keep", url: "https://keep.test/mcp" }));
    mcp.registerServer(baseConfig({ id: "other", url: "https://other.test/mcp" }));
    await mcp.listTools("keep");
    await mcp.listTools("other");
    assert.equal(created.length, 2);

    const handlers = createMcpHandlers({
      dataDir: blockedDir,
      mcp,
      vault,
    } as unknown as DesktopIpcDependencies);

    const invalidRes = await handlers["mcp:save-server"]!({
      server: { id: "keep", type: "streamableHttp" },
    });
    assert.equal(invalidRes.ok, false);
    assert.equal(created[0].state.closed, false);
    assert.equal(created[1].state.closed, false);

    const saveRes = await handlers["mcp:save-server"]!({
      server: { id: "other", name: "Other", type: "streamableHttp", url: "https://other.test/v2" },
    });
    assert.equal(saveRes.ok, false);
    assert.equal(created[0].state.closed, false);
    assert.equal(mcp.listConfigs().find((config) => config.id === "other")?.url, "https://other.test/mcp");

    const importRes = await handlers["mcp:import-json"]!({
      json: JSON.stringify({
        mcpServers: { added: { type: "streamableHttp", url: "https://added.test/mcp" } },
      }),
    });
    assert.equal(importRes.ok, false);
    assert.deepEqual(mcp.listConfigs().map((config) => config.id).sort(), ["keep", "other"]);
    assert.equal(created[0].state.closed, false);
    assert.equal(created.length, 2);

    await mcp.listTools("keep");
    assert.equal(created.length, 2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
