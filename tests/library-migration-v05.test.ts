import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MigrationInputError, migrateLegacyLibrary } from "../apps/desktop/src/main/library-migration.ts";
import { saveWork, workHandlers } from "../apps/desktop/src/main/works.ts";
import { createCreatorAccount, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";

const WORK_A = "1766000000000-aaaaaa";
const WORK_B = "1766000000001-bbbbbb";
const WORK_C = "1766000000002-cccccc";
const PAGE_NAMES = ["01-封面.png", "02-图文.png", "03-图文.png", "04-图文.png"];

const sha = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

async function tempDir(t: { after(fn: () => void | Promise<void>): void }, prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.lstat(target);
    return true;
  } catch {
    return false;
  }
}

function png(marker: number): Buffer {
  const buffer = Buffer.alloc(64, marker);
  Buffer.from("89504e470d0a1a0a", "hex").copy(buffer);
  buffer.writeUInt32BE(1080, 16);
  buffer.writeUInt32BE(1440, 20);
  return buffer;
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  async function walk(dir: string, prefix: string): Promise<void> {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, rel);
      else {
        const bytes = await fs.readFile(full);
        out[rel] = `${sha(bytes)}:${bytes.length}`;
      }
    }
  }
  await walk(root, "");
  return out;
}

interface LegacyOptions {
  marker: number;
  title: string;
  text: string;
  digests?: boolean;
  schemaVersion?: number;
}

async function writeLegacyWork(legacy: string, id: string, options: LegacyOptions): Promise<string> {
  const dir = path.join(legacy, "作品", id);
  await fs.mkdir(dir, { recursive: true });
  const cover = png(options.marker);
  const page = png(options.marker + 10);
  const textBytes = Buffer.from(options.text);
  await fs.writeFile(path.join(dir, "01-封面.png"), cover);
  await fs.writeFile(path.join(dir, "02-图文.png"), page);
  await fs.writeFile(path.join(dir, "正文.md"), textBytes);
  const record: Record<string, unknown> = { title: options.title, files: ["01-封面.png", "02-图文.png"] };
  if (options.schemaVersion !== undefined) record.schemaVersion = options.schemaVersion;
  if (options.digests) {
    record.digests = {
      "01-封面.png": sha(cover),
      "02-图文.png": sha(page),
      "正文.md": sha(textBytes),
    };
  }
  await fs.writeFile(path.join(dir, "作品.json"), JSON.stringify(record));
  return dir;
}

function runWorks(dataDir: string) {
  return workHandlers({ dataDir } as unknown as DesktopIpcDependencies)["studio:works"]!;
}

test("V05-01 migration rejects hardlinked attachments and manifests without touching originals", async (t) => {
  const dataDir = await tempDir(t, "v05-hard-data-");
  const legacy = await tempDir(t, "v05-hard-legacy-");
  const outside = await tempDir(t, "v05-hard-out-");
  const workA = await writeLegacyWork(legacy, WORK_A, { marker: 0x11, title: "硬链接测试", text: "原始正文" });
  await writeLegacyWork(legacy, WORK_B, { marker: 0x22, title: "正常作品", text: "正常正文" });
  const outsideText = path.join(outside, "外部正文.md");
  await fs.writeFile(outsideText, "外部正文");
  await fs.unlink(path.join(workA, "正文.md"));
  await fs.link(outsideText, path.join(workA, "正文.md"));
  const before = await snapshot(legacy);

  const result = await migrateLegacyLibrary(dataDir, legacy);
  assert.equal(result.status, "completed_with_failures");
  const failed = result.failures.find((row) => row.item === WORK_A);
  assert.ok(failed && /硬链接/.test(failed.reason), JSON.stringify(result.failures));
  assert.equal(result.summary.versions, 1);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_A)), false);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_B)), true);
  assert.deepEqual(await snapshot(legacy), before);
  assert.equal(await fs.readFile(outsideText, "utf8"), "外部正文");

  const dataDir2 = await tempDir(t, "v05-hard-manifest-data-");
  const legacy2 = await tempDir(t, "v05-hard-manifest-legacy-");
  const workC = await writeLegacyWork(legacy2, WORK_A, { marker: 0x33, title: "清单硬链接", text: "正文" });
  const outsideManifest = path.join(outside, "作品.json");
  await fs.copyFile(path.join(workC, "作品.json"), outsideManifest);
  await fs.unlink(path.join(workC, "作品.json"));
  await fs.link(outsideManifest, path.join(workC, "作品.json"));
  const second = await migrateLegacyLibrary(dataDir2, legacy2);
  assert.equal(second.status, "completed_with_failures");
  assert.match(second.failures[0]!.reason, /硬链接/);
  assert.equal(second.summary.versions, 0);
  assert.equal(await exists(path.join(second.destination!, "作品", WORK_A)), false);
});

test("V05-01 migration fails closed on tampered digest manifests and future schemas", async (t) => {
  const dataDir = await tempDir(t, "v05-digest-data-");
  const legacy = await tempDir(t, "v05-digest-legacy-");
  const tampered = await writeLegacyWork(legacy, WORK_A, {
    marker: 0x11, title: "摘要被改", text: "原正文", digests: true, schemaVersion: 2,
  });
  await fs.writeFile(path.join(tampered, "正文.md"), "篡改正文");
  await writeLegacyWork(legacy, WORK_B, {
    marker: 0x22, title: "正常摘要", text: "完好正文", digests: true, schemaVersion: 2,
  });
  await writeLegacyWork(legacy, WORK_C, { marker: 0x33, title: "未来版本", text: "未来正文", schemaVersion: 99 });
  const before = await snapshot(legacy);

  const result = await migrateLegacyLibrary(dataDir, legacy);
  assert.equal(result.status, "completed_with_failures");
  assert.deepEqual(result.works.map((work) => work.id), [WORK_B]);
  const reasons = Object.fromEntries(result.failures.map((row) => [row.item, row.reason]));
  assert.match(reasons[WORK_A]!, /摘要|校验/);
  assert.match(reasons[WORK_C]!, /版本|只读/);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_A)), false);
  assert.equal(await exists(path.join(result.destination!, "作品", WORK_C)), false);
  assert.deepEqual(await snapshot(legacy), before);
});

test("V05-01 replaying a migrated copy with a tampered or corrupt report fails closed", async (t) => {
  const dataDir = await tempDir(t, "v05-replay-data-");
  const legacy = await tempDir(t, "v05-replay-legacy-");
  await writeLegacyWork(legacy, WORK_A, { marker: 0x11, title: "回放作品", text: "回放正文" });
  const first = await migrateLegacyLibrary(dataDir, legacy);
  assert.equal(first.status, "completed");
  const batch = first.destination!;
  await fs.appendFile(path.join(batch, "作品", WORK_A, "正文.md"), "篡改");
  const tamperedBefore = await snapshot(batch);
  const replayData = await tempDir(t, "v05-replay-data2-");
  await assert.rejects(
    () => migrateLegacyLibrary(replayData, batch),
    (error: unknown) => error instanceof MigrationInputError && /迁移报告|校验|只读/.test(error.message),
  );
  assert.deepEqual(await fs.readdir(replayData), []);
  assert.deepEqual(await snapshot(batch), tamperedBefore);

  await fs.writeFile(path.join(batch, "迁移报告.json"), "{bad");
  const corruptBefore = await snapshot(batch);
  const replayData2 = await tempDir(t, "v05-replay-data3-");
  await assert.rejects(
    () => migrateLegacyLibrary(replayData2, batch),
    (error: unknown) => error instanceof MigrationInputError && /迁移报告|损坏|只读/.test(error.message),
  );
  assert.deepEqual(await fs.readdir(replayData2), []);
  assert.deepEqual(await snapshot(batch), corruptBefore);
});

test("V05-01 saved works record additive schema, digests and account while preserving files list", async (t) => {
  const dataDir = await tempDir(t, "v05-manifest-");
  const files = new Map<string, string | Uint8Array>([
    ["01-封面.png", png(1)],
    ["02-图文.png", png(2)],
  ]);
  const saved = await saveWork(dataDir, "带摘要作品", "正文内容\n第二行", files, "资料来源：本地");
  const manifest = JSON.parse(await fs.readFile(path.join(saved.directory, "作品.json"), "utf8"));
  assert.equal(manifest.title, "带摘要作品");
  assert.deepEqual(manifest.files, ["01-封面.png", "02-图文.png"]);
  assert.ok(Number.isInteger(manifest.schemaVersion) && manifest.schemaVersion >= 2, "schemaVersion missing");
  assert.equal(manifest.accountId, null);
  assert.equal(manifest.digests["01-封面.png"], sha(files.get("01-封面.png") as Buffer));
  assert.equal(manifest.digests["正文.md"], sha(Buffer.from("正文内容\n第二行")));
  assert.equal(manifest.digests["资料来源.txt"], sha(Buffer.from("资料来源：本地")));

  const run = runWorks(dataDir);
  const copy = await run({ op: "read", id: path.basename(saved.directory), part: "copy" });
  assert.ok(copy.ok);
  assert.deepEqual(copy.data, { text: "正文内容\n第二行", notice: "资料来源：本地" });
});

test("V05-01 105 revisions reopen preserving every snapshot and attachment digest", async (t) => {
  const dataDir = await tempDir(t, "v05-revisions-");
  const saved: { id: string; dir: string; text: string; page: Buffer }[] = [];
  for (let index = 0; index < 105; index += 1) {
    const page = png(100 + index);
    const result = await saveWork(dataDir, "长文修订", `第 ${index + 1} 版正文`, new Map([["01-封面.png", page]]));
    saved.push({ id: path.basename(result.directory), dir: result.directory, text: `第 ${index + 1} 版正文`, page });
  }
  const run = runWorks(dataDir);
  const listed = await run({ op: "list" });
  assert.ok(listed.ok);
  const rows = listed.data as { id: string; title: string; count: number }[];
  assert.equal(rows.length, 105);
  assert.ok(rows.every((row) => row.title === "长文修订"));
  const ids = new Set(rows.map((row) => row.id));
  for (const item of saved) {
    assert.ok(ids.has(item.id), item.id);
    const manifest = JSON.parse(await fs.readFile(path.join(item.dir, "作品.json"), "utf8"));
    assert.equal(manifest.digests["正文.md"], sha(Buffer.from(item.text)));
    assert.equal(manifest.digests["01-封面.png"], sha(item.page));
    const copy = await run({ op: "read", id: item.id, part: "copy" });
    assert.ok(copy.ok);
    assert.equal((copy.data as { text: string }).text, item.text);
    const page = await run({ op: "read", id: item.id, page: 0 });
    assert.ok(page.ok);
    const { image } = page.data as { image: string };
    assert.equal(sha(Buffer.from(image.slice(image.indexOf(",") + 1), "base64")), sha(item.page));
  }
});

async function writeVersionOneWork(folder: string, title: string, text: string): Promise<void> {
  await fs.mkdir(folder, { recursive: true });
  const pages = [1, 2, 3, 4].map((marker) => png(marker));
  for (let index = 0; index < PAGE_NAMES.length; index += 1) {
    await fs.writeFile(path.join(folder, PAGE_NAMES[index]!), pages[index]!);
  }
  await fs.writeFile(path.join(folder, "正文.md"), text);
  await fs.writeFile(path.join(folder, "作品.json"), JSON.stringify({ title, files: PAGE_NAMES }));
}

test("V05-01 older-schema works reopen read-only and reject delivery writes", async (t) => {
  const dataDir = await tempDir(t, "v05-v1-");
  const id = WORK_A;
  await writeVersionOneWork(path.join(dataDir, "作品", id), "旧版作品", "一\n二\n三\n四");
  const before = await snapshot(path.join(dataDir, "作品", id));
  const run = runWorks(dataDir);
  const copy = await run({ op: "read", id, part: "copy" });
  assert.ok(copy.ok);
  assert.equal((copy.data as { text: string }).text, "一\n二\n三\n四");
  const prepared = await run({ op: "prepare", id, format: "images" });
  assert.equal(prepared.ok, false);
  assert.match((prepared.error as { message: string }).message, /只读|版本|另存/);
  assert.deepEqual(await snapshot(path.join(dataDir, "作品", id)), before);
  assert.equal(await exists(path.join(dataDir, "作品", id, "小红书图文")), false);
});

test("V05-01 tampered, corrupt, future-schema and hardlinked works fail closed", async (t) => {
  const dataDir = await tempDir(t, "v05-integrity-");
  const outside = await tempDir(t, "v05-integrity-out-");
  const run = runWorks(dataDir);

  const tampered = await saveWork(dataDir, "被改正文", "原始正文", new Map([["01-封面.png", png(1)]]));
  const tamperedId = path.basename(tampered.directory);
  await fs.writeFile(path.join(tampered.directory, "正文.md"), "外部篡改正文");
  const tamperedBefore = await snapshot(tampered.directory);
  const readTampered = await run({ op: "read", id: tamperedId, part: "copy" });
  assert.equal(readTampered.ok, false);
  assert.match((readTampered.error as { message: string }).message, /摘要|校验|只读/);
  const prepareTampered = await run({ op: "prepare", id: tamperedId, format: "images" });
  assert.equal(prepareTampered.ok, false);
  assert.deepEqual(await snapshot(tampered.directory), tamperedBefore);
  const listed = await run({ op: "list" });
  assert.ok(listed.ok);
  assert.ok(!(listed.data as { id: string }[]).some((row) => row.id === tamperedId));

  const corrupt = await saveWork(dataDir, "损坏清单", "正文", new Map([["01-封面.png", png(2)]]));
  const corruptId = path.basename(corrupt.directory);
  await fs.writeFile(path.join(corrupt.directory, "作品.json"), "{bad");
  const corruptBefore = await snapshot(corrupt.directory);
  const readCorrupt = await run({ op: "read", id: corruptId, part: "copy" });
  assert.equal(readCorrupt.ok, false);
  assert.match((readCorrupt.error as { message: string }).message, /作品\.json|校验|只读/);
  assert.deepEqual(await snapshot(corrupt.directory), corruptBefore);

  const future = await saveWork(dataDir, "未来格式", "正文", new Map([["01-封面.png", png(3)]]));
  const futureId = path.basename(future.directory);
  const futureManifest = JSON.parse(await fs.readFile(path.join(future.directory, "作品.json"), "utf8"));
  futureManifest.schemaVersion = 99;
  await fs.writeFile(path.join(future.directory, "作品.json"), JSON.stringify(futureManifest));
  const futureBefore = await snapshot(future.directory);
  const readFuture = await run({ op: "read", id: futureId, part: "copy" });
  assert.equal(readFuture.ok, false);
  assert.match((readFuture.error as { message: string }).message, /版本|只读|升级/);
  const prepareFuture = await run({ op: "prepare", id: futureId, format: "images" });
  assert.equal(prepareFuture.ok, false);
  assert.deepEqual(await snapshot(future.directory), futureBefore);

  const v1Id = WORK_B;
  const outsideText = path.join(outside, "共享.md");
  await fs.writeFile(outsideText, "一\n二\n三\n四");
  await writeVersionOneWork(path.join(dataDir, "作品", v1Id), "硬链接旧作", "一\n二\n三\n四");
  await fs.unlink(path.join(dataDir, "作品", v1Id, "正文.md"));
  await fs.link(outsideText, path.join(dataDir, "作品", v1Id, "正文.md"));
  const readLinked = await run({ op: "read", id: v1Id, part: "copy" });
  assert.equal(readLinked.ok, false);
  assert.match((readLinked.error as { message: string }).message, /硬链接/);
  assert.equal(await fs.readFile(outsideText, "utf8"), "一\n二\n三\n四");
});

test("V05-01 same-titled works stay isolated across creator accounts", async (t) => {
  const dataDir = await tempDir(t, "v05-accounts-");
  const stateA = await createCreatorAccount(dataDir, "账号甲");
  const idA = stateA.currentId!;
  assert.ok(idA);
  const savedA = await saveWork(dataDir, "同名主题", "甲账号正文", new Map([["01-封面.png", png(1)]]));
  const idAWork = path.basename(savedA.directory);
  const folderA = path.join(dataDir, "creator", "accounts", idA, "作品", idAWork);
  assert.equal(await exists(path.join(folderA, "作品.json")), true);
  assert.equal(await exists(path.join(dataDir, "作品")), false);
  const snapshotA = await snapshot(folderA);

  const stateB = await createCreatorAccount(dataDir, "账号乙");
  const idB = stateB.currentId!;
  assert.notEqual(idA, idB);
  const runB = runWorks(dataDir);
  const listB = await runB({ op: "list" });
  assert.ok(listB.ok);
  assert.deepEqual(listB.data, []);
  const readAfromB = await runB({ op: "read", id: idAWork, part: "copy" });
  assert.equal(readAfromB.ok, false);
  assert.equal(await fs.readFile(path.join(folderA, "作品.json"), "utf8").then((raw) => JSON.parse(raw).accountId), idA);

  const savedB = await saveWork(dataDir, "同名主题", "乙账号正文", new Map([["01-封面.png", png(2)]]));
  const idBWork = path.basename(savedB.directory);
  const listB2 = await runB({ op: "list" });
  assert.ok(listB2.ok);
  const rowsB = listB2.data as { id: string; title: string }[];
  assert.deepEqual(rowsB.map((row) => row.id), [idBWork]);
  assert.equal(rowsB[0]!.title, "同名主题");
  const copyB = await runB({ op: "read", id: idBWork, part: "copy" });
  assert.ok(copyB.ok);
  assert.equal((copyB.data as { text: string }).text, "乙账号正文");
  assert.deepEqual(await snapshot(folderA), snapshotA);

  const switched = await selectCreatorAccount(dataDir, idA);
  assert.equal(switched.currentId, idA);
  const runA = runWorks(dataDir);
  const listA = await runA({ op: "list" });
  assert.ok(listA.ok);
  const rowsA = listA.data as { id: string; title: string }[];
  assert.deepEqual(rowsA.map((row) => row.id), [idAWork]);
  const copyA = await runA({ op: "read", id: idAWork, part: "copy" });
  assert.ok(copyA.ok);
  assert.equal((copyA.data as { text: string }).text, "甲账号正文");

  const defaultState = await selectCreatorAccount(dataDir, null);
  assert.equal(defaultState.currentId, null);
  const runDefault = runWorks(dataDir);
  const listDefault = await runDefault({ op: "list" });
  assert.ok(listDefault.ok);
  assert.deepEqual(listDefault.data, []);
});

test("V05-01 default account read keeps 作品 layout and creates no extra files", async (t) => {
  const dataDir = await tempDir(t, "v05-default-");
  const saved = await saveWork(dataDir, "默认作品", "默认正文", new Map([["01-封面.png", png(5)]]));
  assert.deepEqual(await fs.readdir(dataDir), ["作品"]);
  const run = runWorks(dataDir);
  const list = await run({ op: "list" });
  assert.ok(list.ok);
  assert.equal((list.data as unknown[]).length, 1);
  const copy = await run({ op: "read", id: path.basename(saved.directory), part: "copy" });
  assert.ok(copy.ok);
  assert.deepEqual(await fs.readdir(dataDir), ["作品"]);
  assert.equal(await exists(path.join(dataDir, "creator")), false);
});

test("V05-01 failed save rolls back staging without altering prior versions", async (t) => {
  const dataDir = await tempDir(t, "v05-rollback-");
  const first = await saveWork(dataDir, "稳定作品", "第一版", new Map([["01-封面.png", png(7)]]));
  const before = await snapshot(first.directory);
  await assert.rejects(
    saveWork(dataDir, "稳定作品", "第二版", new Map<string, string | Uint8Array>([["01-封面.png", png(8)], ["../非法.png", png(9)]])),
  );
  assert.deepEqual(await snapshot(first.directory), before);
  assert.deepEqual((await fs.readdir(dataDir)).filter((name) => name.startsWith(".work-")), []);
  const run = runWorks(dataDir);
  const list = await run({ op: "list" });
  assert.ok(list.ok);
  assert.equal((list.data as unknown[]).length, 1);
});
