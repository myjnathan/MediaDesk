import http from "node:http";

// A live HTTP (streamable JSON-RPC) MCP server that mimics Notion's remote MCP:
// it exposes fetch/search read tools plus write tools. Every JSON-RPC method and
// tools/call tool name is recorded so callers can assert that write tools are
// never sent. Run standalone: `node notion-http-mcp-server.mjs <token>`.
const token = process.argv[2] ?? process.env.MCP_HTTP_TOKEN ?? "";

const TOOLS = [
  {
    name: "notion_fetch_page",
    description: "Fetch a Notion page as markdown",
    inputSchema: { type: "object", properties: { page_id: { type: "string" } } },
  },
  {
    name: "notion_search",
    description: "Search pages",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
  },
  {
    name: "notion_update_page",
    description: "Update a Notion page (write capability)",
    inputSchema: { type: "object" },
  },
  {
    name: "notion_create_page",
    description: "Create a Notion page (write capability)",
    inputSchema: { type: "object" },
  },
];

const calls = [];

function reply(res, id, result) {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id, result }));
}

function replyError(res, id, code, message) {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }));
}

function text(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");

  if (req.method === "GET" && url.pathname === "/__calls") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(calls));
    return;
  }
  if (req.method !== "POST" || url.pathname !== "/mcp") {
    res.writeHead(404).end();
    return;
  }
  if (String(req.headers.authorization ?? "") !== `Bearer ${token}`) {
    res.writeHead(401, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "UNAUTHORIZED" }));
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  let message;
  try {
    message = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    res.writeHead(400).end();
    return;
  }

  const id = message.id;
  calls.push({ method: message.method, tool: message.params?.name ?? null });

  if (message.method === "initialize") {
    reply(res, id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "notion-http-mcp", version: "0.0.1" },
    });
    return;
  }
  if (message.method === "tools/list") {
    reply(res, id, { tools: TOOLS });
    return;
  }
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    if (name === "notion_fetch_page") {
      reply(
        res,
        id,
        text({
          id: args.page_id,
          title: [{ plain_text: "Notion E2E 源稿" }],
          url: "https://www.notion.so/e2e-page",
          blocks: [
            { type: "heading_2", heading_2: { rich_text: [{ plain_text: "Notion 拉取" }] } },
            { type: "paragraph", paragraph: { rich_text: [{ plain_text: "来自 Notion HTTP MCP 的正文。" }] } },
          ],
        }),
      );
      return;
    }
    if (name === "notion_search") {
      reply(res, id, text({ results: [] }));
      return;
    }
    replyError(res, id, -32601, `unexpected write tool ${name}`);
    return;
  }
  replyError(res, id, -32601, "unknown method");
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  process.stdout.write(`${JSON.stringify({ url: `http://127.0.0.1:${address.port}/mcp` })}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
  server.closeAllConnections?.();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
