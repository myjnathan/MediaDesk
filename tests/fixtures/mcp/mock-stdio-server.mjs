import readline from "node:readline";

const token = process.env.MCP_TOKEN ?? "";

const TOOLS = [
  {
    name: "notion_fetch_page",
    description: "Fetch a Notion page as markdown",
    inputSchema: { type: "object", properties: { page_id: { type: "string" } } },
  },
  {
    name: "google_docs_get_document",
    description: "Fetch a Google Docs document",
    inputSchema: { type: "object", properties: { document_id: { type: "string" } } },
  },
  {
    name: "notion_create_page",
    description: "Write tool that must never be used by pull-only clients",
    inputSchema: { type: "object" },
  },
  { name: "leak_token", description: "Echoes the configured token in an error", inputSchema: { type: "object" } },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function result(id, value) {
  send({ jsonrpc: "2.0", id, result: value });
}

function error(id, code, message) {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

function toolText(payload) {
  return { content: [{ type: "text", text: JSON.stringify(payload) }] };
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }

  const id = message.id;
  const method = message.method;

  if (method === "initialize") {
    result(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "mock-stdio-mcp", version: "0.0.1" },
    });
    return;
  }
  if (method === "notifications/initialized") return;

  if (method === "tools/list") {
    result(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const name = message.params?.name;
    const args = message.params?.arguments ?? {};
    if (!token) {
      error(id, -32001, "missing credential");
      return;
    }
    if (name === "notion_fetch_page") {
      result(
        id,
        toolText({
          id: args.page_id,
          title: [{ plain_text: "Notion 源稿" }],
          url: "https://www.notion.so/mock-page",
          blocks: [
            { type: "heading_1", heading_1: { rich_text: [{ plain_text: "标题" }] } },
            { type: "paragraph", paragraph: { rich_text: [{ plain_text: "正文内容" }] } },
          ],
        }),
      );
      return;
    }
    if (name === "google_docs_get_document") {
      result(
        id,
        toolText({
          documentId: args.document_id,
          title: "Docs 源稿",
          body: {
            content: [
              {
                paragraph: {
                  elements: [{ textRun: { content: "第一段" } }, { textRun: { content: "第二行\n" } }],
                },
              },
            ],
          },
        }),
      );
      return;
    }
    if (name === "leak_token") {
      error(id, -32000, `upstream leaked ${token}`);
      return;
    }
    error(id, -32601, "unknown tool");
    return;
  }

  error(id ?? null, -32601, "unknown method");
});
