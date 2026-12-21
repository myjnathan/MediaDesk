import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RELEASE_WORKFLOW = path.join(ROOT, ".github/workflows/release.yml");
const MANIFEST_SCRIPT = path.join(ROOT, "scripts/verify-manifest.mjs");
const BUILDER_CONFIG = path.join(ROOT, "electron-builder.yml");
const SMOKE_SIDE = path.join(ROOT, "scripts/smoke-side.mjs");
const ELECTRON_SHELL = path.join(ROOT, "apps/desktop/src/main/electron-shell.ts");
const BLOCKED_FOCUS = "BLOCKED: native focus unavailable (lockscreen/headless display)";

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function listJobs(workflow: string): string[] {
  const jobsIndex = workflow.split(/\r?\n/).findIndex((line) => /^jobs:\s*$/.test(line));
  if (jobsIndex === -1) return [];
  const names: string[] = [];
  for (const line of workflow.split(/\r?\n/).slice(jobsIndex + 1)) {
    if (/^\S/.test(line)) break;
    const match = line.match(/^ {2}([A-Za-z0-9_-]+):\s*$/);
    if (match) names.push(match[1]);
  }
  return names;
}

function jobBlock(workflow: string, name: string): string | null {
  const lines = workflow.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^ {2}${name}:\\s*$`).test(line));
  if (start === -1) return null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[index]) || /^\S/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

function needsOf(block: string): string[] {
  const inline = block.match(/^[ \t]+needs:[ \t]*([^\n]+)$/m);
  if (inline) return inline[1].replace(/[[\]'"]/g, "").split(",").map((name) => name.trim()).filter(Boolean);
  const blockMatch = block.match(/^[ \t]+needs:[ \t]*\n((?:[ \t]+-[ \t]*[^\n]+\n?)+)/m);
  if (!blockMatch) return [];
  return [...blockMatch[1].matchAll(/-\s*([A-Za-z0-9_-]+)/g)].map((match) => match[1]);
}

function makeManifestFixture(t: test.TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-manifest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files: Record<string, string> = {
    "dist/electron-vite/main/index.mjs": "export const main = true;\n",
    "dist/electron-vite/preload/index.cjs": "module.exports = {};\n",
    "dist/electron-vite/renderer/index.html": "<!doctype html>\n",
    "dist/electron-vite/renderer/design-tokens.css": ":root { --brand-blue: blue; }\n",
    "package.json": '{"name":"manifest-fixture"}\n',
    "node_modules/@mozilla/readability/LICENSE.md": "Apache License 2.0\n",
  };
  for (const [relative, contents] of Object.entries(files)) {
    const target = path.join(dir, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  }
  fs.copyFileSync(BUILDER_CONFIG, path.join(dir, "electron-builder.yml"));
  return dir;
}

function runManifest(root: string) {
  return spawnSync(process.execPath, [MANIFEST_SCRIPT, root], { encoding: "utf8" });
}

test("release workflow drops stale package archives and verifies the build manifest", () => {
  const workflow = read(RELEASE_WORKFLOW);
  assert.doesNotMatch(workflow, /dist\/packages\/(?:dsh-plugin|server)/, "release workflow must not archive missing dist/packages directories");
  assert.doesNotMatch(workflow, /release-packages\/mediadesk-(?:dsh-plugin|server)/, "companion archive step must be removed");

  const jobs = listJobs(workflow);
  const verifyJob = jobs.find((name) => (jobBlock(workflow, name) ?? "").includes("./scripts/verify.sh"));
  assert.ok(verifyJob, "a verify job must still run ./scripts/verify.sh");
  const verifyBlock = jobBlock(workflow, verifyJob) ?? "";
  assert.match(verifyBlock, /node scripts\/verify-manifest\.mjs/, "verify job must run the build manifest check");

  for (const name of ["build-macos", "build-windows", "publish-github-release"]) {
    const block = jobBlock(workflow, name);
    assert.ok(block, `${name} job must remain in release workflow`);
    assert.ok(needsOf(block).includes(verifyJob), `${name} must depend on ${verifyJob}`);
  }
  assert.ok(needsOf(jobBlock(workflow, "publish-github-release") ?? "").includes("build-macos"));
  assert.ok(needsOf(jobBlock(workflow, "publish-github-release") ?? "").includes("build-windows"));

  const macBlock = jobBlock(workflow, "build-macos") ?? "";
  const winBlock = jobBlock(workflow, "build-windows") ?? "";
  assert.match(macBlock, /release\/\*\.dmg/, "macOS job must verify dmg output exists");
  assert.match(macBlock, /release\/\*\.zip/, "macOS job must verify zip output exists");
  assert.match(winBlock, /release\/\*\.exe/, "Windows job must verify exe output exists");
});

test("verify-manifest enforces required artifacts and exact missing paths", (t) => {
  assert.ok(fs.existsSync(MANIFEST_SCRIPT), "scripts/verify-manifest.mjs must exist");
  const fixture = makeManifestFixture(t);

  const ok = runManifest(fixture);
  assert.equal(ok.status, 0, `manifest fixture must pass: ${ok.stderr}`);
  assert.match(ok.stdout, /design-tokens|manifest|verified/i);

  const missingMain = makeManifestFixture(t);
  fs.rmSync(path.join(missingMain, "dist/electron-vite/main/index.mjs"));
  const missing = runManifest(missingMain);
  assert.notEqual(missing.status, 0);
  assert.match(`${missing.stdout}${missing.stderr}`, /dist\/electron-vite\/main\/index\.mjs/);

  const emptyPackage = makeManifestFixture(t);
  fs.writeFileSync(path.join(emptyPackage, "package.json"), "");
  const empty = runManifest(emptyPackage);
  assert.notEqual(empty.status, 0);
  assert.match(`${empty.stdout}${empty.stderr}`, /package\.json/);

  const preloadMjs = makeManifestFixture(t);
  fs.renameSync(
    path.join(preloadMjs, "dist/electron-vite/preload/index.cjs"),
    path.join(preloadMjs, "dist/electron-vite/preload/index.mjs"),
  );
  const mjs = runManifest(preloadMjs);
  assert.equal(mjs.status, 0, `preload index.mjs must satisfy the manifest: ${mjs.stderr}`);

  const missingLicense = makeManifestFixture(t);
  fs.rmSync(path.join(missingLicense, "node_modules/@mozilla/readability/LICENSE.md"));
  const license = runManifest(missingLicense);
  assert.notEqual(license.status, 0);
  assert.match(`${license.stdout}${license.stderr}`, /node_modules\/@mozilla\/readability\/LICENSE\.md/);
});

test("packaging config ships readability license as a non-empty extra resource", () => {
  const config = read(BUILDER_CONFIG);
  assert.match(config, /extraResources:/);
  assert.match(config, /node_modules\/@mozilla\/readability\/LICENSE\.md/);
  const license = fs.statSync(path.join(ROOT, "node_modules/@mozilla/readability/LICENSE.md"));
  assert.ok(license.isFile() && license.size > 0, "readability LICENSE.md must be present and non-empty");
});

test("smoke-side keeps focus-loss assertions and reports locked-desktop block", () => {
  const smoke = read(SMOKE_SIDE);
  assert.match(smoke, /studio:works",\s*\{op:"focus-token"\}/, "focus token assertion must remain");
  assert.match(smoke, /document\.hasFocus\(\)&&!document\.hidden/, "DOM focus assertion must remain");
  assert.match(smoke, /async function hideDuringCheck/, "hideDuringCheck must remain");
  assert.match(smoke, /native hide did not occur during check/);
  assert.match(smoke, /窗口失焦/);
  assert.match(smoke, /isVisible\(\)\),false\)/, "hidden-window assertion must remain");
  assert.ok(smoke.includes(BLOCKED_FOCUS), "smoke-side must surface the locked/headless focus diagnostic");

  const shell = read(ELECTRON_SHELL);
  assert.match(shell, /focusEpoch\+\+/);
  assert.match(shell, /"workspace-interrupted"/);
  assert.match(shell, /win\.on\("blur",interrupt\)/);
  assert.match(shell, /win\.on\("hide",interrupt\)/);
  assert.match(shell, /win\.on\("minimize",interrupt\)/);
});
