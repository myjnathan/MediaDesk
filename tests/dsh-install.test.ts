import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import {
  DSH_TOOL_NAMES,
  MEDIADESK_DEFAULT_SERVER_URL,
  buildDshAcpLaunchSpec,
  generateDshApiKey,
  installMediaDeskDshPlugin,
  loadMediaDeskPluginConfig,
  manifest,
  readDshConfig,
  resolveDshHome,
  resolveDshPaths,
  type DshPlugin,
} from "../packages/dsh-plugin/src/index.ts";

function tempDshHome(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-dsh-install-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return path.join(root, ".dsh");
}

test("$DSH_HOME discovery falls back to ~/.dsh and honors the environment", () => {
  assert.equal(
    resolveDshHome({ env: {}, homedir: "/home/creator" }),
    path.join("/home/creator", ".dsh"),
  );
  assert.equal(
    resolveDshHome({ env: { DSH_HOME: "  /opt/dsh  " }, homedir: "/home/creator" }),
    path.resolve("/opt/dsh"),
  );
  assert.equal(
    resolveDshHome({ env: { DSH_HOME: "relative/dsh" }, homedir: "/home/creator" }),
    path.resolve("relative/dsh"),
  );
});

test("resolveDshPaths lays the MediaDesk plugin out under the DSH home", () => {
  const paths = resolveDshPaths("/tmp/dsh-home");
  assert.equal(paths.configFile, path.join("/tmp/dsh-home", "config.json"));
  assert.equal(paths.pluginDir, path.join("/tmp/dsh-home", "plugins", "mediadesk"));
  assert.equal(paths.manifestFile, path.join(paths.pluginDir, "manifest.json"));
  assert.equal(paths.entryFile, path.join(paths.pluginDir, "index.mjs"));
});

test("installer configures a valid manifest + localhost API key without manual edits", async (t) => {
  const home = tempDshHome(t);
  const result = installMediaDeskDshPlugin({ dshHome: home });

  assert.match(result.apiKey, /^md_dsh_[0-9a-f]{48}$/);
  assert.equal(result.plugin.serverUrl, MEDIADESK_DEFAULT_SERVER_URL);
  assert.deepEqual(result.plugin.tools, [...DSH_TOOL_NAMES]);

  const manifestOnDisk = JSON.parse(fs.readFileSync(result.paths.manifestFile, "utf8")) as {
    tools: Array<{ name: string }>;
  };
  assert.deepEqual(manifestOnDisk, JSON.parse(JSON.stringify(manifest)));
  assert.deepEqual(
    manifestOnDisk.tools.map((tool) => tool.name),
    [...DSH_TOOL_NAMES],
  );

  const configOnDisk = JSON.parse(fs.readFileSync(result.paths.configFile, "utf8")) as {
    version: number;
    plugins: Record<string, { apiKey: string; serverUrl: string; manifest: string; entry: string }>;
  };
  assert.equal(configOnDisk.version, 1);
  assert.equal(configOnDisk.plugins.mediadesk.apiKey, result.apiKey);
  assert.equal(configOnDisk.plugins.mediadesk.serverUrl, "http://127.0.0.1:47890");
  assert.equal(configOnDisk.plugins.mediadesk.manifest, "plugins/mediadesk/manifest.json");
  assert.equal(configOnDisk.plugins.mediadesk.entry, "plugins/mediadesk/index.mjs");

  const loaded = loadMediaDeskPluginConfig(home);
  assert.equal(loaded.plugin.apiKey, result.apiKey);

  const installed = (await import(pathToFileURL(result.paths.entryFile).href)) as {
    manifest: unknown;
    createDshPlugin: (port: unknown) => DshPlugin;
  };
  assert.deepEqual(installed.manifest, JSON.parse(JSON.stringify(manifest)));
  assert.equal(typeof installed.createDshPlugin, "function");
  const plugin = installed.createDshPlugin({
    syncPlatforms: async () => [],
    importMcpDraft: async () => {
      throw new Error("unused");
    },
    generateBriefing: async () => {
      throw new Error("unused");
    },
    pushDraft: async () => {
      throw new Error("unused");
    },
  });
  assert.deepEqual(Object.keys(plugin.handlers).sort(), [...DSH_TOOL_NAMES].sort());
});

test("re-installing merges into config.json and preserves unrelated plugins", (t) => {
  const home = tempDshHome(t);
  const paths = resolveDshPaths(home);
  fs.mkdirSync(paths.home, { recursive: true });
  fs.writeFileSync(
    paths.configFile,
    JSON.stringify(
      {
        version: 1,
        plugins: {
          other: {
            enabled: true,
            manifest: "plugins/other/manifest.json",
            entry: "plugins/other/index.mjs",
            serverUrl: "http://127.0.0.1:1",
            apiKey: "keep-me",
            tools: [],
          },
        },
      },
      null,
      2,
    ),
  );

  const first = installMediaDeskDshPlugin({ dshHome: home });
  const second = installMediaDeskDshPlugin({ dshHome: home, apiKey: first.apiKey });

  const config = readDshConfig(resolveDshPaths(home));
  assert.equal(config.plugins.other.apiKey, "keep-me");
  assert.equal(config.plugins.mediadesk.apiKey, first.apiKey);
  assert.equal(second.apiKey, first.apiKey);
});

test("installer refuses non-loopback URLs and missing bundles", (t) => {
  const home = tempDshHome(t);
  assert.throws(
    () => installMediaDeskDshPlugin({ dshHome: home, serverUrl: "http://10.0.0.5:47890" }),
    /loopback/,
  );
  assert.throws(
    () => installMediaDeskDshPlugin({ dshHome: home, serverUrl: "https://companion.example.com" }),
    /loopback/,
  );
  assert.throws(
    () => installMediaDeskDshPlugin({ dshHome: home, serverUrl: "not a url" }),
    /invalid companion server URL/,
  );
  assert.throws(
    () =>
      installMediaDeskDshPlugin({
        dshHome: home,
        bundlePath: path.join(home, "missing.mjs"),
      }),
    /bundle not found/,
  );
});

test("a corrupt DSH config fails loudly instead of being overwritten", (t) => {
  const home = tempDshHome(t);
  const paths = resolveDshPaths(home);
  fs.mkdirSync(paths.home, { recursive: true });
  fs.writeFileSync(paths.configFile, "{ not valid json");
  assert.throws(() => installMediaDeskDshPlugin({ dshHome: home }), /not valid JSON/);
});

test("buildDshAcpLaunchSpec carries DSH_HOME and the localhost credentials", (t) => {
  const home = tempDshHome(t);
  const spec = buildDshAcpLaunchSpec({
    dshHome: home,
    serverUrl: "http://127.0.0.1:47890",
    apiKey: "md_dsh_abc",
  });
  assert.equal(spec.command, "dsh");
  assert.deepEqual(spec.args, ["acp", "--home", home]);
  assert.equal(spec.env.DSH_HOME, home);
  assert.equal(spec.env.MEDIADESK_SERVER_URL, "http://127.0.0.1:47890");
  assert.equal(spec.env.MEDIADESK_API_KEY, "md_dsh_abc");
  assert.equal(spec.cwd, home);
  assert.throws(
    () => buildDshAcpLaunchSpec({ serverUrl: "", apiKey: "x" }),
    /serverUrl/,
  );
  assert.throws(
    () => buildDshAcpLaunchSpec({ serverUrl: "http://127.0.0.1:1", apiKey: "  " }),
    /apiKey/,
  );
  assert.match(generateDshApiKey(), /^md_dsh_[0-9a-f]{48}$/);
});

const CLI = path.resolve("scripts/mediadesk-dsh-install.mjs");

test("the one-command CLI configures the plugin and prints a launch summary", (t) => {
  const home = tempDshHome(t);
  const apiKey = "md_dsh_cli_0123456789abcdef";
  const stdout = execFileSync(
    process.execPath,
    [CLI, "--dsh-home", home, "--api-key", apiKey],
    { encoding: "utf8" },
  );
  const summary = JSON.parse(stdout) as {
    dshHome: string;
    apiKey: string;
    configFile: string;
    manifest: string;
    tools: string[];
  };
  assert.equal(summary.apiKey, apiKey);
  assert.equal(summary.dshHome, path.resolve(home));
  assert.ok(fs.existsSync(summary.configFile));
  assert.ok(fs.existsSync(summary.manifest));
  assert.deepEqual(summary.tools, [...DSH_TOOL_NAMES]);
});

test("the CLI exits non-zero on an unknown flag without writing config", (t) => {
  const home = tempDshHome(t);
  assert.throws(() =>
    execFileSync(process.execPath, [CLI, "--dsh-home", home, "--nope", "x"], {
      encoding: "utf8",
      stdio: "pipe",
    }),
  );
  assert.equal(fs.existsSync(resolveDshPaths(home).configFile), false);
});
