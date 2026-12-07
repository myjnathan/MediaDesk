import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  FileStorageDriver,
  StorageError,
} from "../packages/core/src/storage/storage-driver.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import {
  LocalCredentialVault,
  VAULT_STORAGE_KEY,
} from "../packages/core/src/vault/credential-vault.ts";

interface Draft {
  id: string;
  title: string;
  markdown: string;
}

async function tempRoot(t: TestContext): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-sqlite-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test("sqlite driver round-trips JSON and text, validates keys, and rejects corrupt JSON", async (t) => {
  const root = await tempRoot(t);
  const driver = new SqliteStorageDriver({ rootDir: root });

  assert.equal(await driver.readJson("runtime/missing.json"), null);
  assert.equal(await driver.exists("runtime/missing.json"), false);

  const drafts: Draft[] = [{ id: "d1", title: "标题", markdown: "正文" }];
  await driver.writeJson("runtime/drafts.json", drafts);
  assert.deepEqual(await driver.readJson("runtime/drafts.json"), drafts);
  assert.equal(await driver.exists("runtime/drafts.json"), true);

  await driver.writeText("style/STYLE.md", "# 风格指南");
  assert.equal(await driver.readText("style/STYLE.md"), "# 风格指南");
  assert.equal(driver.readTextSync("style/STYLE.md"), "# 风格指南");

  // Rewriting a key replaces the value instead of appending.
  const rewritten: Draft[] = [{ id: "d2", title: "新草稿", markdown: "新正文" }];
  await driver.writeJson("runtime/drafts.json", rewritten);
  assert.deepEqual(await driver.readJson("runtime/drafts.json"), rewritten);

  await driver.writeText("corrupt/value.json", "{not json");
  await assert.rejects(driver.readJson("corrupt/value.json"), /corrupt_json/);

  await assert.rejects(
    driver.writeText("../escape.md", "x"),
    (error: unknown) => error instanceof StorageError && error.code === "invalid_key",
  );

  driver.close();
  assert.throws(() => driver.readTextSync("style/STYLE.md"), /closed/);

  // A reopened instance sees the committed values.
  const reopened = new SqliteStorageDriver({ rootDir: root });
  assert.deepEqual(await reopened.readJson("runtime/drafts.json"), rewritten);
  reopened.close();
});

test("first open migrates legacy encrypted vault and draft JSON, then runs only once", async (t) => {
  const root = await tempRoot(t);
  const legacy = new FileStorageDriver({ rootDir: root });

  const vault = new LocalCredentialVault("legacy-passphrase", { driver: legacy });
  const secret = "legacy-secret-value-123456";
  vault.setSecret("llm:apiKey", secret);
  await vault.flush();

  const legacyDrafts: Draft[] = [
    { id: "draft_legacy", title: "迁移草稿", markdown: "旧系统内容 legacy-body-token" },
  ];
  await legacy.writeJson("runtime/drafts.json", legacyDrafts);

  const driver = new SqliteStorageDriver({ rootDir: root });

  const snapshot = driver.readJsonSync<{ version: number; records: unknown[] }>(VAULT_STORAGE_KEY);
  assert.ok(snapshot);
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.records.length, 1);
  assert.ok(!JSON.stringify(snapshot).includes(secret), "vault snapshot stored plaintext");

  const migrated = await LocalCredentialVault.open("legacy-passphrase", { driver });
  assert.equal(migrated.getSecret("llm:apiKey"), secret);
  assert.deepEqual(await driver.readJson("runtime/drafts.json"), legacyDrafts);

  const migratedHits = await driver.search("legacy-body-token");
  assert.ok(migratedHits.some((hit) => hit.docId === "draft_legacy"));

  // Changing legacy files after migration must not overwrite the SQLite copy.
  await legacy.writeJson("runtime/drafts.json", [
    { id: "draft_late", title: "迟到的写入", markdown: "should-never-be-migrated" },
  ]);
  driver.close();

  const again = new SqliteStorageDriver({ rootDir: root });
  assert.deepEqual(await again.readJson("runtime/drafts.json"), legacyDrafts);
  again.close();
});

test("FTS indexes drafts and chat history for CJK, English, scoped and short queries", async (t) => {
  const root = await tempRoot(t);
  const driver = new SqliteStorageDriver({ rootDir: root });

  await driver.writeJson("runtime/drafts.json", [
    { id: "d1", title: "人工智能趋势", markdown: "这是一篇关于人工智能与创作者的深度草稿" },
    { id: "d2", title: "Product notes", markdown: "artificial intelligence and creators" },
  ]);
  await driver.writeJson("runtime/chat-history.json", [
    { id: "t1", role: "user", content: "请帮我写一篇小红书种草文案" },
    { id: "t2", role: "assistant", content: "好的，先从产品访谈开始" },
  ]);

  const chinese = await driver.search("人工智能");
  assert.equal(chinese[0]?.docId, "d1");
  assert.equal(chinese[0]?.title, "人工智能趋势");

  const english = await driver.search("intelligence");
  assert.ok(english.some((hit) => hit.docId === "d2"));

  const chat = await driver.search("产品访谈");
  assert.ok(chat.some((hit) => hit.docId === "t2"));

  const scoped = await driver.search("人工智能", { key: "runtime/drafts.json" });
  assert.ok(scoped.length > 0);
  assert.ok(scoped.every((hit) => hit.key === "runtime/drafts.json"));

  // Two-character queries fall back to LIKE because trigram needs three characters.
  const short = await driver.search("草稿");
  assert.ok(short.some((hit) => hit.docId === "d1"));

  assert.deepEqual(await driver.search("   "), []);

  // Reindexing a collection drops tokens that no longer exist.
  await driver.writeJson("runtime/drafts.json", [
    { id: "d1", title: "全新标题", markdown: "完全不同的内容" },
  ]);
  assert.equal((await driver.search("人工智能")).length, 0);
  driver.close();
});

test("FTS query over 1200 drafts returns in under 50ms", async (t) => {
  const root = await tempRoot(t);
  const driver = new SqliteStorageDriver({ rootDir: root });

  const drafts = Array.from({ length: 1200 }, (_, index) => ({
    id: `draft_${index}`,
    title: `草稿 ${index}`,
    markdown: `创作者内容 token-${index} 关于创作者工具的记录`,
  }));
  await driver.writeJson("runtime/drafts.json", drafts);

  await driver.search("创作者工具"); // warm the statement cache

  const durations: number[] = [];
  for (let run = 0; run < 3; run += 1) {
    const started = performance.now();
    const hits = await driver.search("创作者工具");
    durations.push(performance.now() - started);
    assert.ok(hits.length > 0);
    assert.ok(hits.length <= 20);
  }

  const best = Math.min(...durations);
  assert.ok(best < 50, `FTS query took ${best.toFixed(2)}ms (expected < 50ms)`);
  driver.close();
});

test("uses the built-in node:sqlite module with zero native npm sqlite dependencies", async (t) => {
  const root = await tempRoot(t);
  const driver = new SqliteStorageDriver({ rootDir: root });
  assert.equal(driver.dbPath, path.join(root, "mediadesk.db"));
  driver.close();

  const pkg = JSON.parse(
    await fs.readFile(path.join(process.cwd(), "package.json"), "utf8"),
  ) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const nativePackage of [
    "better-sqlite3",
    "sqlite3",
    "node-sqlite3",
    "@journeyapps/sqlcipher",
  ]) {
    assert.equal(
      nativePackage in declared,
      false,
      `${nativePackage} must not be declared; node:sqlite is built in`,
    );
  }
});
