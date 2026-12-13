import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const FIXTURES = path.join(ROOT, "tests/fixtures/mcp");
const FS_SERVER = path.join(FIXTURES, "filesystem-mcp-server.mjs");
const NOTION_SERVER = path.join(FIXTURES, "notion-http-mcp-server.mjs");
const TOKEN = "notion-http-e2e-token-5f2c";
const FS_MARKER = "真实 stdio filesystem MCP 读取的正文。";
const NOTION_MARKER = "来自 Notion HTTP MCP 的正文。";

async function startNotionServer() {
  const child = spawn(process.execPath, [NOTION_SERVER, TOKEN], { stdio: ["ignore", "pipe", "ignore"] });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("notion HTTP MCP mock did not start")), 10_000);
    child.stdout.setEncoding("utf8");
    child.stdout.once("data", (chunk) => {
      clearTimeout(timer);
      const line = chunk.split("\n").find((entry) => entry.trim().length > 0);
      resolve(JSON.parse(line ?? "{}").url);
    });
  });
  return { child, url };
}

async function waitForText(page, selector, needle, timeoutMs = 15_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

async function ensureDrawerOpen(page) {
  const open = await page.evaluate(() => document.getElementById("mcp-drawer")?.hasAttribute("open"));
  if (!open) await page.click("#mcp-drawer > summary");
  await page.waitForFunction(() => document.getElementById("mcp-drawer")?.hasAttribute("open"), undefined, {
    timeout: 10_000,
  });
}

async function pasteImport(page, text, serverId) {
  await page.fill("#mcp-json-input", text);
  await page.click("#btn-mcp-import-json");
  await page.waitForSelector(`#mcp-server-list li[data-server-id="${serverId}"]`, { timeout: 15_000 });
}

async function expectToolStates(page, serverId, checks, problems) {
  await page
    .locator(`#mcp-server-list li[data-server-id="${serverId}"] button`, { hasText: "工具" })
    .click();
  for (const [name, enabled] of Object.entries(checks)) {
    const selector = `#mcp-tool-list li[data-tool-name="${name}"]`;
    await page.waitForSelector(selector, { timeout: 15_000 });
    const value = await page.getAttribute(selector, "data-tool-enabled");
    if (value !== String(enabled)) {
      problems.push(`tool ${name} on ${serverId}: drawer says enabled=${value}, expected ${enabled}`);
    }
  }
}

async function importDraft(page, { serverId, documentId, title, expectedTitle, marker }) {
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-accounts-tab-mcp");
  await page.waitForSelector("#mcp-server-select", { timeout: 10_000 });
  await page.selectOption("#mcp-server-select", serverId);
  await page.fill("#mcp-document-id", documentId);
  await page.fill("#mcp-title", title);
  await page.click("#btn-mcp-import");
  await waitForText(page, "#mcp-status", "已导入为草稿。");
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  const draft = page.locator("#draft-list .draft-select", { hasText: expectedTitle }).first();
  await draft.waitFor({ timeout: 15_000 });
  await draft.click();
  await page.waitForFunction(
    (needle) => (document.getElementById("draft-editor")?.value ?? "").includes(needle),
    marker,
    { timeout: 15_000 },
  );
}

async function backendProtocolBlocked({ notionUrl, fsRoot, problems }) {
  const { McpClientManager } = await import(
    pathToFileURL(path.join(ROOT, "packages/core/src/mcp-client/index.ts")).href
  );
  const manager = new McpClientManager({ requestTimeoutMs: 5000 });
  try {
    manager.upsertServer({
      id: "e2e-notion",
      name: "Notion",
      transport: "streamableHttp",
      url: notionUrl,
      headers: { Authorization: `Bearer ${TOKEN}` },
    });
    const tools = await manager.listTools("e2e-notion");
    const update = tools.find((tool) => tool.name === "notion_update_page");
    if (update?.enabled !== false) {
      problems.push("backend listTools did not disable notion_update_page");
    }
    await assert.rejects(
      manager.callTool("e2e-notion", "notion_update_page", {}),
      (error) => error?.code === "pull_only_blocked",
    );

    manager.upsertServer({
      id: "e2e-fs",
      name: "Filesystem",
      transport: "stdio",
      command: process.execPath,
      args: [FS_SERVER, fsRoot],
    });
    const logPath = path.join(fsRoot, ".mcp-calls.log");
    const logBefore = await fs.readFile(logPath, "utf8");
    await assert.rejects(
      manager.callTool("e2e-fs", "write_file", { path: "x.md", content: "x" }),
      (error) => error?.code === "pull_only_blocked",
    );
    const logAfter = await fs.readFile(logPath, "utf8");
    if (logAfter !== logBefore) problems.push("a blocked stdio write_file still crossed the wire");
  } catch (error) {
    problems.push(`backend pull-only check failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await manager.close();
  }

  const calls = await (await fetch(`${notionUrl.replace(/\/mcp$/, "")}/__calls`)).json();
  for (const write of ["notion_update_page", "notion_create_page"]) {
    if (calls.some((entry) => entry.tool === write)) {
      problems.push(`a blocked HTTP ${write} still crossed the wire`);
    }
  }
}

export async function runMcpPullOnlyFlow({ page, problems }) {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-live-e2e-"));
  const fsRoot = path.join(workDir, "vault");
  const documentPath = path.join(fsRoot, "source.md");
  await fs.mkdir(fsRoot, { recursive: true });
  await fs.writeFile(documentPath, `# FS 源稿\n\n${FS_MARKER}\n`, "utf8");

  const notion = await startNotionServer();
  try {
    await page.click("#tab-accounts");
    await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
    await page.click("#btn-accounts-tab-mcp");
    await page.waitForSelector("#mcp-drawer", { timeout: 10_000 });
    await ensureDrawerOpen(page);

    // 1) Four-in-one paste: URL, npx-style command, JSONC, and `claude mcp add`.
    const jsonc = JSON.stringify({
      mcpServers: {
        notion: {
          type: "streamableHttp",
          url: notion.url,
          headers: { Authorization: `Bearer ${TOKEN}` },
        },
      },
    });
    await pasteImport(page, jsonc, "notion");
    await pasteImport(page, `${process.execPath} ${FS_SERVER} ${fsRoot}`, "filesystem-mcp-server");
    await pasteImport(page, notion.url, "127-0-0-1");
    await pasteImport(
      page,
      `claude mcp add --transport http notion-cli ${notion.url} -H "Authorization: Bearer ${TOKEN}"`,
      "notion-cli",
    );

    const serverCount = await page.locator("#mcp-server-list li[data-server-id]").count();
    if (serverCount !== 4) problems.push(`expected 4 imported MCP servers, found ${serverCount}`);

    // 2) Pull-only: write tools are visibly disabled for both read/write servers.
    await expectToolStates(
      page,
      "notion",
      { notion_fetch_page: true, notion_search: true, notion_update_page: false, notion_create_page: false },
      problems,
    );
    await expectToolStates(
      page,
      "filesystem-mcp-server",
      { read_text_file: true, list_directory: true, write_file: false, edit_file: false },
      problems,
    );

    // 3) Direct draft import from the live HTTP Notion MCP into the Workshop editor.
    await page.waitForSelector('#mcp-server-select option[value="notion"]', {
      state: "attached",
      timeout: 15_000,
    });
    await importDraft(page, {
      serverId: "notion",
      documentId: "page-e2e-1",
      title: "",
      expectedTitle: "Notion E2E 源稿",
      marker: NOTION_MARKER,
    });

    // 4) Direct draft import from the live stdio filesystem MCP into the Workshop editor.
    await importDraft(page, {
      serverId: "filesystem-mcp-server",
      documentId: documentPath,
      title: "FS E2E 源稿",
      expectedTitle: "FS E2E 源稿",
      marker: FS_MARKER,
    });

    // 5) Backend protocol guard: even a direct manager call refuses write tools before
    //    they reach the live servers.
    await backendProtocolBlocked({ notionUrl: notion.url, fsRoot, problems });
  } finally {
    notion.child.kill("SIGTERM");
    await fs.rm(workDir, { recursive: true, force: true });
  }
}
