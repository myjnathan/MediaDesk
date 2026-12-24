import assert from "node:assert/strict";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { hashTree } from "./lib/tree-hash.mjs";

const args = process.argv.slice(2);
const value = flag => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
const id = value("--id") ?? "";
const confirm = value("--confirm") ?? "";
const purge = args.includes("--purge");
const confirmPurge = value("--confirm-purge") ?? "";
if (!id || confirm !== id || (purge && confirmPurge !== id)) {
  process.stderr.write("CONFIRMATION_REQUIRED: pass --id <id> and identical --confirm <id>; no filesystem changes made\n");
  process.exit(2);
}
const root = process.cwd();
const release = path.resolve(root, "release");
const source = path.resolve(root, value("--target") ?? "release/mac-arm64/MediaDesk.app");
assert.equal(path.dirname(path.dirname(source)), release, "only an .app directly below a release platform directory is eligible");
assert.equal(source.endsWith(".app"), true);
if (!/^local-app-tree-sha256:[a-f0-9]{64}$/.test(id)) {
  process.stderr.write("INVALID_CANDIDATE_ID\n"); process.exit(2);
}
const hash = id.slice("local-app-tree-sha256:".length);
const quarantine = path.join(release, ".acceptance-quarantine");
const destination = path.join(quarantine, hash, path.basename(source));
const receipt = path.join(quarantine, `${hash}.json`);
const tombstone = path.join(quarantine, `${hash}.purged.json`);
const exists = async file => { try { await lstat(file); return true; } catch { return false; } };
const readSaved = async (file, schema) => {
  try {
    const saved = JSON.parse(await readFile(file, "utf8"));
    return saved.id === id && saved.schema === schema ? saved : null;
  } catch { return null; }
};
if (purge) {
  const already = await readSaved(tombstone, "mediadesk-acceptance-purge/v1");
  if (already && !(await exists(source))) {
    process.stdout.write(`${JSON.stringify({ id, status: "purged", deleted: true, idempotent: true })}\n`);
    process.exit(0);
  }
  const saved = await readSaved(receipt, "mediadesk-acceptance-quarantine/v1");
  if (!saved || saved.quarantinePath !== path.relative(root, destination) || await exists(source)) {
    process.stderr.write("CANDIDATE_NOT_QUARANTINED_OR_SOURCE_RESTORED\n"); process.exit(4);
  }
  if (await exists(destination)) {
    const current = await hashTree(destination);
    if (`local-app-tree-sha256:${current.sha256}` !== id) {
      process.stderr.write("QUARANTINED_CANDIDATE_CHANGED: no files deleted\n"); process.exit(3);
    }
    await rm(destination, { recursive: true, force: true });
  }
  await writeFile(tombstone, `${JSON.stringify({ schema: "mediadesk-acceptance-purge/v1", id, quarantinePath: saved.quarantinePath, deleted: true })}\n`, { encoding: "utf8", mode: 0o600 });
  await rm(receipt, { force: true });
  process.stdout.write(`${JSON.stringify({ id, status: "purged", deleted: true, idempotent: false })}\n`);
  process.exit(0);
}
if (await readSaved(tombstone, "mediadesk-acceptance-purge/v1")) {
  process.stdout.write(`${JSON.stringify({ id, status: "purged", deleted: true, idempotent: true })}\n`);
  process.exit(0);
}
let quarantinedNow = false;
if (await exists(source)) {
  const actual = await hashTree(source);
  if (`local-app-tree-sha256:${actual.sha256}` !== id) {
    process.stderr.write("CANDIDATE_ID_MISMATCH: current tree does not match confirmed id; no filesystem changes made\n"); process.exit(3);
  }
  if (await exists(destination)) {
    process.stderr.write("QUARANTINE_DESTINATION_EXISTS\n"); process.exit(4);
  }
  await mkdir(path.dirname(destination), { recursive: true });
  await rename(source, destination);
  quarantinedNow = true;
  await writeFile(receipt, `${JSON.stringify({ schema: "mediadesk-acceptance-quarantine/v1", id, originalPath: path.relative(root, source), quarantinePath: path.relative(root, destination), deleted: false }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
} else {
  try {
    const saved = JSON.parse(await readFile(receipt, "utf8"));
    if (saved.id !== id || saved.quarantinePath !== path.relative(root, destination) || !(await exists(destination))) throw Error("mismatch");
  } catch {
    process.stderr.write("CANDIDATE_NOT_FOUND_OR_NOT_QUARANTINED\n"); process.exit(4);
  }
}
process.stdout.write(`${JSON.stringify({ id, status: "quarantined", destination: path.relative(root, destination), deleted: false, idempotent: !quarantinedNow })}\n`);
