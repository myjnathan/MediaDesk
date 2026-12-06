import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { createDesktopServices, persistMcpConfigs } from "../apps/desktop/src/main/index.ts";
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
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";

const AUTH_SECRET = "Bearer ntn_live_secret_1234";
const GOOGLE_SECRET = "ya29.secret-google-token";
const STDIO_SCRIPT = fileURLToPath(
  new URL("./fixtures/mcp/mock-stdio-server.mjs", import.meta.url),
);

interface FakeTransport {
  transport: McpTransport;
  state: { closed: boolean; calls: string[] };
}

function makeFakeTransport(tools: Array<{ name: string }> = [{ name: "search" }]): FakeTransport {
  const state = { closed: false, calls: [] as string[] };
  const transport: McpTransport = {
    request: async (method: string) => {
      state.calls.push(method);
      if (method === "initialize") return { protocolVersion: "2024-11-05" };
      if (method === "tools/list") return { tools };
      return {};
    },
    notify: () => undefined,
    close: () => {
      state.closed = true;
    },
  };
  return { transport, state };
}

function baseConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: "notion",
    name: "Notion",
    transport: "streamableHttp",
    url: "https://mcp.notion.com/mcp",
    ...overrides,
  };
}

test("mcp config constants expose the on-disk file and vault prefix", () => {
  assert.equal(MCP_SERVERS_FILE, "mcp-servers.json");
  assert.equal(VAULT_REF_PREFIX, "${vault:");
  assert.equal(vaultKeyFor("notion", "Authorization"), "mcp:notion:Authorization");
});

test("parseMcpServersDocument reads a Cherry Studio style mcpServers map", () => {
  const configs = parseMcpServersDocument(
    JSON.stringify({
      mcpServers: {
        notion: {
          type: "streamableHttp",
          url: "https://mcp.notion.com/mcp",
          headers: { Authorization: AUTH_SECRET },
        },
        "google-docs": {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-gdrive"],
          env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET },
        },
      },
    }),
  );

  assert.equal(configs.length, 2);
  const notion = configs.find((config) => config.id === "notion");
  assert.ok(notion);
  assert.equal(notion.name, "notion");
  assert.equal(notion.transport, "streamableHttp");
  assert.equal(notion.url, "https://mcp.notion.com/mcp");
  assert.equal(notion.headers?.Authorization, AUTH_SECRET);

  const gdocs = configs.find((config) => config.id === "google-docs");
  assert.ok(gdocs);
  assert.equal(gdocs.transport, "stdio");
  assert.equal(gdocs.command, "npx");
  assert.deepEqual(gdocs.args, ["-y", "@modelcontextprotocol/server-gdrive"]);
  assert.equal(gdocs.env?.GOOGLE_OAUTH_TOKEN, GOOGLE_SECRET);
});

test("parseMcpServersDocument reads the legacy array form and infers transport", () => {
  const configs = parseMcpServersDocument(
    JSON.stringify([
      { id: "local", name: "Local", command: "node", args: ["server.mjs"] },
      { id: "remote", name: "Remote", url: "https://example.test/mcp" },
      { id: "explicit", name: "Explicit", transport: "sse", url: "https://example.test/sse" },
    ]),
  );

  assert.equal(configs[0].transport, "stdio");
  assert.equal(configs[1].transport, "streamableHttp");
  assert.equal(configs[2].transport, "sse");
});

test("parseMcpServersDocument rejects invalid entries as a whole batch", () => {
  const invalid = (value: unknown) =>
    assert.throws(
      () => parseMcpServersDocument(JSON.stringify(value)),
      (error: unknown) => error instanceof McpClientError && error.code === "invalid_config",
    );

  invalid("not json");
  invalid({ mcpServers: { bad: { type: "stdio" } } });
  invalid({ mcpServers: { "has space": { command: "node" } } });
  invalid({ mcpServers: { "a/b": { command: "node" } } });
  invalid({ mcpServers: { "a\\b": { command: "node" } } });
  invalid({ mcpServers: { "..": { command: "node" } } });
  invalid({ mcpServers: { remote: { type: "sse", url: "ftp://example.test" } } });
  invalid({ mcpServers: { remote: { type: "streamableHttp" } } });
  invalid({ mcpServers: { remote: { type: "grpc", url: "https://example.test" } } });
  invalid({ mcpServers: { ok: { command: "node" }, bad: { command: "" } } });

  const tooMany: Record<string, { command: string }> = {};
  for (let index = 0; index < 65; index += 1) tooMany[`s${index}`] = { command: "node" };
  invalid({ mcpServers: tooMany });
});

test("isSensitiveField matches token, key, secret, cookie, password and authorization", () => {
  for (const name of [
    "Authorization",
    "authorization",
    "Cookie",
    "NOTION_API_KEY",
    "GOOGLE_OAUTH_TOKEN",
    "CLIENT_SECRET",
    "MY_COOKIE",
    "PASSWORD",
    "DB_PASSWORD",
    "apiKey",
  ]) {
    assert.equal(isSensitiveField(name), true, name);
  }
  for (const name of ["Content-Type", "Accept", "X-Custom", "name", "url", ""]) {
    assert.equal(isSensitiveField(name), false, name);
  }
});

test("protectConfigSecrets moves sensitive headers and env values into the vault", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  const config = baseConfig({
    headers: { Authorization: AUTH_SECRET, "Content-Type": "application/json" },
    env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET, PLAIN_SETTING: "keep-me" },
  });

  const { config: protectedConfig, extracted } = protectConfigSecrets(config, vault);

  assert.deepEqual(extracted.sort(), ["Authorization", "GOOGLE_OAUTH_TOKEN"]);
  assert.equal(
    protectedConfig.headers?.Authorization,
    "${vault:mcp:notion:Authorization}",
  );
  assert.equal(protectedConfig.headers?.["Content-Type"], "application/json");
  assert.equal(
    protectedConfig.env?.GOOGLE_OAUTH_TOKEN,
    "${vault:mcp:notion:GOOGLE_OAUTH_TOKEN}",
  );
  assert.equal(protectedConfig.env?.PLAIN_SETTING, "keep-me");

  assert.equal(vault.getSecret("mcp:notion:Authorization"), AUTH_SECRET);
  assert.equal(vault.getSecret("mcp:notion:GOOGLE_OAUTH_TOKEN"), GOOGLE_SECRET);

  assert.equal(config.headers?.Authorization, AUTH_SECRET, "input must not be mutated");
  assert.equal(config.env?.GOOGLE_OAUTH_TOKEN, GOOGLE_SECRET);
});

test("protectConfigSecrets does not rewrite existing placeholders", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  const { extracted } = protectConfigSecrets(
    baseConfig({ headers: { Authorization: "${vault:mcp:notion:Authorization}" } }),
    vault,
  );

  assert.deepEqual(extracted, []);
  assert.equal(vault.getSecret("mcp:notion:Authorization"), null);
});

test("resolveConfigSecrets restores vault values and rejects missing credentials", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  vault.setSecret("mcp:notion:Authorization", AUTH_SECRET);
  vault.setSecret("mcp:notion:GOOGLE_OAUTH_TOKEN", GOOGLE_SECRET);

  const resolved = resolveConfigSecrets(
    baseConfig({
      headers: { Authorization: "${vault:mcp:notion:Authorization}" },
      env: { GOOGLE_OAUTH_TOKEN: "${vault:mcp:notion:GOOGLE_OAUTH_TOKEN}" },
    }),
    vault,
  );
  assert.equal(resolved.headers?.Authorization, AUTH_SECRET);
  assert.equal(resolved.env?.GOOGLE_OAUTH_TOKEN, GOOGLE_SECRET);

  assert.throws(
    () =>
      resolveConfigSecrets(
        baseConfig({ headers: { Authorization: "${vault:mcp:notion:Missing}" } }),
        vault,
      ),
    (error: unknown) => error instanceof McpClientError && error.code === "missing_credential",
  );
});

test("serializeMcpServers round-trips placeholders without leaking secrets", () => {
  const vault = new LocalCredentialVault("config-passphrase");
  const protectedConfig = protectConfigSecrets(
    baseConfig({
      headers: { Authorization: AUTH_SECRET },
      env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET },
    }),
    vault,
  ).config;

  const serialized = serializeMcpServers([protectedConfig]);
  assert.ok(!serialized.includes(AUTH_SECRET));
  assert.ok(!serialized.includes(GOOGLE_SECRET));
  assert.ok(serialized.includes("${vault:mcp:notion:Authorization}"));
  assert.ok(serialized.includes("${vault:mcp:notion:GOOGLE_OAUTH_TOKEN}"));

  const reparsed = parseMcpServersDocument(serialized);
  assert.equal(reparsed.length, 1);
  assert.equal(reparsed[0].id, "notion");
  // Re-resolving against the same vault restores the originals.
  const resolved = resolveConfigSecrets(reparsed[0], vault);
  assert.equal(resolved.headers?.Authorization, AUTH_SECRET);
  assert.equal(resolved.env?.GOOGLE_OAUTH_TOKEN, GOOGLE_SECRET);
});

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

test("isWriteCapableTool detects verbs at namespace boundaries", () => {
  for (const name of [
    "create_page",
    "notion_delete_page",
    "update_thing",
    "remove_thing",
    "append_block",
    "patchPage",
    "archive_item",
    "share_doc",
    "write_file",
    "move_block",
  ]) {
    assert.equal(isWriteCapableTool({ name }), true, name);
  }
  for (const name of [
    "search",
    "read_document",
    "list_servers",
    "get_page",
    "fetch",
    "query",
  ]) {
    assert.equal(isWriteCapableTool({ name }), false, name);
  }
  assert.equal(isWriteCapableTool({ name: "search", description: "Delete a page" }), true);
});

test("listTools marks write-capable tools disabled and callTool blocks them before sending", async () => {
  const tools = [
    { name: "create_page", description: "Create a page" },
    { name: "notion_delete_page", description: "Delete" },
    { name: "update_thing", description: "Update" },
    { name: "remove_thing", description: "Remove" },
    { name: "search", description: "Search pages" },
    { name: "read_document", description: "Read a document" },
  ];
  const fake = makeFakeTransport(tools);
  const manager = new McpClientManager({ createTransport: () => fake.transport });
  manager.upsertServer({
    id: "s",
    name: "S",
    transport: "http",
    url: "https://example.test/a",
  });

  const listed = await manager.listTools("s");
  const byName = new Map(listed.map((tool) => [tool.name, tool]));
  for (const name of ["create_page", "notion_delete_page", "update_thing", "remove_thing"]) {
    assert.equal(byName.get(name)?.enabled, false, name);
  }
  assert.equal(byName.get("search")?.enabled, true);
  assert.equal(byName.get("read_document")?.enabled, true);

  const callsBefore = fake.state.calls.filter((method) => method === "tools/call").length;
  await assert.rejects(manager.callTool("s", "create_page"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "pull_only_blocked");
    return true;
  });
  assert.equal(fake.state.calls.filter((method) => method === "tools/call").length, callsBefore);

  const result = await manager.callTool("s", "search");
  assert.deepEqual(result, {});
});

test("testConnection reports connected and never echoes secrets", async () => {
  const token = "test-connection-token-sentinel-abc";
  const vault = new LocalCredentialVault("config-passphrase");
  vault.setSecret("mcp:s:MCP_TOKEN", token);
  const fake = makeFakeTransport([{ name: "search" }, { name: "fetch" }, { name: "create_page" }]);
  const manager = new McpClientManager({ vault, createTransport: () => fake.transport });
  manager.upsertServer({
    id: "s",
    name: "S",
    transport: "http",
    url: "https://example.test/a",
    env: { MCP_TOKEN: "${vault:mcp:s:MCP_TOKEN}" },
  });

  const result = await manager.testConnection("s");
  assert.equal(result.status, "connected");
  assert.equal(result.toolCount, 3);
  assert.equal(result.tools.length, 3);
  assert.equal(result.tools.find((tool) => tool.name === "create_page")?.enabled, false);
  assert.ok(result.elapsedMs >= 0);
  assert.ok(!JSON.stringify(result).includes(token));
  assert.equal(fake.state.closed, true);
});

test("testConnection maps HTTP 401 to auth_failed", async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const manager = new McpClientManager({ requestTimeoutMs: 2000 });
  manager.upsertServer({
    id: "auth",
    name: "Auth",
    transport: "http",
    url: `http://127.0.0.1:${address.port}/mcp`,
  });

  const result = await manager.testConnection("auth");
  assert.equal(result.status, "auth_failed");
  assert.equal(result.toolCount, 0);
});

test("testConnection maps a missing command to spawn_failed", async () => {
  const manager = new McpClientManager({ requestTimeoutMs: 2000 });
  manager.upsertServer({
    id: "missing",
    name: "Missing",
    transport: "stdio",
    command: "/nonexistent/mcp-binary-xyz",
  });

  const result = await manager.testConnection("missing");
  assert.equal(result.status, "spawn_failed");
});

test("testConnection maps a hanging server to timeout", async (t) => {
  const server = http.createServer((_req, _res) => {
    // Never respond so the client-side timeout fires.
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const manager = new McpClientManager({ requestTimeoutMs: 5000, testTimeoutMs: 50 });
  manager.upsertServer({
    id: "hang",
    name: "Hang",
    transport: "http",
    url: `http://127.0.0.1:${address.port}/mcp`,
  });

  const result = await manager.testConnection("hang");
  assert.equal(result.status, "timeout");
  assert.ok(result.elapsedMs < 5000);
});

interface SseMock {
  baseUrl: string;
  received: string[];
}

async function startLegacySse(t: TestContext, token: string): Promise<SseMock> {
  const clients = new Set<http.ServerResponse>();
  const received: string[] = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/sse") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      res.write("event: endpoint\ndata: /messages?session=abc\n\n");
      return;
    }
    if (req.method === "POST" && url.pathname === "/messages") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const text = Buffer.concat(chunks).toString("utf8");
      received.push(text);
      const message = JSON.parse(text) as {
        id?: number;
        method?: string;
        params?: { name?: string };
      };
      res.writeHead(202).end();
      if (message.id === undefined) return;
      const reply =
        message.method === "tools/call" && message.params?.name === "leak"
          ? { jsonrpc: "2.0", id: message.id, error: { code: -32000, message: `leaked ${token}` } }
          : {
              jsonrpc: "2.0",
              id: message.id,
              result:
                message.method === "tools/list"
                  ? { tools: [{ name: "search" }, { name: "create_page" }, { name: "leak" }] }
                  : { protocolVersion: "2024-11-05" },
            };
      const payload = `event: message\ndata: ${JSON.stringify(reply)}\n\n`;
      for (const client of clients) client.write(payload);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    for (const client of clients) client.end();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { baseUrl: `http://127.0.0.1:${address.port}`, received };
}

test("sse transport completes initialize and tools/list over legacy HTTP+SSE", async (t) => {
  const mock = await startLegacySse(t, "sse-secret-token");
  const manager = new McpClientManager({ requestTimeoutMs: 2000 });
  t.after(async () => {
    await manager.close();
  });
  manager.upsertServer({
    id: "sse",
    name: "SSE",
    transport: "sse",
    url: `${mock.baseUrl}/sse`,
    headers: { Authorization: "Bearer sse-secret-token" },
  });

  const tools = await manager.listTools("sse");
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["search", "create_page", "leak"],
  );
  assert.ok(mock.received.some((body) => body.includes("initialize")));
  assert.ok(mock.received.some((body) => body.includes("tools/list")));

  await assert.rejects(manager.callTool("sse", "leak"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "rpc_error");
    assert.ok(error.message.includes("[redacted]"));
    assert.ok(!error.message.includes("sse-secret-token"));
    return true;
  });
});

test("streamableHttp parses an SSE response body", async (t) => {
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const message = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      id: number;
      method: string;
    };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const result =
      message.method === "tools/list"
        ? { tools: [{ name: "search" }] }
        : { protocolVersion: "2024-11-05" };
    res.write(`: keep-alive\n\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n\n`);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const manager = new McpClientManager({ requestTimeoutMs: 2000 });
  t.after(async () => {
    await manager.close();
  });
  manager.upsertServer({
    id: "http",
    name: "HTTP",
    transport: "streamableHttp",
    url: `http://127.0.0.1:${address.port}/mcp`,
  });

  const tools = await manager.listTools("http");
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["search"],
  );
});

test("sse transport times out when the endpoint never arrives", async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(": keep-alive\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const manager = new McpClientManager({ requestTimeoutMs: 50 });
  t.after(async () => {
    await manager.close();
  });
  manager.upsertServer({
    id: "hang",
    name: "Hang",
    transport: "sse",
    url: `http://127.0.0.1:${address.port}/sse`,
  });

  await assert.rejects(manager.listTools("hang"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "timeout");
    return true;
  });
});

test("sse transport rejects pending requests on close", async (t) => {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("event: endpoint\ndata: /messages\n\n");
    // keep the stream open
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");

  const transport = new SseMcpTransport(
    { id: "sse", name: "SSE", transport: "sse", url: `http://127.0.0.1:${address.port}/sse` },
    { token: null },
    { fetchImpl: globalThis.fetch, requestTimeoutMs: 10_000 },
  );
  const pending = transport.request("initialize");
  transport.close();
  await assert.rejects(pending, (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "closed");
    return true;
  });
});

test("server presets expose four transports and secret flags", () => {
  const byId = new Map(MCP_SERVER_PRESETS.map((preset) => [preset.id, preset]));
  assert.deepEqual(
    MCP_SERVER_PRESETS.map((preset) => preset.id),
    ["notion-remote", "notion-stdio", "google-docs", "filesystem"],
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

test("createDesktopServices loads an mcpServers map and persistMcpConfigs round-trips placeholders", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-config-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  await fs.writeFile(
    path.join(dir, "mcp-servers.json"),
    JSON.stringify({
      mcpServers: {
        notion: { type: "streamableHttp", url: "https://mcp.notion.com/mcp" },
      },
    }),
    "utf8",
  );

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "config-passphrase",
  });
  t.after(async () => {
    await services.runtime.close();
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
