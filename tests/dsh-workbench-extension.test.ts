import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepareDshWorkbenchExtension } from "../apps/desktop/src/main/dsh-workbench-extension.ts";

test("工作台只读扩展只在隔离DSH_HOME初始化profile、复制固定资产并写overlay patch", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-workbench-extension-unit-"));
  try {
    const entry = path.join(root, "entry.mjs");
    const dshHome = path.join(root, "dsh-home");
    await writeFile(entry, "if (!process.argv.includes('--help')) process.exit(7); process.exit(0);\n");
    const source = path.join(root, "source");
    await mkdir(path.join(source, "lib"), { recursive: true });
    await writeFile(path.join(source, "package.json"), JSON.stringify({ name: "@mediadesk/dsh-web-extension" }));
    await writeFile(path.join(source, "lib/index.js"), "export function apply() {}\n");
    const prepared = await prepareDshWorkbenchExtension({ nodePath: process.execPath, entryPath: entry, extensionSource: source,
      env: { ...process.env, DSH_HOME: dshHome }, cwd: root, timeoutMs: 3_000 });
    const installed = path.join(dshHome, "profiles/web/node_modules/@mediadesk/dsh-web-extension");
    assert.equal(await readFile(path.join(installed, "package.json"), "utf8"), JSON.stringify({ name: "@mediadesk/dsh-web-extension" }));
    assert.equal(await readFile(path.join(installed, "lib/index.js"), "utf8"), "export function apply() {}\n");
    const patch = await readFile(prepared.patchPath, "utf8");
    assert.match(patch, /mediadesk-web-extension/);
    assert.match(patch, /@mediadesk\/dsh-web-extension/);
    assert.equal((await stat(prepared.patchPath)).mode & 0o777, 0o600);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("工作台扩展初始化失败明确拒绝且不写patch；缺少隔离DSH_HOME直接拒绝", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-workbench-extension-fail-"));
  try {
    const entry = path.join(root, "entry.mjs");
    await writeFile(entry, "process.exit(9);\n");
    await assert.rejects(prepareDshWorkbenchExtension({ nodePath: process.execPath, entryPath: entry, extensionSource: root,
      env: { ...process.env, DSH_HOME: path.join(root, "home") }, cwd: root, timeoutMs: 3_000 }), /exited 9/);
    await assert.rejects(readFile(path.join(root, "mediadesk-web-extension.overlay.yml"), "utf8"), /ENOENT/);
    await assert.rejects(prepareDshWorkbenchExtension({ nodePath: process.execPath, entryPath: entry, extensionSource: root,
      env: {}, cwd: root }), /DSH_HOME/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
