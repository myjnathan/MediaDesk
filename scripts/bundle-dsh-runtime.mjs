import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Reproducible local build input. The generated runtime directory is ignored
// by git and copied into app resources by electron-builder.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const resources = path.join(root, "apps/desktop/resources/dsh");
const target = path.join(resources, "runtime");
const input = path.join(resources, "runtime-input");
const DSH_VERSION = "0.3.0-rc.4";
const NODE_VERSION = "24.22.3";
const allowedTargets = new Set(["darwin-arm64", "darwin-x64", "linux-x64", "win32-x64"]);
const platformKey = `${process.platform}-${process.arch}`;
if (!allowedTargets.has(platformKey)) throw new Error(`Unsupported MediaDesk DSH runtime host: ${platformKey}`);
if (target !== path.join(root, "apps/desktop/resources/dsh/runtime")) throw new Error("Refusing unexpected runtime target");
if (!existsSync(path.join(input, "package-lock.json"))) throw new Error("Pinned DSH lockfile is missing");

function npm(args, cwd) {
  const executable = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(executable, args, { cwd, stdio: "inherit", env: { ...process.env, npm_config_update_notifier: "false" } });
  if (result.status !== 0) throw new Error(`npm ${args[0]} failed with status ${String(result.status)}`);
}

rmSync(target, { recursive: true, force: true });
const dshRoot = path.join(target, "dsh");
const nodeRoot = path.join(target, "node");
mkdirSync(dshRoot, { recursive: true });
mkdirSync(nodeRoot, { recursive: true });

console.log(`[dsh-bundle] Installing official @deepseek-ai/dsh@${DSH_VERSION} from lockfile for ${platformKey}`);
cpSync(path.join(input, "package.json"), path.join(dshRoot, "package.json"));
cpSync(path.join(input, "package-lock.json"), path.join(dshRoot, "package-lock.json"));
// Official optional native helpers (including koffi) keep their normal install
// scripts; scripts only run after npm verifies every lockfile integrity hash.
npm(["ci", "--omit=dev", "--no-audit", "--no-fund"], dshRoot);

console.log(`[dsh-bundle] Installing fixed Node ${NODE_VERSION} binary package`);
writeFileSync(path.join(nodeRoot, "package.json"), JSON.stringify({ name: "mediadesk-dsh-node", version: "1.0.0", private: true, dependencies: { node: NODE_VERSION } }, null, 2) + "\n");
npm(["install", "--prefix", nodeRoot, "--no-package-lock", "--no-audit", "--no-fund"], nodeRoot);

const dshPackage = JSON.parse(readFileSync(path.join(dshRoot, "node_modules/@deepseek-ai/dsh/package.json"), "utf8"));
const nodePackage = JSON.parse(readFileSync(path.join(nodeRoot, "node_modules/node/package.json"), "utf8"));
if (dshPackage.version !== DSH_VERSION || nodePackage.version !== NODE_VERSION) throw new Error("Installed runtime version mismatch");
const entry = path.join(dshRoot, "node_modules/@deepseek-ai/dsh/lib/bin.js");
const nodeBinary = path.join(nodeRoot, process.platform === "win32" ? "node_modules/node/node.exe" : "node_modules/node/bin/node");
if (!existsSync(entry) || !existsSync(nodeBinary)) throw new Error("Pinned runtime entry or Node binary is missing");
const version = spawnSync(nodeBinary, ["--version"], { encoding: "utf8" });
if (version.status !== 0 || version.stdout.trim() !== `v${NODE_VERSION}`) throw new Error("Bundled Node binary failed exact version check");
if (dshPackage.license !== "MIT") throw new Error("Unexpected official DSH license metadata");

const manifest = {
  schemaVersion: 1,
  runtime: "official DeepSeek Harness SDK",
  package: "@deepseek-ai/dsh",
  version: DSH_VERSION,
  license: dshPackage.license,
  nodeVersion: `v${NODE_VERSION}`,
  platform: process.platform,
  arch: process.arch,
  entry: "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js",
  node: process.platform === "win32" ? "node/node_modules/node/node.exe" : "node/node_modules/node/bin/node",
  dshBytes: statSync(entry).size,
};
writeFileSync(path.join(target, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`[dsh-bundle] Ready: ${target} (${dshPackage.version}, Node ${version.stdout.trim()}, ${platformKey})`);
