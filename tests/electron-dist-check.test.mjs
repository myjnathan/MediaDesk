import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const script = path.resolve("scripts/check-electron-dist.mjs");
test("本地Electron分发版本不一致或可执行文件缺失时打包前明确失败", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-electron-dist-check-"));
  try {
    await mkdir(path.join(root, "dist"), { recursive: true });
    await writeFile(path.join(root, "package.json"), JSON.stringify({ version: "35.7.5" }));
    await writeFile(path.join(root, "dist/version"), "35.7.4");
    const mismatch = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /ELECTRON_DIST_VERSION_MISMATCH installed=35\.7\.5 dist=35\.7\.4/);
    await writeFile(path.join(root, "dist/version"), "35.7.5");
    const missing = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /ELECTRON_DIST_EXECUTABLE_MISSING/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
