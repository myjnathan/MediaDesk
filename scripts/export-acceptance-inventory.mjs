import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, readlink, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(".");
const app = path.resolve(process.argv[2] ?? "release/mac-arm64/MediaDesk.app");
const output = process.argv[3];
const digest = async file => createHash("sha256").update(await readFile(file)).digest("hex");
const relative = file => path.relative(root, file).split(path.sep).join("/");
async function hashTree(directory) {
  const hash = createHash("sha256");
  let files = 0;
  let bytes = 0;
  const walk = async (dir, rel) => {
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const file = path.join(dir, entry.name);
      const name = `${rel}/${entry.name}`;
      const info = await lstat(file);
      if (info.isSymbolicLink()) {
        hash.update(`L\0${name}\0${await readlink(file)}\n`);
      } else if (info.isDirectory()) {
        hash.update(`D\0${name}\n`);
        await walk(file, name);
      } else if (info.isFile()) {
        const content = createHash("sha256");
        for await (const chunk of createReadStream(file)) content.update(chunk);
        hash.update(`F\0${name}\0${info.size}\0${content.digest("hex")}\n`);
        files += 1;
        bytes += info.size;
      } else {
        hash.update(`O\0${name}\0${info.mode}\n`);
      }
    }
  };
  await walk(directory, "");
  return { sha256: hash.digest("hex"), files, bytes };
}
if (!app.startsWith(`${root}${path.sep}`)) {
  process.stderr.write("INVENTORY_PATH_OUTSIDE_WORKSPACE\n"); process.exit(2);
}
const asar = path.join(app, "Contents/Resources/app.asar");
const asarHash = await digest(asar);
const asarBytes = (await stat(asar)).size;
const tree = await hashTree(app);
const evidencePaths = [
  "docs/factory/runs/mediadesk-packaged-build-manifest-20261224.json",
  "docs/factory/runs/mediadesk-macos-local-signing-20261224.json",
  "docs/factory/runs/dsh-workbench-ui-packaged-smoke-20261224.json",
];
const evidence = [];
for (const file of evidencePaths) {
  try { evidence.push({ path: file, bytes: (await stat(path.join(root, file))).size, sha256: await digest(path.join(root, file)), source: "checked-in-run-evidence" }); }
  catch { evidence.push({ path: file, unavailable: true }); }
}
const tests = [
  "tests/dsh-workbench-extension-assets.test.ts",
  "tests/dsh-workbench-extension-client.test.mjs",
  "tests/dsh-workbench-service.test.ts",
  "tests/macos-local-signing-gate.test.mjs",
];
const ownership = [];
for (const file of tests) {
  try { ownership.push({ path: file, sha256: await digest(path.join(root, file)), availability: "present-and-hashed" }); }
  catch { ownership.push({ path: file, availability: "not-present" }); }
}
const report = {
  schema: "mediadesk-acceptance-artifact-inventory/v1",
  readOnly: true,
  cleanupSupported: false,
  acceptance: "local_artifact",
  publishable: false,
  candidates: [{
    id: `local-app-tree-sha256:${tree.sha256}`, kind: "packaged-app-directory", sourcePath: relative(app),
    directoryStat: { schema: "mediadesk-directory-tree/v1", sha256: tree.sha256, files: tree.files, bytes: tree.bytes },
    asar: { bytes: asarBytes, sha256: asarHash },
    testOwnership: ownership,
  }],
  evidence,
  warning: "树哈希覆盖路径、条目类型、符号链接目标及普通文件内容；不记录权限位/xattr/ACL，不代表平台签名认证或正式发布候选。默认不提供或执行任何删除。",
};
const text = `${JSON.stringify(report, null, 2)}\n`;
if (output) await writeFile(output, text, { encoding: "utf8", mode: 0o600 });
process.stdout.write(text);
