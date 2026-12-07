import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { parseMcpPaste } from "../packages/core/src/mcp-client/bot-tool-paste.ts";
import { parseMcpServersDocument } from "../packages/core/src/mcp-client/config.ts";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import { McpClientManager } from "../packages/core/src/mcp-client/manager.ts";
import { resolvePreset } from "../packages/core/src/mcp-client/presets.ts";

const FIXTURES = path.dirname(fileURLToPath(import.meta.url));
const FS_SERVER = path.join(FIXTURES, "fixtures/mcp/filesystem-mcp-server.mjs");
const NOTION_SERVER = path.join(FIXTURES, "fixtures/mcp/notion-http-mcp-server.mjs");
const NOTION_TOKEN = "notion-http-token-sentinel-77c1";
const NOTION_MARKER = "来自 Notion HTTP MCP 的正文。";
const FS_MARKER = "# FS 源稿\n\n真实 stdio filesystem MCP 读取的正文。";

async function startNotionHttp(t: TestContext): Promise<{ url: string; calls(): Promise<Array<{ method: string; tool: string | null }>>; child: ChildProcess }> {
  const child = spawn(process.execPath, [NOTION_SERVER, NOTION_TOKEN], { stdio: ["ignore", "pipe", "ignore"] });
  t.after(() => child.kill("SIGTERM"));
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("notion mock did not announce its url")), 8000);
    child.stdout!.setEncoding("utf8");
    child.stdout!.once("data", (chunk: string) => {
      clearTimeout(timer);
      const first = chunk.split("\n").find((line) => line.trim().length > 0);
      resolve((JSON.parse(first ?? "{}") as { url: string }).url);
    });
  });
  const calls = async () =>
    (await (await fetch(`${url.replace(/\/mcp$/, "")}/__calls`)).json()) as Array<{
      method: string;
      tool: string | null;
    }>;
  return { url, calls, child };
}

async function makeFsRoot(t: TestContext): Promise<{ root: string; document: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-fs-live-"));
  t.after(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });
  const document = path.join(root, "source.md");
  await fs.writeFile(document, FS_MARKER, "utf8");
  return { root, document };
}

test("live MCP servers: initialize, tools/list and pull-only draft import over stdio + HTTP", async (t) => {
  const notion = await startNotionHttp(t);
  const fsSource = await makeFsRoot(t);
  const manager = new McpClientManager({ requestTimeoutMs: 5000 });
  t.after(async () => {
    await manager.close();
  });

  manager.registerServer({
    id: "notion",
    name: "Notion",
    transport: "streamableHttp",
    url: notion.url,
    headers: { Authorization: `Bearer ${NOTION_TOKEN}` },
  });
  manager.registerServer({
    id: "filesystem-mcp-server",
    name: "Filesystem",
    transport: "stdio",
    command: process.execPath,
    args: [FS_SERVER, fsSource.root],
  });

  const notionTools = await manager.listTools("notion");
  const notionByName = new Map(notionTools.map((tool) => [tool.name, tool]));
  assert.equal(notionByName.get("notion_fetch_page")?.enabled, true);
  assert.equal(notionByName.get("notion_search")?.enabled, true);
  assert.equal(notionByName.get("notion_update_page")?.enabled, false);
  assert.equal(notionByName.get("notion_create_page")?.enabled, false);

  const fsTools = await manager.listTools("filesystem-mcp-server");
  const fsByName = new Map(fsTools.map((tool) => [tool.name, tool]));
  assert.equal(fsByName.get("read_text_file")?.enabled, true);
  assert.equal(fsByName.get("list_directory")?.enabled, true);
  assert.equal(fsByName.get("write_file")?.enabled, false);
  assert.equal(fsByName.get("edit_file")?.enabled, false);

  const notionDraft = await manager.fetchDocumentAsDraft({
    serverId: "notion",
    documentId: "page-e2e-1",
  });
  assert.equal(notionDraft.source, "notion");
  assert.equal(notionDraft.title, "Notion E2E 源稿");
  assert.ok(notionDraft.markdown.includes(NOTION_MARKER));

  const fsDraft = await manager.fetchDocumentAsDraft({
    serverId: "filesystem-mcp-server",
    documentId: fsSource.document,
  });
  assert.equal(fsDraft.source, "filesystem");
  assert.equal(fsDraft.title, "source");
  assert.equal(fsDraft.markdown, FS_MARKER);

  const notionRequestsBefore = (await notion.calls()).length;
  await assert.rejects(manager.callTool("notion", "notion_update_page", {}), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "pull_only_blocked");
    return true;
  });
  const notionCalls = await notion.calls();
  assert.equal(notionCalls.length, notionRequestsBefore);
  assert.ok(!notionCalls.some((call) => call.tool === "notion_update_page"));
  assert.ok(!notionCalls.some((call) => call.tool === "notion_create_page"));

  const fsLogBefore = await fs.readFile(path.join(fsSource.root, ".mcp-calls.log"), "utf8");
  await assert.rejects(manager.callTool("filesystem-mcp-server", "write_file", {}), (error: unknown) => {
    assert.ok(error instanceof McpClientError);
    assert.equal(error.code, "pull_only_blocked");
    return true;
  });
  const fsLogAfter = await fs.readFile(path.join(fsSource.root, ".mcp-calls.log"), "utf8");
  assert.equal(fsLogAfter, fsLogBefore);
  assert.ok(fsLogAfter.split("\n").includes("read_text_file"));
  assert.ok(!fsLogAfter.includes("write_file"));
  assert.ok(!fsLogAfter.includes("edit_file"));
});

test("4-in-1 paste formats produce pull-capable configs for the live servers", () => {
  const urlPaste = parseMcpPaste("http://127.0.0.1:43123/mcp");
  assert.equal(urlPaste.format, "url");
  assert.equal(urlPaste.configs[0]?.transport, "streamableHttp");

  const q = (p: string) => (/\s/.test(p) ? `"${p}"` : p);
  const commandPaste = parseMcpPaste(`${q(process.execPath)} ${q(FS_SERVER)} /tmp`);
  assert.equal(commandPaste.format, "command");
  assert.equal(commandPaste.configs[0]?.transport, "stdio");
  assert.equal(commandPaste.configs[0]?.command, process.execPath);
  assert.ok(resolvePreset(undefined, commandPaste.configs[0]!.id, commandPaste.configs[0]!.name));

  const jsonc = parseMcpPaste(
    `{
      // Notion remote MCP
      "mcpServers": {
        "notion": { "type": "streamableHttp", "url": "http://127.0.0.1:43123/mcp" },
      },
    }`,
  );
  assert.equal(jsonc.format, "jsonc");
  assert.equal(jsonc.configs[0]?.id, "notion");
  assert.equal(resolvePreset(undefined, "notion", "notion")?.id, "notion");

  const claude = parseMcpPaste(
    `claude mcp add --transport http notion-cli http://127.0.0.1:43123/mcp -H "Authorization: Bearer ${NOTION_TOKEN}"`,
  );
  assert.equal(claude.format, "claude-cli");
  assert.equal(claude.configs[0]?.transport, "http");
  assert.equal(claude.configs[0]?.id, "notion-cli");

  const parsed = parseMcpServersDocument(
    JSON.stringify({ mcpServers: { fs: { type: "stdio", command: "node", preset: "filesystem" } } }),
  );
  assert.equal(parsed[0]?.preset, "filesystem");
});
