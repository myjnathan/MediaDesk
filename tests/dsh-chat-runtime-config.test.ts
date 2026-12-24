import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildDshProviderPatch,
  createConfiguredDshChat,
  resolveDshRuntimePaths,
} from "../apps/desktop/src/main/dsh-chat-runtime.ts";
import { DSH_DEEPSEEK_DEFAULT_MAX_TOKENS, resolveDshModelLimits } from "../apps/desktop/src/main/dsh-model-limits.ts";

test("provider patch selects the active BYOK route without embedding its secret", () => {
  const patch = buildDshProviderPatch({
    model: "fixture-chat", apiFormat: "openai-completions", baseUrl: "http://127.0.0.1:4321/v1",
  });
  assert.match(patch, /apiKeyEnv: MEDIADESK_DSH_PROVIDER_KEY/);
  assert.match(patch, /api: "openai-completions"/);
  assert.match(patch, /baseURL: "http:\/\/127\.0\.0\.1:4321\/v1"/);
  assert.match(patch, /model: "fixture-chat"/);
  assert.match(patch, /contextWindow: 1000000/);
  assert.match(patch, /maxTokens: 128000/);
  assert.doesNotMatch(patch, /sk-real|fixture-secret/);
});

test("provider patch and session budget follow DSH/LobsterAI model capacity instead of a low hard-coded cap", () => {
  const models = ["deepseek-flash", "deepseek-v4-pro", "deepseek-v4-flash", "deepseek-v4-flash-vision-exp"];
  for (const model of models) {
    const limits = resolveDshModelLimits(model);
    assert.deepEqual(limits, { contextWindow: 1_048_576, maxTokens: DSH_DEEPSEEK_DEFAULT_MAX_TOKENS, source: "official-deepseek-catalog" });
    const patch = buildDshProviderPatch({ model, apiFormat: "openai-completions", baseUrl: "https://fixture.invalid/v1" });
    assert.match(patch, /contextWindow: 1048576/);
    assert.match(patch, /maxTokens: 256000/);
  }
  assert.equal(DSH_DEEPSEEK_DEFAULT_MAX_TOKENS, 256_000);
  assert.deepEqual(resolveDshModelLimits("fixture-chat"), { contextWindow: 1_000_000, maxTokens: 128_000, source: "dsh-pi-ai-default" });
});

test("packaged runtime requires all bundled files and development override is explicit", () => {
  const absent = resolveDshRuntimePaths({ isPackaged: true, resourcesPath: "/definitely-absent-media-desk-resources", env: {} });
  assert.equal(absent, null);
  const dev = resolveDshRuntimePaths({
    isPackaged: false, resourcesPath: "/absent", cwd: os.tmpdir(),
    env: { MEDIADESK_DSH_OFFICIAL_NODE: process.execPath, MEDIADESK_DSH_OFFICIAL_ENTRY: "file-not-js", MEDIADESK_DSH_POLICY_PATCH: "policy" },
  });
  assert.equal(dev, null, "nonexistent paths are never accepted");
});

test("packaged resolver locates only fixed bundled Node, official SDK, policy and plugin paths", async (t) => {
  const resources = await mkdtemp(path.join(os.tmpdir(), "md-dsh-packaged-paths-"));
  t.after(() => rm(resources, { recursive: true, force: true }));
  const root = path.join(resources, "dsh");
  const files = [
    "runtime/node/node_modules/node/bin/node",
    "runtime/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js",
    "mediadesk-policy.patch.yml",
    "plugins/mediadesk-business.mjs",
  ];
  for (const relative of files) {
    const full = path.join(root, relative);
    await mkdir(path.dirname(full), { recursive: true });
    await writeFile(full, "", "utf8");
  }
  const paths = resolveDshRuntimePaths({ isPackaged: true, resourcesPath: resources, env: {
    MEDIADESK_DSH_OFFICIAL_NODE: "/must/not/use/env-node",
    MEDIADESK_DSH_OFFICIAL_ENTRY: "/must/not/use/env-entry",
  } });
  assert.deepEqual(paths, {
    nodePath: path.join(root, files[0]),
    entryPath: path.join(root, files[1]),
    policyPath: path.join(root, files[2]),
    pluginPath: path.join(root, files[3]),
  });
});

test("configured service writes a private provider patch outside bundled resources and never the key", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "md-dsh-config-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const policyPath = path.join(dir, "policy.yml");
  const entryPath = path.join(dir, "official", "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js");
  const toolsPath = path.join(dir, "official", "node_modules", "@deepseek-ai", "dsh-tools", "lib", "index.js");
  await mkdir(path.dirname(entryPath), { recursive: true });
  await mkdir(path.dirname(toolsPath), { recursive: true });
  await writeFile(entryPath, "", "utf8");
  await writeFile(toolsPath, "", "utf8");
  const provider = { model: "fixture-chat", apiFormat: "openai-completions" as const, baseUrl: "http://127.0.0.1:9/v1" };
  const service = await createConfiguredDshChat({
    dataDir: path.join(dir, "data"), provider, secret: "fixture-secret-not-real",
    paths: { nodePath: process.execPath, entryPath, policyPath, pluginPath: path.resolve("apps/desktop/resources/dsh/plugins/mediadesk-business.mjs") },
  });
  assert.ok(service);
  const patchPath = path.join(dir, "data", "agent-runtime", "provider.patch.yml");
  const patch = await readFile(patchPath, "utf8");
  assert.match(patch, /MEDIADESK_DSH_PROVIDER_KEY/);
  assert.ok(!patch.includes("fixture-secret-not-real"));
  if (process.platform !== "win32") assert.equal((await stat(patchPath)).mode & 0o077, 0);
  assert.equal(service.snapshot().phase, "stopped");
  assert.deepEqual(await service.shutdown(50), { code: 0, signal: null, graceful: true });
});
