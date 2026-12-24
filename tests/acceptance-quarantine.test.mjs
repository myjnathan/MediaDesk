import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashTree } from "../scripts/lib/tree-hash.mjs";

const script = path.resolve("scripts/quarantine-acceptance-candidate.mjs");
test("验收候选隔离要求完全相同确认ID并重算树哈希，幂等且不永久删除", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-quarantine-unit-"));
  try {
    const source = path.join(root, "release/mac-arm64/Fixture.app");
    await mkdir(path.join(source, "Contents"), { recursive: true });
    await writeFile(path.join(source, "Contents/file.txt"), "fixture");
    const id = `local-app-tree-sha256:${(await hashTree(source)).sha256}`;
    const run = (...args) => spawnSync(process.execPath, [script, ...args, "--target", "release/mac-arm64/Fixture.app"], { cwd: root, encoding: "utf8" });
    assert.equal(run("--id", id, "--confirm", "wrong").status, 2);
    const mismatch = run("--id", "local-app-tree-sha256:" + "0".repeat(64), "--confirm", "local-app-tree-sha256:" + "0".repeat(64));
    assert.equal(mismatch.status, 3, `${mismatch.stdout} ${mismatch.stderr}`);
    const first = run("--id", id, "--confirm", id);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(JSON.parse(first.stdout).deleted, false);
    assert.equal(JSON.parse(first.stdout).idempotent, false);
    const saved = JSON.parse(await readFile(path.join(root, "release/.acceptance-quarantine", `${id.split(":")[1]}.json`), "utf8"));
    assert.equal(saved.deleted, false);
    const second = run("--id", id, "--confirm", id);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(JSON.parse(second.stdout).idempotent, true);
    const quarantinedFile = path.join(root, saved.quarantinePath, "Contents/file.txt");
    await writeFile(quarantinedFile, "tampered after isolation");
    const tampered = run("--id", id, "--confirm", id, "--purge", "--confirm-purge", id);
    assert.equal(tampered.status, 3);
    assert.match(tampered.stderr, /QUARANTINED_CANDIDATE_CHANGED/);
    assert.equal(await readFile(quarantinedFile, "utf8"), "tampered after isolation");
    await writeFile(quarantinedFile, "fixture");
    assert.equal(run("--id", id, "--confirm", id, "--purge", "--confirm-purge", "wrong").status, 2);
    const tombstonePath = path.join(root, "release/.acceptance-quarantine", `${id.split(":")[1]}.purged.json`);
    const purged = run("--id", id, "--confirm", id, "--purge", "--confirm-purge", id);
    assert.equal(purged.status, 0, purged.stderr);
    assert.equal(JSON.parse(purged.stdout).deleted, true);
    assert.equal(JSON.parse(purged.stdout).idempotent, false);
    const tombstone = JSON.parse(await readFile(tombstonePath, "utf8"));
    assert.equal(tombstone.deleted, true);
    const again = run("--id", id, "--confirm", id, "--purge", "--confirm-purge", id);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(JSON.parse(again.stdout).idempotent, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});
