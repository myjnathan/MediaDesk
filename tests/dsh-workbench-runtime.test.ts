import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PINNED_DSH_RUNTIME, validatePinnedDshRuntime } from "../apps/desktop/src/main/dsh-workbench-runtime.ts";

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-workbench-runtime-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtime = path.join(root, "runtime");
  const node = path.join(runtime, "node/node_modules/node/bin/node");
  const entry = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
  await mkdir(path.dirname(node), { recursive: true });
  await mkdir(path.dirname(entry), { recursive: true });
  await writeFile(node, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await chmod(node, 0o755);
  await writeFile(entry, "console.log('fixture')\n");
  const manifest: Record<string, unknown> = {
    schemaVersion: 1, runtime: "official DeepSeek Harness SDK", package: "@deepseek-ai/dsh",
    version: PINNED_DSH_RUNTIME.dshVersion, license: "MIT", nodeVersion: PINNED_DSH_RUNTIME.nodeVersion,
    platform: process.platform, arch: process.arch, entry: "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js",
    node: "node/node_modules/node/bin/node", dshBytes: (await stat(entry)).size,
  };
  return { root, runtime, node, entry, manifestPath: path.join(runtime, "manifest.json"), manifest };
}

test("固定运行时 manifest、平台目标、真实文件和入口尺寸匹配才通过", async (t) => {
  const f = await fixture(t);
  await writeFile(f.manifestPath, JSON.stringify(f.manifest));
  const valid = validatePinnedDshRuntime(f.root, { nodePath: f.node, entryPath: f.entry });
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.version, "0.3.0-rc.4");
});

test("运行时版本、Node、平台、路径越界与尺寸不符明确拒绝，不启动任何进程", async (t) => {
  const f = await fixture(t);
  for (const [mutate, code] of [
    [(m: Record<string, unknown>) => { m.version = "0.3.0-rc.5"; }, "VERSION_MISMATCH"],
    [(m: Record<string, unknown>) => { m.nodeVersion = "v24.0.0"; }, "NODE_VERSION_MISMATCH"],
    [(m: Record<string, unknown>) => { m.platform = "plan9"; }, "TARGET_MISMATCH"],
    [(m: Record<string, unknown>) => { m.license = "UNKNOWN"; }, "MANIFEST_INVALID"],
    [(m: Record<string, unknown>) => { m.dshBytes = Number(m.dshBytes) + 1; }, "ENTRY_SIZE_MISMATCH"],
  ] as const) {
    const manifest = { ...f.manifest };
    mutate(manifest);
    await writeFile(f.manifestPath, JSON.stringify(manifest));
    const result = validatePinnedDshRuntime(f.root, { nodePath: f.node, entryPath: f.entry });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, code);
  }
  await writeFile(f.manifestPath, "{broken");
  const broken = validatePinnedDshRuntime(f.root, { nodePath: f.node, entryPath: f.entry });
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.equal(broken.code, "MANIFEST_UNREADABLE");
  await writeFile(f.manifestPath, JSON.stringify(f.manifest));
  const wrongPath = validatePinnedDshRuntime(f.root, { nodePath: f.entry, entryPath: f.entry });
  assert.equal(wrongPath.ok, false);
  if (!wrongPath.ok) assert.equal(wrongPath.code, "PATH_MISMATCH");
  const escaped = validatePinnedDshRuntime(f.root, { nodePath: f.node, entryPath: path.join(f.root, "..", "outside.js") });
  assert.equal(escaped.ok, false);
  if (!escaped.ok) assert.equal(escaped.code, "PATH_MISMATCH");
  await rm(f.entry);
  const missing = validatePinnedDshRuntime(f.root, { nodePath: f.node, entryPath: f.entry });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.code, "FILE_MISSING");
});
