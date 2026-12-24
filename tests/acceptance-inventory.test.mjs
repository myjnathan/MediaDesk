import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const script = path.resolve("scripts/export-acceptance-inventory.mjs");
test("验收候选清单只读、拒绝工作区外路径，并绑定真实asar哈希与测试归属", async () => {
  const outside = spawnSync(process.execPath, [script, "/tmp/not-a-workspace/MediaDesk.app"], { encoding: "utf8" });
  assert.equal(outside.status, 2);
  assert.match(outside.stderr, /INVENTORY_PATH_OUTSIDE_WORKSPACE/);
  const app = path.resolve("release/mac-arm64/MediaDesk.app");
  const temp = await mkdtemp(path.join(os.tmpdir(), "md-inventory-test-"));
  try {
    const output = path.join(temp, "inventory.json");
    const result = spawnSync(process.execPath, [script, app, output], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(await readFile(output, "utf8"));
    assert.equal(report.readOnly, true);
    assert.equal(report.cleanupSupported, false);
    assert.equal(report.acceptance, "local_artifact");
    assert.equal(report.publishable, false);
    assert.equal(report.candidates.length, 1);
    const candidate = report.candidates[0];
    const asar = await readFile(path.join(app, "Contents/Resources/app.asar"));
    const hash = createHash("sha256").update(asar).digest("hex");
    assert.equal(candidate.id, `local-app-tree-sha256:${candidate.directoryStat.sha256}`);
    assert.match(candidate.directoryStat.sha256, /^[a-f0-9]{64}$/);
    assert.equal(candidate.directoryStat.schema, "mediadesk-directory-tree/v1");
    assert.equal(candidate.directoryStat.files > 0 && candidate.directoryStat.bytes > 0, true);
    assert.equal(candidate.asar.sha256, hash);
    assert.equal(candidate.asar.bytes, asar.byteLength);
    assert.equal(candidate.testOwnership.length, 4);
    for (const row of candidate.testOwnership) {
      assert.equal(row.availability, "present-and-hashed");
      assert.match(row.sha256, /^[a-f0-9]{64}$/);
    }
  } finally { await rm(temp, { recursive: true, force: true }); }
});
