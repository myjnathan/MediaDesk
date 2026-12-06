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

import { AUTH_SECRET, GOOGLE_SECRET, baseConfig } from "./helpers/mcp-config-harness.ts";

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

