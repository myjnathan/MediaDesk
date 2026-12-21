import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { McpClientError } from "../packages/core/src/mcp-client/errors.ts";
import { StdioMcpTransport } from "../packages/core/src/mcp-client/stdio-transport.ts";
import type { McpServerConfig } from "../packages/core/src/mcp-client/types.ts";

const PROBE_SCRIPT = fileURLToPath(new URL("./fixtures/mcp/env-probe.mjs", import.meta.url));
const FAST_TIMEOUT = { fetchImpl: globalThis.fetch, requestTimeoutMs: 5000 };

function probeConfig(overrides: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: "probe",
    name: "Env Probe",
    transport: "stdio",
    command: process.execPath,
    args: [PROBE_SCRIPT],
    ...overrides,
  };
}

async function readChildEnv(transport: StdioMcpTransport): Promise<Record<string, string>> {
  const result = (await transport.request("initialize")) as { env?: Record<string, string> };
  assert.ok(result && typeof result.env === "object", "probe did not report env");
  return result.env as Record<string, string>;
}

test("stdio child env excludes unrelated parent variables and keeps explicit config env and token", async (t) => {
  const parentSecret = "v01-parent-env-secret-sentinel";
  const token = "v01-stdio-token-sentinel-0001";
  process.env.MEDIA_DESK_PARENT_SECRET_V01 = parentSecret;
  t.after(() => {
    delete process.env.MEDIA_DESK_PARENT_SECRET_V01;
  });

  const transport = new StdioMcpTransport(
    probeConfig({ env: { EXPLICIT_FLAG: "explicit-visible-value" } }),
    { token },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  const env = await readChildEnv(transport);
  assert.equal(
    Object.prototype.hasOwnProperty.call(env, "MEDIA_DESK_PARENT_SECRET_V01"),
    false,
    "unrelated parent env variable leaked into child",
  );
  assert.ok(!Object.values(env).includes(parentSecret), "unrelated parent secret value visible in child");
  assert.equal(env.EXPLICIT_FLAG, "explicit-visible-value");
  assert.ok(env.MCP_TOKEN === token, "injected token missing from child env");
  if (typeof process.env.PATH === "string") {
    assert.ok(env.PATH === process.env.PATH, "startup PATH missing from child env");
  }
});

test("stdio child env removes the token key when the token is revoked", async (t) => {
  const parentStale = "v01-parent-stale-token-sentinel";
  const configStale = "v01-config-stale-token-sentinel";
  process.env.MCP_TOKEN = parentStale;
  t.after(() => {
    delete process.env.MCP_TOKEN;
  });

  const transport = new StdioMcpTransport(
    probeConfig({ env: { MCP_TOKEN: configStale, KEEP_FLAG: "kept" } }),
    { token: null },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  const env = await readChildEnv(transport);
  assert.equal(
    Object.prototype.hasOwnProperty.call(env, "MCP_TOKEN"),
    false,
    "revoked token key remained in child env",
  );
  assert.equal(env.KEEP_FLAG, "kept");
  assert.ok(!Object.values(env).includes(parentStale), "parent stale token leaked");
  assert.ok(!Object.values(env).includes(configStale), "config stale token leaked");
});

test("stdio child env removes a custom tokenEnv key after revocation even when inherited", async (t) => {
  const parentStale = "v01-parent-custom-token-sentinel";
  const configStale = "v01-config-custom-token-sentinel";
  process.env.CUSTOM_MCP_TOKEN = parentStale;
  t.after(() => {
    delete process.env.CUSTOM_MCP_TOKEN;
  });

  const transport = new StdioMcpTransport(
    probeConfig({
      tokenEnv: "CUSTOM_MCP_TOKEN",
      env: { CUSTOM_MCP_TOKEN: configStale },
    }),
    { token: "" },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  const env = await readChildEnv(transport);
  assert.equal(
    Object.prototype.hasOwnProperty.call(env, "CUSTOM_MCP_TOKEN"),
    false,
    "revoked custom token key remained in child env",
  );
  assert.ok(!Object.values(env).includes(parentStale), "parent custom token leaked");
  assert.ok(!Object.values(env).includes(configStale), "config custom token leaked");
});

test("win32 child env deduplicates case-insensitive keys and preserves native casing", async () => {
  const helpers = (await import(
    "../packages/core/src/mcp-client/transport-helpers.ts"
  )) as {
    buildChildEnv?: (input: Record<string, unknown>) => Record<string, string>;
  };
  assert.equal(typeof helpers.buildChildEnv, "function", "buildChildEnv helper missing");

  const env = helpers.buildChildEnv!({
    platform: "win32",
    parentEnv: {
      SystemRoot: "C:\\Windows",
      Path: "C:\\Windows\\System32",
      SECRET_PARENT_TOKEN: "v01-parent-win32-secret",
    },
    configEnv: {
      path: "D:\\tools",
      MCP_TOKEN: "v01-stale-config-token",
      ONLY_EXPLICIT: "yes",
    },
    tokenEnv: "MCP_TOKEN",
    token: null,
  });

  const pathKeys = Object.keys(env).filter((key) => key.toLowerCase() === "path");
  assert.deepEqual(pathKeys, ["path"], "win32 path override left duplicate keys");
  assert.equal(env.path, "D:\\tools");
  assert.equal(env.SystemRoot, "C:\\Windows");
  assert.equal(env.ONLY_EXPLICIT, "yes");
  assert.equal(
    Object.keys(env).some((key) => key.toLowerCase() === "mcp_token"),
    false,
    "win32 revoked token key remained",
  );
  assert.equal(
    Object.keys(env).some((key) => key.toLowerCase() === "secret_parent_token"),
    false,
    "win32 non-whitelisted parent variable leaked",
  );
});

test("win32 child env replaces an existing token key case-insensitively", async () => {
  const helpers = (await import(
    "../packages/core/src/mcp-client/transport-helpers.ts"
  )) as {
    buildChildEnv?: (input: Record<string, unknown>) => Record<string, string>;
  };
  assert.equal(typeof helpers.buildChildEnv, "function", "buildChildEnv helper missing");
  const token = "v01-win32-token-sentinel-0002";
  const env = helpers.buildChildEnv!({
    platform: "win32",
    parentEnv: { Path: "C:\\Windows\\System32" },
    configEnv: { mcp_token: "v01-old-token" },
    tokenEnv: "MCP_TOKEN",
    token,
  });
  const tokenKeys = Object.keys(env).filter((key) => key.toLowerCase() === "mcp_token");
  assert.equal(tokenKeys.length, 1, "win32 token injection left duplicate keys");
  assert.ok(env[tokenKeys[0]] === token, "win32 token not injected");
  assert.deepEqual(
    Object.keys(env).filter((key) => key.toLowerCase() === "path"),
    ["Path"],
    "win32 native path casing was not preserved",
  );
});

test("stdio child env strips a config MCP_TOKEN when token is null and tokenEnv is omitted", async (t) => {
  const previous = process.env.MCP_TOKEN;
  delete process.env.MCP_TOKEN;
  t.after(() => {
    if (previous === undefined) delete process.env.MCP_TOKEN;
    else process.env.MCP_TOKEN = previous;
  });

  const stale = "v01-clean-parent-config-token-sentinel";
  const transport = new StdioMcpTransport(
    probeConfig({ env: { MCP_TOKEN: stale, KEEP_FLAG: "kept" } }),
    { token: null },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  const env = await readChildEnv(transport);
  assert.equal(
    Object.prototype.hasOwnProperty.call(env, "MCP_TOKEN"),
    false,
    "config MCP_TOKEN survived with a clean parent env and no tokenEnv",
  );
  assert.ok(!Object.values(env).includes(stale), "stale config token leaked into child env");
  assert.equal(env.KEEP_FLAG, "kept");
});

test("buildChildEnv strips config MCP_TOKEN with clean parentEnv and omitted tokenEnv", async () => {
  const helpers = (await import(
    "../packages/core/src/mcp-client/transport-helpers.ts"
  )) as {
    buildChildEnv?: (input: Record<string, unknown>) => Record<string, string>;
  };
  assert.equal(typeof helpers.buildChildEnv, "function", "buildChildEnv helper missing");
  const env = helpers.buildChildEnv!({
    platform: "darwin",
    parentEnv: { PATH: "/usr/bin" },
    configEnv: { MCP_TOKEN: "v01-clean-parent-config-token", KEEP_FLAG: "kept" },
    token: null,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(env, "MCP_TOKEN"), false);
  assert.equal(env.KEEP_FLAG, "kept");
});

test("win32 child env strips config mcp_token with omitted tokenEnv and token null", async () => {
  const helpers = (await import(
    "../packages/core/src/mcp-client/transport-helpers.ts"
  )) as {
    buildChildEnv?: (input: Record<string, unknown>) => Record<string, string>;
  };
  assert.equal(typeof helpers.buildChildEnv, "function", "buildChildEnv helper missing");
  const env = helpers.buildChildEnv!({
    platform: "win32",
    parentEnv: { Path: "C:\\Windows\\System32" },
    configEnv: { mcp_token: "v01-win32-config-token", ONLY_EXPLICIT: "yes" },
    token: null,
  });
  assert.equal(
    Object.keys(env).some((key) => key.toLowerCase() === "mcp_token"),
    false,
    "win32 config mcp_token survived revocation",
  );
  assert.equal(env.ONLY_EXPLICIT, "yes");
});

test("config env undefined entries are removed from child env", async () => {
  const helpers = (await import(
    "../packages/core/src/mcp-client/transport-helpers.ts"
  )) as {
    buildChildEnv?: (input: Record<string, unknown>) => Record<string, string>;
  };
  assert.equal(typeof helpers.buildChildEnv, "function", "buildChildEnv helper missing");
  const env = helpers.buildChildEnv!({
    platform: "darwin",
    parentEnv: { PATH: "/usr/bin", HOME: "/home/tester" },
    configEnv: { PATH: undefined },
    token: null,
  });
  assert.equal(Object.prototype.hasOwnProperty.call(env, "PATH"), false);
  assert.equal(env.HOME, "/home/tester");
});

test("stdio rpc errors redact sensitive env values without mangling non-sensitive ones", async (t) => {
  const token = "v01-rpc-token-sentinel-0003";
  const apiKey = "v01-config-sensitive-value-0003";
  const transport = new StdioMcpTransport(
    probeConfig({
      env: { API_KEY: apiKey, APP_REGION: "UTF-8", APP_BIN: "/usr/bin" },
    }),
    { token },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  await assert.rejects(
    transport.request("echo/error", {
      detail: `token=${token} key=${apiKey} region=UTF-8 bin=/usr/bin`,
    }),
    (error: unknown) => {
      assert.ok(error instanceof McpClientError);
      assert.equal(error.code, "rpc_error");
      assert.ok(error.message.includes("[redacted]"), "rpc error was not redacted");
      assert.ok(!error.message.includes(token), "token leaked in rpc error");
      assert.ok(!error.message.includes(apiKey), "sensitive env value leaked in rpc error");
      assert.ok(error.message.includes("UTF-8"), "non-sensitive value was mangled");
      assert.ok(error.message.includes("/usr/bin"), "non-sensitive path was mangled");
      return true;
    },
  );
});

test("stdio timeout errors redact secrets embedded in the request method", async (t) => {
  const token = "v01-timeout-token-sentinel-0004";
  const transport = new StdioMcpTransport(
    probeConfig(),
    { token },
    { fetchImpl: globalThis.fetch, requestTimeoutMs: 80 },
  );
  t.after(() => transport.close());

  await assert.rejects(
    transport.request(`hang/${token}`),
    (error: unknown) => {
      assert.ok(error instanceof McpClientError);
      assert.equal(error.code, "timeout");
      assert.ok(error.message.includes("[redacted]"), "timeout message was not redacted");
      assert.ok(!error.message.includes(token), "token leaked in timeout message");
      return true;
    },
  );
});

test("stdio spawn failures redact secrets from the command path", async () => {
  const token = "v01-spawn-token-sentinel-0005";
  const transport = new StdioMcpTransport(
    probeConfig({ command: `/nonexistent/${token}/mcp-binary` }),
    { token },
    FAST_TIMEOUT,
  );
  try {
    await assert.rejects(transport.request("initialize"), (error: unknown) => {
      assert.ok(error instanceof McpClientError);
      assert.equal(error.code, "spawn_failed");
      assert.ok(error.message.includes("[redacted]"), "spawn_failed message was not redacted");
      assert.ok(!error.message.includes(token), "token leaked in spawn_failed message");
      return true;
    });
  } finally {
    transport.close();
  }
});

test("stdio stderr diagnostics are captured and redacted on process exit", async (t) => {
  const token = "v01-stderr-token-sentinel-0006";
  const apiKey = "v01-stderr-sensitive-value-0006";
  const transport = new StdioMcpTransport(
    probeConfig({ env: { SERVICE_API_KEY: apiKey } }),
    { token },
    FAST_TIMEOUT,
  );
  t.after(() => transport.close());

  await assert.rejects(
    transport.request("crash/with-stderr", {
      text: `stderr token=${token} key=${apiKey}\n`,
    }),
    (error: unknown) => {
      assert.ok(error instanceof McpClientError);
      assert.ok(error.message.includes("[redacted]"), "stderr diagnostic was not captured/redacted");
      assert.ok(!error.message.includes(token), "token leaked in stderr diagnostic");
      assert.ok(!error.message.includes(apiKey), "sensitive env value leaked in stderr diagnostic");
      return true;
    },
  );
});
