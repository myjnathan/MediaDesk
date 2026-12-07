import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const BUILD_DIR = path.join(REPO_ROOT, "build");

function read(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

function readBinary(relativePath: string): Buffer {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath));
}

test("committed PNG master is a 1024x1024 RGBA image", () => {
  const png = readBinary("build/icon.png");
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.toString("ascii", 12, 16), "IHDR");
  assert.equal(png.readUInt32BE(16), 1024);
  assert.equal(png.readUInt32BE(20), 1024);
  assert.equal(png[24], 8, "bit depth");
  assert.equal(png[25], 6, "color type RGBA");
});

test("ICNS carries the full 16-1024 icon range including 1024 (ic10)", () => {
  const icns = readBinary("build/icon.icns");
  assert.equal(icns.toString("ascii", 0, 4), "icns");
  assert.equal(icns.readUInt32BE(4), icns.length, "ICNS length must match file size");

  const types = new Map<string, number>();
  let offset = 8;
  while (offset < icns.length) {
    const type = icns.toString("ascii", offset, offset + 4);
    const length = icns.readUInt32BE(offset + 4);
    assert.ok(length >= 8 && offset + length <= icns.length, `bad ${type} length`);
    const payload = icns.subarray(offset + 8, offset + length);
    assert.deepEqual([...payload.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    types.set(type, payload.readUInt32BE(16));
    offset += length;
  }
  assert.equal(offset, icns.length);
  for (const type of ["icp4", "icp5", "icp6", "ic07", "ic08", "ic09", "ic10", "ic11", "ic12", "ic13", "ic14"]) {
    assert.ok(types.has(type), `missing ${type}`);
  }
  assert.equal(types.get("ic10"), 1024);
  assert.equal(types.get("ic07"), 128);
});

test("ICO has six PNG entries at the expected sizes with in-range offsets", () => {
  const ico = readBinary("build/icon.ico");
  assert.equal(ico.readUInt16LE(0), 0, "reserved");
  assert.equal(ico.readUInt16LE(2), 1, "type: icon");
  const count = ico.readUInt16LE(4);
  assert.equal(count, 6);

  const expectedSizes = [16, 32, 48, 64, 128, 256];
  for (let index = 0; index < count; index += 1) {
    const entry = 6 + index * 16;
    const width = ico[entry] === 0 ? 256 : ico[entry];
    const height = ico[entry + 1] === 0 ? 256 : ico[entry + 1];
    assert.equal(width, expectedSizes[index]);
    assert.equal(height, expectedSizes[index]);
    assert.equal(ico.readUInt16LE(entry + 4), 1, "planes");
    assert.equal(ico.readUInt16LE(entry + 6), 32, "bits per pixel");
    const bytes = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.ok(offset + bytes <= ico.length, "entry payload stays inside file");
    assert.deepEqual(
      [...ico.subarray(offset, offset + 8)],
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    );
  }
});

test("icon assets are reproducible from scripts/generate-icons.mjs", () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-icons-"));
  try {
    execFileSync(process.execPath, [path.join(REPO_ROOT, "scripts/generate-icons.mjs")], {
      cwd: tempDir,
      stdio: "ignore",
    });
    for (const name of ["icon.png", "icon.icns", "icon.ico"]) {
      const regenerated = fs.readFileSync(path.join(tempDir, "build", name));
      const committed = readBinary(`build/${name}`);
      assert.ok(regenerated.equals(committed), `${name} is not byte-for-byte reproducible`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("electron-builder wires brand icons, hardened runtime and signing hashes", () => {
  const config = read("electron-builder.yml");
  assert.match(config, /icon: build\/icon\.icns/);
  assert.match(config, /icon: build\/icon\.ico/);
  assert.match(config, /hardenedRuntime: true/);
  assert.match(config, /gatekeeperAssess: false/);
  assert.match(config, /entitlements: build\/entitlements\.mac\.plist/);
  assert.match(config, /entitlementsInherit: build\/entitlements\.mac\.inherit\.plist/);
  // electron-builder 26 requires signingHashAlgorithms under win.signtoolOptions.
  const signToolIndex = config.indexOf("signtoolOptions:");
  const hashesIndex = config.indexOf("signingHashAlgorithms:");
  assert.ok(signToolIndex >= 0, "win.signtoolOptions block is missing");
  assert.ok(hashesIndex > signToolIndex, "signingHashAlgorithms must be nested under signtoolOptions");
  assert.match(config, /signtoolOptions:\s*\n\s+signingHashAlgorithms:\s*\n\s+-\s*sha256/);
  // Production dependencies must be packaged; electron-builder excludes devDependencies itself.
  assert.ok(!config.includes("!**/node_modules/*"), "files must not exclude all node_modules");
  // Packaging tests elsewhere depend on these payload globs; keep them intact.
  assert.match(config, /dist\/electron-vite\/\*\*\/\*/);
  assert.match(config, /dist\/packages\/\*\*\/\*/);
});

test("electron-builder.yml validates against the installed app-builder-lib schema", async () => {
  const require = createRequire(import.meta.url);
  const entry = require.resolve("app-builder-lib");
  const configModule = path.join(path.dirname(entry), "util", "config", "config.js");
  const { getConfig, validateConfiguration } = require(configModule) as {
    getConfig: (projectDir: string, configPath: string | null, configFromOptions: null) => Promise<unknown>;
    validateConfiguration: (config: unknown, debugLogger: { isEnabled: boolean; add: () => void }) => Promise<void>;
  };
  const config = await getConfig(REPO_ROOT, null, null);
  await validateConfiguration(config, { isEnabled: false, add: () => {} });
});

test("hardened-runtime entitlements grant JIT without dropping library validation carelessly", () => {
  for (const file of ["build/entitlements.mac.plist", "build/entitlements.mac.inherit.plist"]) {
    const plist = read(file);
    assert.match(plist, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
    assert.match(plist, /<plist version="1\.0">/);
    assert.match(plist, /<key>com\.apple\.security\.cs\.allow-jit<\/key>\s*<true\/>/);
    assert.match(plist, /<key>com\.apple\.security\.cs\.allow-unsigned-executable-memory<\/key>\s*<true\/>/);
    assert.match(plist, /<key>com\.apple\.security\.cs\.disable-library-validation<\/key>\s*<true\/>/);
  }
});

test("release workflow signs Windows and notarizes macOS when secrets exist", () => {
  const workflow = read(".github/workflows/release.yml");
  assert.match(workflow, /secrets\.MAC_CSC_LINK/);
  assert.match(workflow, /secrets\.MAC_CSC_KEY_PASSWORD/);
  assert.match(workflow, /secrets\.APPLE_ID/);
  assert.match(workflow, /secrets\.APPLE_APP_SPECIFIC_PASSWORD/);
  assert.match(workflow, /secrets\.APPLE_TEAM_ID/);
  assert.match(workflow, /secrets\.WIN_CSC_LINK/);
  assert.match(workflow, /secrets\.WIN_CSC_KEY_PASSWORD/);
  assert.match(workflow, /-c\.mac\.notarize=true/);
  assert.match(workflow, /CSC_IDENTITY_AUTO_DISCOVERY="true"/);
  // Without secrets the pipeline must still produce an artifact.
  assert.match(workflow, /-c\.mac\.identity=null/);
  assert.match(workflow, /CSC_IDENTITY_AUTO_DISCOVERY="false"/);
  // Windows signing runs under bash so the same conditional works on the runner.
  assert.match(workflow, /name: Build Windows[\s\S]*?shell: bash/);
  // The three-OS release matrix remains present.
  for (const runner of ["ubuntu-latest", "macos-latest", "windows-latest"]) {
    assert.ok(workflow.includes(runner), `missing ${runner}`);
  }
});

test("user documentation covers the full creator workflow", () => {
  const guide = read("docs/user-guide.md");
  const required = [
    "## 1. 安装与启动",
    "BYOK",
    "MCP",
    "STYLE.md",
    "Draft-First",
    "排期",
    "伴侣服务",
    "iPhone PWA",
    "DSH",
    "Phase-2",
    "常见问题",
  ];
  for (const heading of required) {
    assert.ok(guide.includes(heading), `user guide missing: ${heading}`);
  }
  assert.ok(!guide.includes("多数派"), "typo: 少数派");
  const release = read("docs/release.md");
  assert.match(release, /APPLE_ID/);
  assert.match(release, /WIN_CSC_LINK/);
  assert.match(release, /generate-icons\.mjs/);
  const readme = read("README.md");
  assert.ok(readme.includes("docs/user-guide.md"));
  assert.ok(readme.includes("docs/release.md"));
});

test("version stays in the 0.1.1xx band until the real-device gate passes", () => {
  const pkg = JSON.parse(read("package.json")) as { version: string };
  assert.match(pkg.version, /^0\.1\.1\d\d$/);
  assert.ok(fs.existsSync(path.join(BUILD_DIR, "icon.icns")));
  assert.ok(fs.existsSync(path.join(BUILD_DIR, "icon.ico")));
});
