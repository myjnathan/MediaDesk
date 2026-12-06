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

import { STDIO_SCRIPT, makeFakeTransport } from "./helpers/mcp-config-harness.ts";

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
