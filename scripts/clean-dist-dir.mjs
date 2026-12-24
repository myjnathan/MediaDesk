import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";

const leaf = process.platform === "darwin"
  ? (process.arch === "arm64" ? "mac-arm64" : "mac")
  : process.platform === "win32"
    ? (process.arch === "arm64" ? "win-arm64-unpacked" : "win-unpacked")
    : (process.arch === "arm64" ? "linux-arm64-unpacked" : "linux-unpacked");
const root = path.resolve("release");
const target = path.resolve(root, leaf);
assert.equal(path.dirname(target), root, "cleanup is limited to one direct child of release");
assert.notEqual(target, root);
rmSync(target, { recursive: true, force: true });
process.stdout.write(`已清除本次目录打包输出：release/${leaf}\n`);
