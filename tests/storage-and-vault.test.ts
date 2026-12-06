import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FileStorageDriver,
  MemoryStorageDriver,
  StorageError,
  resolveDataDir,
} from "../packages/core/src/storage/storage-driver.ts";
import { LocalCredentialVault, VaultError } from "../packages/core/src/vault/credential-vault.ts";

const TOKEN = "sessionid=super-secret-value-123456";

async function tempRoot(t: TestContext): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk core with space "));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test("resolveDataDir honors MEDIADESK_DATA_DIR and platform defaults", () => {
  assert.equal(
    resolveDataDir({
      env: { MEDIADESK_DATA_DIR: "/tmp/With Space/MediaDesk" },
      platform: "darwin",
      homedir: "/Users/nathan",
    }),
    "/tmp/With Space/MediaDesk",
  );

  assert.equal(
    resolveDataDir({
      env: { APPDATA: "C:\\Users\\Nathan\\AppData\\Roaming" },
      platform: "win32",
      homedir: "C:\\Users\\Nathan",
    }),
    "C:\\Users\\Nathan\\AppData\\Roaming\\MediaDesk",
  );

  assert.equal(
    resolveDataDir({ env: {}, platform: "darwin", homedir: "/Users/nathan" }),
    path.posix.join("/Users/nathan", "Library", "Application Support", "MediaDesk"),
  );

  assert.equal(
    resolveDataDir({
      env: { XDG_DATA_HOME: "/home/nathan/.data with space" },
      platform: "linux",
      homedir: "/home/nathan",
    }),
    path.posix.join("/home/nathan/.data with space", "mediadesk"),
  );
});

test("file driver persists text and JSON atomically across instances", async (t) => {
  const rootDir = await tempRoot(t);
  const driver = new FileStorageDriver({ rootDir });

  assert.equal(await driver.readText("style/STYLE.md"), null);
  assert.equal(await driver.exists("style/STYLE.md"), false);

  const style = "# My Voice\n\nUse short sentences.\n";
  await driver.writeText("style/STYLE.md", style);
  await driver.writeJson("state/settings.json", { theme: "graphite", count: 2 });

  assert.equal(await driver.exists("style/STYLE.md"), true);
  assert.equal(await driver.readText("style/STYLE.md"), style);
  assert.deepEqual(await driver.readJson("state/settings.json"), {
    theme: "graphite",
    count: 2,
  });

  const reopened = new FileStorageDriver({ rootDir });
  assert.equal(await reopened.readText("style/STYLE.md"), style);
  assert.deepEqual(await reopened.readJson("state/settings.json"), {
    theme: "graphite",
    count: 2,
  });

  const onDisk = await fs.readFile(path.join(rootDir, "style", "STYLE.md"), "utf8");
  assert.equal(onDisk, style);
});

test("file driver rejects traversal, absolute and drive-letter keys", async (t) => {
  const rootDir = await tempRoot(t);
  const driver = new FileStorageDriver({ rootDir });

  for (const key of ["../escape.txt", "/etc/passwd", "C:\\Windows\\win.ini", "", "a/../../b"]) {
    await assert.rejects(driver.readText(key), StorageError);
    await assert.rejects(driver.writeText(key, "x"), StorageError);
  }
});

test("file driver reports corrupt JSON without destroying the file", async (t) => {
  const rootDir = await tempRoot(t);
  const driver = new FileStorageDriver({ rootDir });
  await driver.writeText("state/broken.json", "{not valid json");

  await assert.rejects(driver.readJson("state/broken.json"), (error: unknown) => {
    assert.ok(error instanceof StorageError);
    assert.equal(error.code, "corrupt_json");
    return true;
  });
  assert.equal(await driver.readText("state/broken.json"), "{not valid json");
});

test("memory driver implements the same contract and isolates instances", async () => {
  const first = new MemoryStorageDriver();
  const second = new MemoryStorageDriver();

  assert.equal(await first.readText("a/b.txt"), null);
  await first.writeText("a/b.txt", "hello");
  await first.writeJson("a/b.json", { ok: true });

  assert.equal(await first.readText("a/b.txt"), "hello");
  assert.deepEqual(await first.readJson("a/b.json"), { ok: true });
  assert.equal(await first.exists("a/b.txt"), true);
  assert.equal(await second.readText("a/b.txt"), null);
  await assert.rejects(first.readText("../nope"), StorageError);
});

test("vault encrypts credentials and exposes only masked previews", () => {
  const vault = new LocalCredentialVault("test-passphrase");
  const preview = vault.setSecret("douyin:cookie", TOKEN);

  assert.equal(preview.keyId, "douyin:cookie");
  assert.equal(preview.prefix, "sess****");
  assert.equal(vault.getSecret("douyin:cookie"), TOKEN);
  assert.equal(vault.getSecret("missing"), null);
  assert.deepEqual(vault.listPreviews(), [preview]);
  assert.ok(!JSON.stringify(vault.listPreviews()).includes(TOKEN));
});

test("vault persists ciphertext only and reloads with the right passphrase", async () => {
  const driver = new MemoryStorageDriver();
  const vault = await LocalCredentialVault.open("correct horse battery staple", { driver });
  const preview = vault.setSecret("mcp:notion", TOKEN);
  await vault.flush();

  const raw = await driver.readText("vault/credentials.json");
  assert.ok(raw);
  assert.ok(!raw.includes(TOKEN));
  assert.ok(!raw.includes("super-secret-value"));
  assert.ok(raw.includes(preview.prefix));

  const reopened = await LocalCredentialVault.open("correct horse battery staple", { driver });
  assert.equal(reopened.getSecret("mcp:notion"), TOKEN);
  assert.deepEqual(reopened.listPreviews(), [preview]);

  await assert.rejects(
    LocalCredentialVault.open("wrong passphrase", { driver }),
    VaultError,
  );
});

test("packages/core contains zero Electron imports", async () => {
  const coreDir = fileURLToPath(new URL("../packages/core", import.meta.url));
  const files: string[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".ts")) files.push(full);
    }
  }
  await walk(coreDir);
  assert.ok(files.length > 0);

  for (const file of files) {
    const content = await fs.readFile(file, "utf8");
    assert.ok(
      !/from\s+["']electron["']|import\(\s*["']electron["']\s*\)/.test(content),
      `Electron import found in ${file}`,
    );
  }
});
