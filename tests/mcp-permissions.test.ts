import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { persistMcpConfigs } from "../apps/desktop/src/main/mcp-config-file.ts";
import { MCP_SERVERS_FILE } from "../packages/core/src/mcp-client/config.ts";
import { baseConfig } from "./helpers/mcp-config-harness.ts";

const posix = process.platform !== "win32";
const leftoverTemps = async (dir: string) =>
  (await fs.readdir(dir)).filter((name) => name.endsWith(".tmp"));

test("persistMcpConfigs creates mcp-servers.json with 0600 mode and no temp files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-perm-create-"));
  try {
    const filePath = persistMcpConfigs(dir, [baseConfig()]);
    assert.equal(filePath, path.join(dir, MCP_SERVERS_FILE));
    if (posix) {
      const mode = (await fs.stat(filePath)).mode & 0o777;
      assert.equal(mode, 0o600);
      assert.equal(mode & 0o077, 0);
    }
    assert.deepEqual(await leftoverTemps(dir), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("persistMcpConfigs replaces a world-readable config with 0600 and leaves no temp files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-perm-replace-"));
  try {
    const filePath = path.join(dir, MCP_SERVERS_FILE);
    await fs.writeFile(filePath, JSON.stringify({ mcpServers: {} }), "utf8");
    if (posix) await fs.chmod(filePath, 0o644);
    if (posix) assert.equal((await fs.stat(filePath)).mode & 0o777, 0o644);

    const replaced = persistMcpConfigs(dir, [
      baseConfig({ url: "https://mcp.notion.com/mcp?v=2" }),
    ]);
    assert.equal(replaced, filePath);
    assert.deepEqual(JSON.parse(await fs.readFile(replaced, "utf8")), [
      baseConfig({ url: "https://mcp.notion.com/mcp?v=2" }),
    ]);
    if (posix) {
      const mode = (await fs.stat(replaced)).mode & 0o777;
      assert.equal(mode, 0o600);
      assert.equal(mode & 0o077, 0);
    }
    assert.deepEqual(await leftoverTemps(dir), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("persistMcpConfigs forces 0600 even under a restrictive process umask", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "md-mcp-perm-umask-"));
  const previous = process.umask(0o777);
  try {
    const filePath = persistMcpConfigs(dir, [baseConfig()]);
    if (posix) assert.equal((await fs.stat(filePath)).mode & 0o777, 0o600);
    assert.deepEqual(await leftoverTemps(dir), []);
  } finally {
    process.umask(previous);
    await fs.rm(dir, { recursive: true, force: true });
  }
});
