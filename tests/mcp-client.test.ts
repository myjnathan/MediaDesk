import assert from "node:assert/strict";
import http from "node:http";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  MCP_PRESETS,
  McpClientError,
  McpClientManager,
} from "../packages/core/src/mcp-client/index.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";

const STDIO_SCRIPT = fileURLToPath(new URL("./fixtures/mcp/mock-stdio-server.mjs", import.meta.url));
const NOW = new Date("2026-12-06T12:00:00.000Z");
const STDIO_TOKEN = "stdio-token-sentinel-6f1c2a";
const HTTP_TOKEN = "http-token-sentinel-9b7d4e";

function vaultWith(keyId: string, secret: string): LocalCredentialVault {
  const vault = new LocalCredentialVault("mcp-test-passphrase");
  vault.setSecret(keyId, secret);
  return vault;
}

test("presets adapt Notion blocks and Google Docs bodies into drafts", () => {
  const notion = MCP_PRESETS.notion.parseDraft(
    {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            id: "page-1",
            title: [{ plain_text: "标题" }],
            url: "https://www.notion.so/page-1",
            blocks: [
              { type: "heading_1", heading_1: { rich_text: [{ plain_text: "标题" }] } },
              { type: "paragraph", paragraph: { rich_text: [{ plain_text: "正文内容" }] } },
            ],
          }),
        },
      ],
    },
    { serverId: "notion", documentId: "page-1", fetchedAt: NOW.toISOString() },
  );

  assert.equal(notion.source, "notion");
  assert.equal(notion.serverId, "notion");
  assert.equal(notion.sourceDocumentId, "page-1");
  assert.equal(notion.title, "标题");
  assert.equal(notion.markdown, "# 标题\n\n正文内容");
  assert.equal(notion.url, "https://www.notion.so/page-1");
  assert.equal(notion.fetchedAt, NOW.toISOString());

  const docs = MCP_PRESETS["google-docs"].parseDraft(
    {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            documentId: "doc-1",
            title: "Docs 标题",
            body: {
              content: [
                {
                  paragraph: {
                    elements: [
                      { textRun: { content: "第一段" } },
                      { textRun: { content: "第二行\n" } },
                    ],
                  },
                },
              ],
            },
          }),
        },
      ],
    },
    { serverId: "docs", documentId: "doc-1", fetchedAt: NOW.toISOString() },
  );

  assert.equal(docs.source, "google-docs");
  assert.equal(docs.title, "Docs 标题");
  assert.equal(docs.markdown, "第一段第二行");

  assert.throws(
    () =>
      MCP_PRESETS.notion.parseDraft(
        { content: [{ type: "text", text: JSON.stringify({ title: "上无正文" }) }] },
        { serverId: "notion", documentId: "x", fetchedAt: NOW.toISOString() },
      ),
    McpClientError,
  );
});

test("stdio MCP pulls Notion drafts without leaking the injected token", async (t) => {
  const manager = new McpClientManager({
    vault: vaultWith("mcp:notion", STDIO_TOKEN),
    now: () => NOW,
    requestTimeoutMs: 4000,
  });
  t.after(async () => {
    await manager.close();
  });

  const summary = manager.registerServer({
    id: "notion",
    name: "Notion (stdio)",
    transport: "stdio",
    command: process.execPath,
    args: [STDIO_SCRIPT],
    vaultKeyId: "mcp:notion",
    tokenEnv: "MCP_TOKEN",
    preset: "notion",
  });

  assert.equal(summary.id, "notion");
  assert.equal(summary.configured, true);
  assert.equal(summary.transport, "stdio");
  assert.equal(summary.preset, "notion");

  const listed = JSON.stringify(manager.listServers());
  assert.ok(!listed.includes(STDIO_TOKEN));
  assert.ok(!listed.includes(process.execPath));
  assert.ok(!listed.includes("vaultKeyId"));
  assert.ok(!listed.includes("MCP_TOKEN"));
  assert.deepEqual(Object.keys(manager.listServers()[0]).sort(), [
    "configured",
    "credentialPreview",
    "id",
    "name",
    "preset",
    "transport",
  ]);

  const tools = await manager.listTools("notion");
  const names = tools.map((tool) => tool.name);
  assert.ok(names.includes("notion_fetch_page"));
  assert.ok(names.includes("google_docs_get_document"));
  assert.ok(names.includes("leak_token"));

  const draft = await manager.fetchDocumentAsDraft({
    serverId: "notion",
    documentId: "page-1",
  });
  assert.equal(draft.title, "Notion 源稿");
  assert.equal(draft.markdown, "# 标题\n\n正文内容");
  assert.equal(draft.url, "https://www.notion.so/mock-page");
  assert.equal(draft.source, "notion");
  assert.ok(!JSON.stringify(draft).includes(STDIO_TOKEN));

  await assert.rejects(manager.callTool("notion", "leak_token"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "rpc_error");
    assert.ok(!error.message.includes(STDIO_TOKEN));
    assert.ok(error.message.includes("[redacted]"));
    return true;
  });
});

test("stdio MCP refuses to connect when the vault credential is missing", async (t) => {
  const manager = new McpClientManager({
    vault: new LocalCredentialVault("mcp-test-passphrase"),
    requestTimeoutMs: 2000,
  });
  t.after(async () => {
    await manager.close();
  });
  manager.registerServer({
    id: "notion-missing",
    name: "Notion without token",
    transport: "stdio",
    command: process.execPath,
    args: [STDIO_SCRIPT],
    vaultKeyId: "mcp:missing",
    preset: "notion",
  });

  await assert.rejects(manager.listTools("notion-missing"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "missing_credential");
    return true;
  });
  assert.equal(manager.listServers()[0].configured, false);
});

interface HttpMock {
  server: http.Server;
  baseUrl: string;
  receivedAuth: string[];
}

async function startHttpMcp(t: TestContext, expectedToken: string): Promise<HttpMock> {
  const receivedAuth: string[] = [];
  const tools = [
    { name: "notion_fetch_page", description: "notion", inputSchema: { type: "object" } },
    { name: "google_docs_get_document", description: "docs", inputSchema: { type: "object" } },
    { name: "leak_token", description: "leak", inputSchema: { type: "object" } },
  ];

  const server = http.createServer(async (req, res) => {
    const auth = String(req.headers.authorization ?? "");
    receivedAuth.push(auth);
    if (auth !== `Bearer ${expectedToken}`) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
      return;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const message = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      id: number;
      method: string;
      params?: { name?: string; arguments?: Record<string, unknown> };
    };

    const reply = (result: unknown) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
    };
    const fail = (code: number, text: string) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ jsonrpc: "2.0", id: message.id, error: { code, message: text } }),
      );
    };

    if (message.method === "initialize") {
      reply({ protocolVersion: "2024-11-05", capabilities: { tools: {} } });
      return;
    }
    if (message.method === "tools/list") {
      reply({ tools });
      return;
    }
    if (message.method === "tools/call") {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (name === "google_docs_get_document") {
        reply({
          content: [
            {
              type: "text",
              text: JSON.stringify({
                documentId: args.document_id,
                title: "HTTP Docs",
                markdown: "# HTTP 正文",
              }),
            },
          ],
        });
        return;
      }
      if (name === "leak_token") {
        fail(-32000, `remote leaked ${expectedToken}`);
        return;
      }
      fail(-32601, "unknown tool");
      return;
    }
    fail(-32601, "unknown method");
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { server, baseUrl: `http://127.0.0.1:${address.port}`, receivedAuth };
}

test("http MCP injects the vault token and pulls Google Docs drafts", async (t) => {
  const mock = await startHttpMcp(t, HTTP_TOKEN);
  const manager = new McpClientManager({
    vault: vaultWith("mcp:http", HTTP_TOKEN),
    now: () => NOW,
    requestTimeoutMs: 4000,
  });
  t.after(async () => {
    await manager.close();
  });

  manager.registerServer({
    id: "docs-http",
    name: "Google Docs (http)",
    transport: "http",
    url: `${mock.baseUrl}/mcp`,
    vaultKeyId: "mcp:http",
    preset: "google-docs",
  });

  const tools = await manager.listTools("docs-http");
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["notion_fetch_page", "google_docs_get_document", "leak_token"],
  );

  const draft = await manager.fetchDocumentAsDraft({
    serverId: "docs-http",
    documentId: "doc-9",
  });
  assert.equal(draft.title, "HTTP Docs");
  assert.equal(draft.markdown, "# HTTP 正文");
  assert.equal(draft.source, "google-docs");
  assert.equal(draft.sourceDocumentId, "doc-9");
  assert.ok(mock.receivedAuth.every((auth) => auth === `Bearer ${HTTP_TOKEN}`));
  assert.ok(!JSON.stringify(draft).includes(HTTP_TOKEN));

  await assert.rejects(manager.callTool("docs-http", "leak_token"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.ok(!error.message.includes(HTTP_TOKEN));
    return true;
  });
});

test("http MCP surfaces auth failure without leaking tokens", async (t) => {
  const mock = await startHttpMcp(t, HTTP_TOKEN);
  const wrongToken = "wrong-http-token-sentinel-1234";
  const manager = new McpClientManager({
    vault: vaultWith("mcp:http", wrongToken),
    requestTimeoutMs: 2000,
  });
  t.after(async () => {
    await manager.close();
  });
  manager.registerServer({
    id: "docs-http-bad",
    name: "Google Docs (bad token)",
    transport: "http",
    url: `${mock.baseUrl}/mcp`,
    vaultKeyId: "mcp:http",
    preset: "google-docs",
  });

  await assert.rejects(manager.listTools("docs-http-bad"), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "http_error");
    assert.ok(!error.message.includes(wrongToken));
    assert.ok(!error.message.includes(HTTP_TOKEN));
    return true;
  });
});

test("registerServer validates transport configuration and rejects duplicates", () => {
  const manager = new McpClientManager({});
  assert.throws(
    () => manager.registerServer({ id: "", name: "x", transport: "http", url: "https://x.test" }),
    McpClientError,
  );
  assert.throws(
    () => manager.registerServer({ id: "s", name: "x", transport: "stdio" }),
    McpClientError,
  );
  assert.throws(
    () => manager.registerServer({ id: "s", name: "x", transport: "http" }),
    McpClientError,
  );
  assert.throws(
    () =>
      manager.registerServer({
        id: "s",
        name: "x",
        transport: "http",
        url: "ftp://example.test/mcp",
      }),
    McpClientError,
  );

  manager.registerServer({
    id: "s",
    name: "x",
    transport: "http",
    url: "https://example.test/mcp",
  });
  assert.throws(
    () =>
      manager.registerServer({
        id: "s",
        name: "duplicate",
        transport: "http",
        url: "https://example.test/mcp",
      }),
    McpClientError,
  );
});
