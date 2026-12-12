import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createMuseHandlers } from "../apps/desktop/src/main/ipc-muse.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "apps/desktop/src/renderer-react/public");

function deps(rendererDir: string = PUBLIC_DIR): DesktopIpcDependencies {
  return { rendererDir } as DesktopIpcDependencies;
}

function gltfMagic(bytes: Uint8Array): string {
  return Buffer.from(bytes.slice(0, 4)).toString("ascii");
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return Buffer.from(bytes.slice(start, end)).toString("ascii");
}

test("muse:read-asset streams the bundled bytes for every allowlisted file", async () => {
  const handler = createMuseHandlers(deps())["muse:read-asset"];
  for (const name of ["companion.vrm", "animations/idle.vrma", "animations/jump.vrma"]) {
    const result = await handler({ name });
    assert.equal(result.ok, true, `${name} should be readable`);
    assert.ok(result.ok, "narrowing");
    const data = result.data as { bytes?: unknown };
    assert.ok(data.bytes instanceof Uint8Array, `${name} must return a Uint8Array`);
    const bytes = data.bytes as Uint8Array;
    assert.ok(bytes.byteLength > 4, `${name} must not be empty`);
    assert.equal(gltfMagic(bytes), "glTF", `${name} must be a binary glTF container`);
  }
});

test("muse:read-asset streams every bundled fluffy skin sprite as WebP", async () => {
  const handler = createMuseHandlers(deps())["muse:read-asset"];
  for (const skin of ["red-panda", "sea-otter", "ragdoll-kitten"]) {
    for (const pose of ["idle", "thinking", "writing", "celebrating", "sleeping", "alert"]) {
      const name = `skins/${skin}/${pose}.webp`;
      const result = await handler({ name });
      assert.equal(result.ok, true, `${name} should be readable`);
      assert.ok(result.ok, "narrowing");
      const data = result.data as { bytes?: unknown };
      assert.ok(data.bytes instanceof Uint8Array, `${name} must return a Uint8Array`);
      const bytes = data.bytes as Uint8Array;
      assert.ok(bytes.byteLength > 12, `${name} must not be empty`);
      assert.equal(ascii(bytes, 0, 4), "RIFF", `${name} must be a RIFF container`);
      assert.equal(ascii(bytes, 8, 12), "WEBP", `${name} must decode as WebP`);
    }
  }
});

test("muse:read-asset rejects every payload that is not an exact allowlisted name", async () => {
  const handler = createMuseHandlers(deps())["muse:read-asset"];
  const rejected: unknown[] = [
    undefined,
    null,
    {},
    { name: "" },
    { name: 42 },
    { name: "companion.glb" },
    { name: "../companion.vrm" },
    { name: "animations/../companion.vrm" },
    { name: "./companion.vrm" },
    { name: "/etc/passwd" },
    { name: "animations\\idle.vrma" },
    { name: "skins/red-panda/idle.png" },
    { name: "skins/red-panda/idle.webp " },
    { name: "skins/../companion.vrm" },
    { name: "skins/red-panda/../../companion.vrm" },
    { name: "Skins/red-panda/idle.webp" },
    { name: "skins/corgi/idle.webp" },
    { name: "companion.vrm " },
    { name: "animations/idle.vrma\u0000" },
  ];
  for (const payload of rejected) {
    const result = await handler(payload);
    assert.equal(result.ok, false, `${JSON.stringify(payload)} must be refused`);
    assert.ok(!result.ok, "narrowing");
    assert.equal(result.error.code, "PATH_NOT_ALLOWED");
  }
});

test("muse:read-asset reports INVALID_ASSET when the bundled file is absent", async () => {
  const previous = process.cwd();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "muse-asset-"));
  process.chdir(temp);
  try {
    const handler = createMuseHandlers(deps(temp))["muse:read-asset"];
    const result = await handler({ name: "companion.vrm" });
    assert.equal(result.ok, false);
    assert.ok(!result.ok, "narrowing");
    assert.equal(result.error.code, "INVALID_ASSET");
  } finally {
    process.chdir(previous);
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
