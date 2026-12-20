import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  MigrationInputError,
  migrateLegacyLibrary,
} from "../apps/desktop/src/main/library-migration.ts";
import { libraryMigrationHandlers } from "../apps/desktop/src/main/handlers-migration.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { LibraryMigrationResult } from "../apps/desktop/src/shared/library-migration.ts";

async function tempDir(t: { after(fn: () => void | Promise<void>): void }, prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

function sha(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function pngBytes(marker: number): Buffer {
  const buffer = Buffer.alloc(64, marker);
  Buffer.from("89504e470d0a1a0a", "hex").copy(buffer);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1440, 20);
  return buffer;
}

interface SyntheticWork {
  marker: number;
  title: string;
  text: string;
}

async function writeWork(legacyRoot: string, id: string, work: SyntheticWork): Promise<void> {
  const dir = path.join(legacyRoot, "作品", id);
  await fsp.mkdir(path.join(dir, "中文配音"), { recursive: true });
  const cover = pngBytes(work.marker);
  const page = pngBytes(work.marker + 10);
  await fsp.writeFile(path.join(dir, "01-封面.png"), cover);
  await fsp.writeFile(path.join(dir, "02-图文.png"), page);
  await fsp.writeFile(path.join(dir, "正文.md"), work.text, "utf8");
  await fsp.writeFile(path.join(dir, "资料来源.txt"), "查询 · 测试来源\nhttps://example.org/source", "utf8");
  await fsp.writeFile(path.join(dir, "中文配音", "字幕.srt"), "1\n00:00:00,000 --> 00:00:03,000\n测试字幕\n", "utf8");
  const edition = sha(`${work.title}\n${work.text}\n${sha(cover)}\n${sha(page)}`);
  await fsp.writeFile(
    path.join(dir, "作品.json"),
    JSON.stringify({ title: work.title, files: ["01-封面.png", "02-图文.png"], edition }),
    "utf8",
  );
}

interface FileSnapshot {
  sha256: string;
  bytes: number;
  mtimeMs: number;
}

async function snapshot(root: string): Promise<Record<string, FileSnapshot>> {
  const out: Record<string, FileSnapshot> = {};
  async function walk(dir: string, prefix: string): Promise<void> {
    for (const entry of (await fsp.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, rel);
      else {
        const stat = await fsp.stat(full);
        const bytes = await fsp.readFile(full);
        out[rel] = { sha256: sha(bytes), bytes: bytes.length, mtimeMs: stat.mtimeMs };
      }
    }
  }
  await walk(root, "");
  return out;
}

async function exists(target: string): Promise<boolean> {
  try {
    await fsp.lstat(target);
    return true;
  } catch {
    return false;
  }
}

const WORK_A = "1766000000000-aaaaaa";
const WORK_B = "1766000000001-bbbbbb";
const WORK_BAD = "1766000000002-cccccc";

test("migrates a legacy library into an isolated copy with verifiable manifest and failures", async (t) => {
  const dataDir = await tempDir(t, "md-mig-data-");
  const legacy = await tempDir(t, "md-mig-legacy-");
  await writeWork(legacy, WORK_A, { marker: 0x11, title: "雨天手机摄影", text: "第一版正文" });
  await writeWork(legacy, WORK_B, { marker: 0x22, title: "雨天手机摄影", text: "修订版正文" });
  await fsp.mkdir(path.join(legacy, "作品", WORK_BAD), { recursive: true });
  await fsp.writeFile(path.join(legacy, "作品", WORK_BAD, "正文.md"), "缺作品清单", "utf8");
  const before = await snapshot(legacy);

  const result = await migrateLegacyLibrary(dataDir, legacy);
  assert.equal(result.status, "completed_with_failures");
  assert.equal(result.source, await fsp.realpath(legacy));
  assert.equal(result.destination, path.join(dataDir, "迁移副本", result.batchId));
  assert.equal(result.reportPath, path.join(result.destination!, "迁移报告.json"));
  assert.equal(result.recoverable, false);
  assert.equal(result.sourceUntouched, true);
  assert.match(result.batchId, /^mig-[a-z0-9]+-[a-f0-9]+$/);
  assert.deepEqual(result.summary, { works: 1, versions: 2, attachments: 12, failures: 1 });
  assert.equal(result.works.length, 2);
  assert.deepEqual(result.failures.map((row) => row.item), [WORK_BAD]);
  assert.match(result.failures[0]!.reason, /作品\.json/);

  const expected = {
    [WORK_A]: {
      title: "雨天手机摄影",
      version: sha(`雨天手机摄影\n第一版正文\n${sha(pngBytes(0x11))}\n${sha(pngBytes(0x1b))}`),
      files: ["01-封面.png", "02-图文.png", "中文配音/字幕.srt", "作品.json", "正文.md", "资料来源.txt"],
    },
    [WORK_B]: {
      title: "雨天手机摄影",
      version: sha(`雨天手机摄影\n修订版正文\n${sha(pngBytes(0x22))}\n${sha(pngBytes(0x2c))}`),
      files: ["01-封面.png", "02-图文.png", "中文配音/字幕.srt", "作品.json", "正文.md", "资料来源.txt"],
    },
  } as const;
  for (const work of result.works) {
    const want = expected[work.id as keyof typeof expected];
    assert.ok(want, work.id);
    assert.equal(work.title, want.title);
    assert.equal(work.version, want.version);
    assert.deepEqual(work.files.map((file) => file.path), [...want.files]);
    for (const file of work.files) {
      const copied: Buffer = await fsp.readFile(path.join(result.destination!, "作品", work.id, file.path));
      assert.equal(file.bytes, copied.length);
      assert.equal(file.sha256, sha(copied));
      if (process.platform !== "win32") {
        assert.equal((await fsp.stat(path.join(result.destination!, "作品", work.id, file.path))).mode & 0o777, 0o600);
      }
    }
  }
  const report = JSON.parse(await fsp.readFile(result.reportPath!, "utf8")) as LibraryMigrationResult;
  assert.deepEqual(report, result);
  assert.equal(await exists(path.join(dataDir, "作品")), false, "migration must not write into the formal library");
  assert.deepEqual(await snapshot(legacy), before, "source library must stay byte- and mtime-identical");
  assert.deepEqual((await fsp.readdir(path.join(dataDir, "迁移副本"))).sort(), [result.batchId]);
});

test("accepts the 作品 folder itself, reports a clean batch and rejects unsafe inputs", async (t) => {
  const legacy = await tempDir(t, "md-mig-clean-");
  await writeWork(legacy, WORK_A, { marker: 0x31, title: "留白构图", text: "正文甲" });
  await writeWork(legacy, WORK_B, { marker: 0x41, title: "三分构图", text: "正文乙" });

  const dataDir = await tempDir(t, "md-mig-clean-data-");
  const clean = await migrateLegacyLibrary(dataDir, path.join(legacy, "作品"));
  assert.equal(clean.status, "completed");
  assert.deepEqual(clean.summary, { works: 2, versions: 2, attachments: 12, failures: 0 });
  assert.deepEqual(clean.failures, []);
  assert.equal(clean.sourceUntouched, true);
  assert.ok(clean.destination && clean.reportPath);

  const emptyDir = await tempDir(t, "md-mig-invalid-");
  for (const source of ["", "   ", 42 as unknown as string, path.join(emptyDir, "missing"), emptyDir]) {
    await assert.rejects(() => migrateLegacyLibrary(dataDir, source), MigrationInputError);
  }
  // Source and destination must not overlap: current data dir contains 迁移副本.
  await fsp.mkdir(path.join(dataDir, "作品"), { recursive: true });
  await assert.rejects(() => migrateLegacyLibrary(dataDir, dataDir), /分离|重叠|源目录/);
  // Source that contains the destination data dir is refused as well.
  const nestedData = path.join(legacy, "current-data");
  await fsp.mkdir(nestedData, { recursive: true });
  await assert.rejects(() => migrateLegacyLibrary(nestedData, legacy), /分离|重叠|源目录/);
});

test("records refusals for symlinked or malformed work folders without following links", async (t) => {
  const dataDir = await tempDir(t, "md-mig-links-data-");
  const legacy = await tempDir(t, "md-mig-links-");
  const outside = await tempDir(t, "md-mig-outside-");
  await writeWork(legacy, WORK_A, { marker: 0x51, title: "可迁移作品", text: "正文" });
  const outsideWork = path.join(outside, "秘密");
  await fsp.mkdir(outsideWork, { recursive: true });
  await fsp.writeFile(path.join(outsideWork, "作品.json"), "{bad", "utf8");
  await fsp.symlink(outsideWork, path.join(legacy, "作品", WORK_B), "dir");

  const badJson = path.join(legacy, "作品", WORK_BAD);
  await fsp.mkdir(badJson, { recursive: true });
  await fsp.writeFile(path.join(badJson, "作品.json"), "{bad", "utf8");

  const result = await migrateLegacyLibrary(dataDir, legacy);
  assert.equal(result.status, "completed_with_failures");
  assert.equal(result.summary.works, 1);
  assert.equal(result.summary.versions, 1);
  assert.equal(result.summary.failures, 2);
  const reasons = Object.fromEntries(result.failures.map((row) => [row.item, row.reason]));
  assert.match(reasons[WORK_B]!, /软链接/);
  assert.match(reasons[WORK_BAD]!, /作品\.json/);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_B)), false);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_BAD)), false);
  assert.equal(await fsp.readFile(path.join(outsideWork, "作品.json"), "utf8"), "{bad");

  const linkedRoot = await tempDir(t, "md-mig-linked-root-");
  await fsp.mkdir(path.join(linkedRoot, "作品"), { recursive: true });
  await fsp.symlink(outsideWork, path.join(linkedRoot, "作品", WORK_A), "dir");
  const linked = await migrateLegacyLibrary(dataDir, linkedRoot);
  assert.equal(linked.status, "completed_with_failures");
  assert.equal(linked.summary.versions, 0);
  assert.match(linked.failures[0]!.reason, /软链接/);

  const brokenRoot = await tempDir(t, "md-mig-broken-root-");
  await fsp.symlink(outside, path.join(brokenRoot, "作品"), "dir");
  await assert.rejects(() => migrateLegacyLibrary(dataDir, brokenRoot), /软链接/);
});

test("ENOSPC-style write failure cleans partial copies, records the failure and preserves the source", async (t) => {
  const dataDir = await tempDir(t, "md-mig-full-data-");
  const legacy = await tempDir(t, "md-mig-full-");
  await writeWork(legacy, WORK_A, { marker: 0x61, title: "磁盘测试", text: "正文" });
  const before = await snapshot(legacy);

  const result = await migrateLegacyLibrary(dataDir, legacy, { failAfterFiles: 1 });
  assert.equal(result.status, "failed");
  assert.equal(result.destination, null);
  assert.equal(result.source, await fsp.realpath(legacy));
  assert.equal(result.recoverable, true);
  assert.equal(result.sourceUntouched, true);
  assert.equal(result.summary.works, 0);
  assert.equal(result.summary.versions, 0);
  assert.equal(result.summary.failures, result.failures.length);
  assert.ok(result.failures.length >= 1);
  assert.match(result.failures.map((row) => row.reason).join(" "), /磁盘空间不足|ENOSPC/);
  assert.match(result.message, /旧库/);
  assert.ok(result.reportPath);
  assert.equal(path.dirname(result.reportPath!), path.join(dataDir, "迁移副本", "失败记录"));
  const record = JSON.parse(await fsp.readFile(result.reportPath!, "utf8")) as LibraryMigrationResult;
  assert.equal(record.status, "failed");
  assert.equal(record.batchId, result.batchId);

  assert.deepEqual((await fsp.readdir(path.join(dataDir, "迁移副本"))).sort(), ["失败记录"]);
  assert.equal(await exists(path.join(dataDir, "迁移副本", result.batchId)), false);
  assert.equal(await exists(path.join(dataDir, "作品")), false);
  assert.deepEqual(await snapshot(legacy), before);
});

test("source changes during migration stop the copy and discard the partial destination", async (t) => {
  const dataDir = await tempDir(t, "md-mig-change-data-");
  const legacy = await tempDir(t, "md-mig-change-");
  await writeWork(legacy, WORK_A, { marker: 0x71, title: "原稿变化", text: "原始正文" });
  const original = await snapshot(legacy);

  const result = await migrateLegacyLibrary(dataDir, legacy, {
    onCopied: async () => {
      await fsp.writeFile(path.join(legacy, "作品", WORK_A, "正文.md"), "外部改动的正文", "utf8");
    },
  });
  assert.equal(result.status, "failed");
  assert.equal(result.destination, null);
  assert.equal(result.sourceUntouched, false);
  assert.equal(result.recoverable, true);
  assert.match(result.failures.map((row) => row.reason).join(" "), /变化/);
  assert.ok(result.reportPath && (await exists(result.reportPath)));
  assert.equal(await exists(path.join(dataDir, "迁移副本", result.batchId)), false);
  // The externally changed source is reported, never overwritten with the earlier bytes.
  assert.equal(await fsp.readFile(path.join(legacy, "作品", WORK_A, "正文.md"), "utf8"), "外部改动的正文");
  assert.equal(await fsp.readFile(path.join(legacy, "作品", WORK_B, "正文.md"), "utf8").catch(() => ""), "");
  const after = await snapshot(legacy);
  delete after[`作品/${WORK_A}/正文.md`];
  delete original[`作品/${WORK_A}/正文.md`];
  assert.deepEqual(after, original);
});

test("library:migrate IPC validates payloads and wires the E2E ENOSPC simulation seam", async (t) => {
  const dataDir = await tempDir(t, "md-mig-ipc-data-");
  const legacy = await tempDir(t, "md-mig-ipc-");
  await writeWork(legacy, WORK_A, { marker: 0x7a, title: "接口测试", text: "正文" });
  const handler = libraryMigrationHandlers({ dataDir } as unknown as DesktopIpcDependencies)["library:migrate"]!;

  for (const payload of [undefined, {}, { op: "migrate" }, { op: "other", source: legacy }]) {
    const result = await handler(payload);
    assert.equal(result.ok, false, JSON.stringify(payload));
    assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  const okResult = await handler({ op: "migrate", source: legacy });
  assert.ok(okResult.ok, okResult.ok ? "" : okResult.error.message);
  assert.equal((okResult.data as LibraryMigrationResult).status, "completed");

  const previousE2e = process.env.MEDIADESK_E2E;
  const previousSim = process.env.MEDIADESK_E2E_MIGRATION_ENOSPC;
  process.env.MEDIADESK_E2E = "1";
  process.env.MEDIADESK_E2E_MIGRATION_ENOSPC = "1";
  try {
    const failed = await handler({ op: "migrate", source: legacy });
    assert.ok(failed.ok, failed.ok ? "" : failed.error.message);
    assert.equal((failed.data as LibraryMigrationResult).status, "failed");
    assert.match((failed.data as LibraryMigrationResult).failures[0]!.reason, /磁盘空间不足|ENOSPC/);
    assert.equal(await exists(path.join(dataDir, "作品")), false);
  } finally {
    if (previousE2e === undefined) delete process.env.MEDIADESK_E2E;
    else process.env.MEDIADESK_E2E = previousE2e;
    if (previousSim === undefined) delete process.env.MEDIADESK_E2E_MIGRATION_ENOSPC;
    else process.env.MEDIADESK_E2E_MIGRATION_ENOSPC = previousSim;
  }
});
