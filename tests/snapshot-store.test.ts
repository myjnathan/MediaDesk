import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { SnapshotStore, SnapshotStoreError } from "../apps/desktop/src/core/snapshot-store.ts";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";
import { SUPPORTED_PLATFORMS } from "../apps/desktop/src/adapters/platforms.ts";

function makeSnapshot(
  platform: PlatformId,
  overrides: Partial<AccountMetricSnapshot> = {},
): AccountMetricSnapshot {
  return {
    platform,
    accountName: `${platform}-account`,
    followers: 100,
    viewsLast7d: 1000,
    syncedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

async function tempStore(t: TestContext): Promise<{ filePath: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "creatorhub-snapshots-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return { filePath: path.join(dir, "nested", "snapshots.json") };
}

test("persists snapshots atomically and reloads in a new instance", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  const snapshot = makeSnapshot("douyin", {
    followers: 10,
    syncedAt: "2026-12-06T01:00:00.000Z",
  });
  await store.save(snapshot);

  const onDisk = JSON.parse(await fs.readFile(filePath, "utf8")) as {
    version: number;
    snapshots: AccountMetricSnapshot[];
  };
  assert.equal(onDisk.version, 1);
  assert.equal(onDisk.snapshots.length, 1);

  const reloaded = new SnapshotStore({ filePath });
  assert.deepEqual(await reloaded.list(), [snapshot]);
});

test("upserts by platform keeping only the latest snapshot", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  await store.save(makeSnapshot("xiaohongshu", { followers: 1, syncedAt: "2026-12-06T01:00:00.000Z" }));
  await store.save(makeSnapshot("xiaohongshu", { followers: 2, syncedAt: "2026-12-06T02:00:00.000Z" }));

  const items = await store.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].followers, 2);
  assert.equal(items[0].syncedAt, "2026-12-06T02:00:00.000Z");
});

test("lists newest first, supports platform filtering and limit", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  await store.save(makeSnapshot("douyin", { syncedAt: "2026-12-06T01:00:00.000Z" }));
  await store.save(makeSnapshot("sspai", { syncedAt: "2026-12-06T03:00:00.000Z" }));
  await store.save(makeSnapshot("x", { syncedAt: "2026-12-06T02:00:00.000Z" }));

  assert.deepEqual(
    (await store.list()).map((item) => item.platform),
    ["sspai", "x", "douyin"],
  );
  assert.deepEqual(
    (await store.list({ limit: 2 })).map((item) => item.platform),
    ["sspai", "x"],
  );
  assert.deepEqual(await store.list({ limit: 0 }), []);
  assert.deepEqual(await store.list({ limit: -5 }), []);
  assert.deepEqual(
    (await store.list({ platform: "x" })).map((item) => item.platform),
    ["x"],
  );
});

test("keeps all eight platforms under concurrent saves", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  await Promise.all(
    SUPPORTED_PLATFORMS.map((descriptor, index) =>
      store.save(makeSnapshot(descriptor.id, { syncedAt: `2026-12-06T0${index}:00:00.000Z` })),
    ),
  );

  const reloaded = new SnapshotStore({ filePath });
  const items = await reloaded.list();
  assert.equal(items.length, 8);
  assert.deepEqual(
    new Set(items.map((item) => item.platform)),
    new Set(SUPPORTED_PLATFORMS.map((descriptor) => descriptor.id)),
  );

  const latest = await reloaded.latestByPlatform();
  assert.equal(Object.keys(latest).length, 8);
  assert.equal(latest.douyin?.platform, "douyin");
});

test("returns deep copies so callers cannot mutate stored state", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  await store.save(makeSnapshot("douyin"));

  const items = await store.list();
  items[0].followers = 999999;
  items[0].accountName = "tampered";

  const again = await store.list();
  assert.equal(again[0].followers, 100);
  assert.equal(again[0].accountName, "douyin-account");

  const latest = await store.latestByPlatform();
  assert.ok(latest.douyin);
  latest.douyin.followers = 123;
  assert.equal((await store.latestByPlatform()).douyin?.followers, 100);
});

test("throws SnapshotStoreError on corrupt JSON without touching the file", async (t) => {
  const { filePath } = await tempStore(t);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const corrupt = "{not valid json";
  await fs.writeFile(filePath, corrupt, "utf8");

  const store = new SnapshotStore({ filePath });
  await assert.rejects(store.list(), SnapshotStoreError);
  assert.equal(await fs.readFile(filePath, "utf8"), corrupt);
});

test("throws SnapshotStoreError on unsupported file version", async (t) => {
  const { filePath } = await tempStore(t);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify({ version: 2, snapshots: [] }), "utf8");

  await assert.rejects(new SnapshotStore({ filePath }).list(), SnapshotStoreError);
});

test("rejects invalid snapshots with SnapshotStoreError", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  const invalid: AccountMetricSnapshot[] = [
    makeSnapshot("douyin", { followers: -1 }),
    makeSnapshot("douyin", { viewsLast7d: 1.5 }),
    makeSnapshot("douyin", { accountName: "   " }),
    makeSnapshot("douyin", { syncedAt: "not-a-date" }),
    makeSnapshot("unknown" as PlatformId),
  ];

  for (const snapshot of invalid) {
    await assert.rejects(store.save(snapshot), SnapshotStoreError);
  }
  assert.deepEqual(await store.list(), []);
});

test("ignores non-snapshot fields so credentials never reach disk", async (t) => {
  const { filePath } = await tempStore(t);
  const store = new SnapshotStore({ filePath });
  const withExtra = {
    ...makeSnapshot("douyin"),
    cookie: "session-secret-value",
    apiKey: "sk-secret-value",
  } as AccountMetricSnapshot;
  await store.save(withExtra);

  const raw = await fs.readFile(filePath, "utf8");
  assert.ok(!raw.includes("session-secret-value"));
  assert.ok(!raw.includes("sk-secret-value"));
  const items = await store.list();
  assert.deepEqual(Object.keys(items[0]).sort(), [
    "accountName",
    "followers",
    "platform",
    "syncedAt",
    "viewsLast7d",
  ]);
});
