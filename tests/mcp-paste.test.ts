import assert from "node:assert/strict";
import test from "node:test";
import {
  detectMcpPasteFormat,
  parseMcpPaste,
} from "../packages/core/src/mcp-client/bot-tool-paste.ts";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import { serializeMcpServers } from "../packages/core/src/mcp-client/config.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";

const AUTH_SECRET = "Bearer ntn_live_paste_secret_1234";
const GOOGLE_SECRET = "ya29.paste-google-token";

function invalidPaste(text: string): void {
  assert.throws(
    () => parseMcpPaste(text),
    (error: unknown) => error instanceof McpClientError && error.code === "invalid_config",
    text,
  );
}

test("detectMcpPasteFormat classifies url, command, JSONC and claude mcp add pastes", () => {
  assert.equal(detectMcpPasteFormat("https://mcp.notion.com/mcp"), "url");
  assert.equal(detectMcpPasteFormat("npx -y @modelcontextprotocol/server-filesystem /docs"), "command");
  assert.equal(detectMcpPasteFormat('{ "mcpServers": {} }'), "jsonc");
  assert.equal(detectMcpPasteFormat('// note\n{ "mcpServers": {} }'), "jsonc");
  assert.equal(
    detectMcpPasteFormat("claude mcp add notion https://mcp.notion.com/mcp"),
    "claude-cli",
  );
});

test("a bare URL paste becomes a streamable HTTP server named after its host", () => {
  const result = parseMcpPaste("  https://mcp.notion.com/mcp  ");
  assert.equal(result.format, "url");
  assert.equal(result.configs.length, 1);
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.id, "notion-com");
  assert.equal(config.name, "notion-com");
  assert.equal(config.transport, "streamableHttp");
  assert.equal(config.url, "https://mcp.notion.com/mcp");
  assert.deepEqual(result.extracted, []);
});

test("an npx command paste becomes a stdio server named after the package", () => {
  const result = parseMcpPaste(
    "npx -y @modelcontextprotocol/server-filesystem /Users/me/Docs",
  );
  assert.equal(result.format, "command");
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.id, "server-filesystem");
  assert.equal(config.transport, "stdio");
  assert.equal(config.command, "npx");
  assert.deepEqual(config.args, [
    "-y",
    "@modelcontextprotocol/server-filesystem",
    "/Users/me/Docs",
  ]);
});

test("Windows backslash command pastes keep full paths and derive the server id", () => {
  const unquoted = parseMcpPaste(
    "C:\\hostedtoolcache\\windows\\node\\24.1.0\\x64\\node.exe D:\\a\\MediaDesk\\tests\\fixtures\\mcp\\filesystem-mcp-server.mjs /tmp",
  );
  assert.equal(unquoted.format, "command");
  const unquotedConfig = unquoted.configs[0];
  assert.ok(unquotedConfig);
  assert.equal(unquotedConfig.command, "C:\\hostedtoolcache\\windows\\node\\24.1.0\\x64\\node.exe");
  assert.deepEqual(unquotedConfig.args, [
    "D:\\a\\MediaDesk\\tests\\fixtures\\mcp\\filesystem-mcp-server.mjs",
    "/tmp",
  ]);
  assert.equal(unquotedConfig.id, "filesystem-mcp-server");

  const quoted = parseMcpPaste(
    '"C:\\Program Files\\nodejs\\node.exe" "D:\\My Projects\\filesystem-mcp-server.mjs" /tmp',
  );
  const quotedConfig = quoted.configs[0];
  assert.ok(quotedConfig);
  assert.equal(quotedConfig.command, "C:\\Program Files\\nodejs\\node.exe");
  assert.deepEqual(quotedConfig.args, ["D:\\My Projects\\filesystem-mcp-server.mjs", "/tmp"]);
  assert.equal(quotedConfig.id, "filesystem-mcp-server");
});

test("a JSONC paste tolerates comments, trailing commas and embedded URLs", () => {
  const document = `{
    // Pull-only Notion server
    "mcpServers": {
      "notion": {
        "type": "streamableHttp",
        "url": "https://mcp.notion.com/mcp", // the // must survive
        "headers": { "Authorization": "${AUTH_SECRET}", },
      },
      /* filesystem */
      "filesystem": {
        "command": "npx",
        "args": ["-y", "@modelcontextprotocol/server-filesystem", "/docs"],
      },
    },
  }`;
  const result = parseMcpPaste(document);
  assert.equal(result.format, "jsonc");
  assert.equal(result.configs.length, 2);
  const notion = result.configs.find((config) => config.id === "notion");
  assert.ok(notion);
  assert.equal(notion.url, "https://mcp.notion.com/mcp");
  assert.equal(notion.headers?.Authorization, AUTH_SECRET);
  const filesystem = result.configs.find((config) => config.id === "filesystem");
  assert.ok(filesystem);
  assert.equal(filesystem.transport, "stdio");
});

test("a claude mcp add HTTP paste keeps headers and maps the http transport", () => {
  const result = parseMcpPaste(
    `claude mcp add --transport http notion https://mcp.notion.com/mcp -H "Authorization: ${AUTH_SECRET}"`,
  );
  assert.equal(result.format, "claude-cli");
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.id, "notion");
  assert.equal(config.transport, "http");
  assert.equal(config.url, "https://mcp.notion.com/mcp");
  assert.equal(config.headers?.Authorization, AUTH_SECRET);
});

test("a claude mcp add stdio paste captures -- args and repeated env flags", () => {
  const result = parseMcpPaste(
    "claude mcp add filesystem -e ROOT=/Users/me/Docs -e DEBUG=0 -- npx -y @modelcontextprotocol/server-filesystem /Users/me/Docs",
  );
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.id, "filesystem");
  assert.equal(config.transport, "stdio");
  assert.equal(config.command, "npx");
  assert.deepEqual(config.args, [
    "-y",
    "@modelcontextprotocol/server-filesystem",
    "/Users/me/Docs",
  ]);
  assert.deepEqual(config.env, { ROOT: "/Users/me/Docs", DEBUG: "0" });
});

test("a claude mcp add sse paste infers sse for an explicit transport", () => {
  const result = parseMcpPaste(
    "claude mcp add --transport sse linear https://mcp.linear.app/sse",
  );
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.transport, "sse");
  assert.equal(config.url, "https://mcp.linear.app/sse");
});

test("parseMcpPaste scrubs JSONC secrets into the vault automatically", () => {
  const vault = new LocalCredentialVault("paste-passphrase");
  const result = parseMcpPaste(
    JSON.stringify({
      mcpServers: {
        notion: {
          type: "streamableHttp",
          url: "https://mcp.notion.com/mcp",
          headers: { Authorization: AUTH_SECRET, "Content-Type": "application/json" },
        },
        gdocs: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-gdrive"],
          env: { GOOGLE_OAUTH_TOKEN: GOOGLE_SECRET, PLAIN_SETTING: "keep-me" },
        },
      },
    }),
    vault,
  );

  const notion = result.configs.find((config) => config.id === "notion");
  const gdocs = result.configs.find((config) => config.id === "gdocs");
  assert.ok(notion);
  assert.ok(gdocs);
  assert.equal(notion.headers?.Authorization, "${vault:mcp:notion:Authorization}");
  assert.equal(notion.headers?.["Content-Type"], "application/json");
  assert.equal(gdocs.env?.GOOGLE_OAUTH_TOKEN, "${vault:mcp:gdocs:GOOGLE_OAUTH_TOKEN}");
  assert.equal(gdocs.env?.PLAIN_SETTING, "keep-me");

  assert.equal(vault.getSecret("mcp:notion:Authorization"), AUTH_SECRET);
  assert.equal(vault.getSecret("mcp:gdocs:GOOGLE_OAUTH_TOKEN"), GOOGLE_SECRET);
  assert.deepEqual(result.extracted, [
    { serverId: "notion", fields: ["Authorization"] },
    { serverId: "gdocs", fields: ["GOOGLE_OAUTH_TOKEN"] },
  ]);

  const persisted = serializeMcpServers(result.configs);
  assert.ok(!persisted.includes(AUTH_SECRET));
  assert.ok(!persisted.includes(GOOGLE_SECRET));
});

test("parseMcpPaste scrubs claude mcp add env and header secrets into the vault", () => {
  const vault = new LocalCredentialVault("paste-passphrase");
  const result = parseMcpPaste(
    `claude mcp add notion -e "NOTION_API_KEY=${AUTH_SECRET}" -H "Authorization: Bearer ${AUTH_SECRET}" --transport http https://mcp.notion.com/mcp`,
    vault,
  );
  const [config] = result.configs;
  assert.ok(config);
  assert.equal(config.env?.NOTION_API_KEY, "${vault:mcp:notion:NOTION_API_KEY}");
  assert.equal(config.headers?.Authorization, "${vault:mcp:notion:Authorization}");
  assert.equal(vault.getSecret("mcp:notion:NOTION_API_KEY"), AUTH_SECRET);
  assert.deepEqual(result.extracted, [
    { serverId: "notion", fields: ["NOTION_API_KEY", "Authorization"] },
  ]);
});

test("malformed pastes raise a single invalid_config error", () => {
  invalidPaste("");
  invalidPaste("ftp://example.test/mcp");
  invalidPaste('claude mcp add --transport http notion"');
  invalidPaste("claude mcp add");
  invalidPaste("claude mcp add --transport grpc notion https://example.test/mcp");
  invalidPaste("claude mcp add --transport http notion not-a-url");
  invalidPaste('{ "mcpServers": { "bad": { "command": "" } } }');
});
