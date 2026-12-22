import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { creatorWiki } from "../apps/desktop/src/main/creator-wiki.ts";
import { libraryHandlers } from "../apps/desktop/src/main/handlers-library.ts";
import { createCreatorAccount, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

type LibraryFolder = { id: string; name: string; path: string; readOnly: boolean; revokedAt?: string };
type LibraryEntry = { name: string; relPath: string; kind: string; mediaKind?: string; note?: string; hasNote: boolean };
type LibraryAlert = { relPath: string; previousDigest: string; digest: string };
type LibraryNote = { relPath: string; note: string; digest: string; changed?: boolean };
type LibraryChange = { previousDigest: string; digest: string; relPath: string };
type LibraryState = { folders: LibraryFolder[]; revokedCount: number; notes: LibraryNote[]; alerts: LibraryAlert[] };
type LibraryBrowse = { relPath: string; parent: string | null; entries: LibraryEntry[]; total: number; truncated: boolean };
type LibraryRead = { name: string; relPath: string; mediaKind: string; digest: string; excerpt: string; note?: string; noteCurrent: boolean; preview?: string; changed: boolean; alerts: LibraryChange[] };
type LibrarySearch = { hits: Array<{ folderId: string; relPath: string; name: string; excerpt: string }> };
type LibraryRecall = { text: string; citations: Array<{ folderId: string; relPath: string }> };
type Reference = { kind: "file" | "wiki"; title: string; name: string; localText: string; reference: string; relPath?: string; topicId?: string; folderId?: string };
type Topic = { id: string; title: string; overview: string; points: string[]; manualOpinion: string; citations: Array<{ relPath: string; excerpt: string; digest: string }>; excludedCitations: number; sourceAlerts: Array<{ relPath: string; previousDigest: string; digest: string }> };
type Attach = { folder: LibraryFolder; folders: LibraryFolder[] };

async function tempDir(t: { after(fn: () => void | Promise<void>): void }): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "md-u02-"));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  return dir;
}

const lib = async <T>(dir: string, action: Record<string, unknown>) => (await creatorLibrary(dir, action)) as T;
const wiki = async <T>(dir: string, action: Record<string, unknown>) => (await creatorWiki(dir, action)) as T;

async function snapshot(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  async function walk(cur: string, rel: string) {
    for (const entry of await fsp.readdir(cur, { withFileTypes: true })) {
      const abs = path.join(cur, entry.name);
      const key = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isSymbolicLink()) {
        out[key] = "link:" + (await fsp.readlink(abs));
        continue;
      }
      if (entry.isDirectory()) {
        await walk(abs, key);
        continue;
      }
      const stat = await fsp.lstat(abs);
      const hash = crypto.createHash("sha256").update(await fsp.readFile(abs)).digest("hex");
      out[key] = stat.nlink + ":" + hash;
    }
  }
  await walk(dir, "");
  return out;
}

async function setupFolder(root: string): Promise<string> {
  const folder = path.join(root, "素材库");
  await fsp.mkdir(path.join(folder, "外景", "晨雾"), { recursive: true });
  await fsp.writeFile(path.join(folder, "拍摄说明.md"), "# 湖岸镜头\n清晨 00:08 小舟驶入画面。\n", "utf8");
  await fsp.writeFile(path.join(folder, "湖岸.png"), PNG);
  await fsp.writeFile(path.join(folder, "湖岸.mov"), Buffer.from("fake video bytes 00:08"));
  await fsp.writeFile(path.join(folder, ".hidden"), "hidden");
  await fsp.writeFile(path.join(folder, "外景", "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
  await fsp.writeFile(path.join(folder, "外景", "晨雾", "晨雾.md"), "晨雾里远山层次变淡。", "utf8");
  const outside = path.join(root, "outside.txt");
  await fsp.writeFile(outside, "外部文件", "utf8");
  await fsp.symlink(outside, path.join(folder, "链接.txt"));
  await fsp.link(outside, path.join(folder, "硬链接.txt"));
  return folder;
}

test("U02-01 authorized folders attach read-only and reject unsafe paths without touching originals", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const before = await snapshot(folder);
  const attached = await lib<Attach>(dir, { op: "attach", path: folder });
  assert.equal(attached.folder.name, "素材库");
  assert.equal(attached.folder.readOnly, true);
  assert.equal(attached.folders.length, 1);
  assert.match(attached.folder.id, /^fl_/);
  const raw = JSON.parse(await fsp.readFile(path.join(dir, "creator", "library.json"), "utf8")) as {
    version: number;
    folders: Array<{ path: string }>;
  };
  assert.equal(raw.version, 1);
  assert.equal(raw.folders[0]!.path, folder);
  const again = await lib<Attach>(dir, { op: "attach", path: folder });
  assert.equal(again.folder.id, attached.folder.id);
  assert.equal(again.folders.length, 1);
  await assert.rejects(() => lib(dir, { op: "attach", path: "relative/folder" }), /绝对路径|路径/);
  await assert.rejects(() => lib(dir, { op: "attach", path: folder + "/../outside" }), /相对|路径/);
  await assert.rejects(() => lib(dir, { op: "attach", path: folder + "\u0001" }), /控制字符|路径/);
  const linkRoot = path.join(root, "link-root");
  await fsp.symlink(folder, linkRoot);
  await assert.rejects(() => lib(dir, { op: "attach", path: linkRoot }), /软链接/);
  assert.deepEqual(await snapshot(folder), before);
});

test("U02-01 progressive directory listing exposes one level and skips hidden, symlink and hardlink entries", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const { folder: attached } = await lib<Attach>(dir, { op: "attach", path: folder });
  const top = await lib<LibraryBrowse>(dir, { op: "browse", folderId: attached.id, relPath: "" });
  assert.equal(top.parent, null);
  const names = top.entries.map((entry) => entry.name);
  assert.ok(names.includes("拍摄说明.md"));
  assert.ok(names.includes("外景"));
  assert.equal(names.includes(".hidden"), false);
  assert.equal(names.includes("链接.txt"), false);
  assert.equal(names.includes("硬链接.txt"), false);
  assert.equal(names.includes("湖面.txt"), false, "nested files must not be dumped at root");
  const sub = await lib<LibraryBrowse>(dir, { op: "browse", folderId: attached.id, relPath: "外景" });
  assert.equal(sub.parent, "");
  assert.ok(sub.entries.some((entry) => entry.name === "湖面.txt" && entry.kind === "file"));
  const deep = await lib<LibraryBrowse>(dir, { op: "browse", folderId: attached.id, relPath: "外景/晨雾" });
  assert.equal(deep.parent, "外景");
  await assert.rejects(() => lib(dir, { op: "browse", folderId: attached.id, relPath: "../outside" }), /相对|路径|不可/);
  await assert.rejects(() => lib(dir, { op: "browse", folderId: attached.id, relPath: "外景/../../outside" }), /相对|路径|不可/);
});

test("U02-01 file excerpts, SHA-256 tracking, media preview and persistent manual notes", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const before = await snapshot(folder);
  const { folder: attached } = await lib<Attach>(dir, { op: "attach", path: folder });
  const doc = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "拍摄说明.md" });
  assert.match(doc.digest, /^[0-9a-f]{64}$/);
  assert.equal(doc.mediaKind, "text");
  assert.ok(doc.excerpt.includes("小舟驶入画面"));
  const image = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "湖岸.png" });
  assert.equal(image.mediaKind, "image");
  assert.ok(image.preview?.startsWith("data:image/png;base64,"));
  const clip = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "湖岸.mov" });
  assert.equal(clip.mediaKind, "video");
  const noted = await lib<{ note: LibraryNote }>(dir, {
    op: "note", folderId: attached.id, relPath: "湖岸.mov", note: "00:08–00:16 小舟从雾中驶入",
  });
  assert.equal(noted.note.note, "00:08–00:16 小舟从雾中驶入");
  assert.equal(noted.note.digest, clip.digest);
  const persisted = await fsp.readFile(path.join(dir, "creator", "library.json"), "utf8");
  assert.ok(persisted.includes("小舟从雾中驶入"));
  const state = await lib<LibraryState>(dir, { op: "state" });
  assert.equal(state.notes.length, 1);
  const reread = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "湖岸.mov" });
  assert.equal(reread.note, "00:08–00:16 小舟从雾中驶入");
  assert.equal(reread.noteCurrent, true);
  const top = await lib<LibraryBrowse>(dir, { op: "browse", folderId: attached.id, relPath: "" });
  const entry = top.entries.find((item) => item.name === "湖岸.mov");
  assert.equal(entry?.hasNote, true);
  assert.equal(entry?.note, "00:08–00:16 小舟从雾中驶入");
  await assert.rejects(() => lib(dir, { op: "read", folderId: attached.id, relPath: "链接.txt" }), /软链接/);
  await assert.rejects(() => lib(dir, { op: "note", folderId: attached.id, relPath: "硬链接.txt", note: "x" }), /硬链接/);
  assert.deepEqual(await snapshot(folder), before);
});

test("U02-01 external file replacement raises digest alerts while keeping manual notes", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const { folder: attached } = await lib<Attach>(dir, { op: "attach", path: folder });
  const initial = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "拍摄说明.md" });
  await lib(dir, { op: "note", folderId: attached.id, relPath: "拍摄说明.md", note: "原始说明" });
  await fsp.writeFile(path.join(folder, "拍摄说明.md"), "# 湖岸镜头\n更新后：小舟 00:09 驶入。\n", "utf8");
  const state = await lib<LibraryState>(dir, { op: "state" });
  const alert = state.alerts.find((item) => item.relPath === "拍摄说明.md");
  assert.ok(alert);
  assert.equal(alert.previousDigest, initial.digest);
  assert.notEqual(alert.digest, initial.digest);
  const note = state.notes.find((item) => item.relPath === "拍摄说明.md");
  assert.equal(note?.note, "原始说明");
  assert.equal(note?.changed, true);
  const reread = await lib<LibraryRead>(dir, { op: "read", folderId: attached.id, relPath: "拍摄说明.md" });
  assert.equal(reread.note, "原始说明");
  assert.equal(reread.noteCurrent, false);
  assert.ok(reread.excerpt.includes("00:09"));
  const repeat = await lib<LibraryState>(dir, { op: "state" });
  assert.equal(repeat.alerts.filter((item) => item.relPath === "拍摄说明.md").length, 1);
});

test("U02-01 progressive Wiki layers keep protected manual opinion across source corrections", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const { folder: attached } = await lib<Attach>(dir, { op: "attach", path: folder });
  const created = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "雨雾题材", sources: [{ folderId: attached.id, relPath: "外景/湖面.txt" }],
  });
  assert.equal(created.topic.title, "雨雾题材");
  assert.ok(created.topic.overview.length > 0);
  assert.ok(created.topic.points.length > 0);
  assert.equal(created.topic.citations.length, 1);
  assert.equal(created.topic.citations[0]!.relPath, "外景/湖面.txt");
  assert.ok(created.topic.citations[0]!.excerpt.includes("薄雾"));
  assert.equal(created.topic.manualOpinion, "");
  const opinion = await wiki<{ topic: Topic }>(dir, {
    op: "opinion", topicId: created.topic.id, text: "我的观点：只写现场经验，不写器材参数。",
  });
  assert.equal(opinion.topic.manualOpinion, "我的观点：只写现场经验，不写器材参数。");
  await fsp.writeFile(path.join(folder, "外景", "湖面.txt"), "更正公告：清晨的湖面常有浓雾，小舟 00:09 驶入。", "utf8");
  const refreshed = await wiki<{ topic: Topic; alertsAdded: number }>(dir, { op: "refresh", topicId: created.topic.id });
  assert.equal(refreshed.topic.manualOpinion, "我的观点：只写现场经验，不写器材参数。");
  assert.ok(refreshed.topic.citations[0]!.excerpt.includes("00:09"));
  assert.equal(refreshed.alertsAdded, 1);
  assert.equal(refreshed.topic.sourceAlerts.length, 1);
  assert.equal(refreshed.topic.sourceAlerts[0]!.relPath, "外景/湖面.txt");
  assert.notEqual(refreshed.topic.sourceAlerts[0]!.digest, refreshed.topic.sourceAlerts[0]!.previousDigest);
  const read = await wiki<{ topic: Topic }>(dir, { op: "read", topicId: created.topic.id });
  assert.equal(read.topic.manualOpinion, "我的观点：只写现场经验，不写器材参数。");
  assert.equal(read.topic.sourceAlerts.length, 1);
  await fsp.writeFile(path.join(folder, "外景", "湖面.txt"), "更正公告 v2：清晨湖面雾气在日出后散去。", "utf8");
  const second = await wiki<{ topic: Topic; alertsAdded: number }>(dir, { op: "refresh", topicId: created.topic.id });
  assert.equal(second.alertsAdded, 1);
  assert.equal(second.topic.sourceAlerts.length, 2);
  assert.equal(second.topic.manualOpinion, "我的观点：只写现场经验，不写器材参数。");
  const refs = await wiki<{ references: Reference[] }>(dir, { op: "references", query: "湖面" });
  assert.ok(refs.references.some((ref) => ref.kind === "file" && ref.relPath === "外景/湖面.txt" && ref.localText.includes("雾气")));
  assert.ok(refs.references.some((ref) => ref.kind === "wiki" && ref.topicId === created.topic.id && ref.localText.includes("我的观点")));
});

test("U02-01 revoking a folder stops recall and Wiki citations while saved works stay intact", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = await setupFolder(root);
  const before = await snapshot(folder);
  const worksDir = path.join(dir, "作品", "work-1");
  await fsp.mkdir(worksDir, { recursive: true });
  await fsp.writeFile(path.join(worksDir, "发布文案.txt"), "已保存作品正文", "utf8");
  const { folder: attached } = await lib<Attach>(dir, { op: "attach", path: folder });
  await lib(dir, { op: "note", folderId: attached.id, relPath: "外景/湖面.txt", note: "外景备注" });
  const created = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "雨雾题材", sources: [{ folderId: attached.id, relPath: "外景/湖面.txt" }],
  });
  await wiki(dir, { op: "opinion", topicId: created.topic.id, text: "保留我的观点" });
  const beforeSearch = await lib<LibrarySearch>(dir, { op: "search", query: "湖面" });
  assert.ok(beforeSearch.hits.some((hit) => hit.relPath === "外景/湖面.txt"));
  const beforeRecall = await lib<LibraryRecall>(dir, { op: "recall", query: "湖面" });
  assert.ok(beforeRecall.text.includes("薄雾"));
  assert.ok(beforeRecall.citations.length > 0);
  const refsBefore = await wiki<{ references: Reference[] }>(dir, { op: "references", query: "湖面" });
  assert.ok(refsBefore.references.some((ref) => ref.kind === "file"));
  const revoked = await lib<{ folder: LibraryFolder; folders: LibraryFolder[] }>(dir, { op: "revoke", folderId: attached.id });
  assert.ok(revoked.folder.revokedAt);
  assert.equal(revoked.folders.length, 0);
  const state = await lib<LibraryState>(dir, { op: "state" });
  assert.equal(state.folders.length, 0);
  assert.equal(state.revokedCount, 1);
  assert.equal(state.notes.length, 0);
  await assert.rejects(() => lib(dir, { op: "browse", folderId: attached.id, relPath: "" }), /撤销/);
  await assert.rejects(() => lib(dir, { op: "read", folderId: attached.id, relPath: "外景/湖面.txt" }), /撤销/);
  await assert.rejects(() => lib(dir, { op: "note", folderId: attached.id, relPath: "外景/湖面.txt", note: "x" }), /撤销/);
  const afterSearch = await lib<LibrarySearch>(dir, { op: "search", query: "湖面" });
  assert.equal(afterSearch.hits.filter((hit) => hit.folderId === attached.id).length, 0);
  const afterRecall = await lib<LibraryRecall>(dir, { op: "recall", query: "湖面" });
  assert.equal(afterRecall.text, "");
  assert.equal(afterRecall.citations.length, 0);
  const refsAfter = await wiki<{ references: Reference[] }>(dir, { op: "references", query: "湖面" });
  assert.equal(refsAfter.references.filter((ref) => ref.folderId === attached.id).length, 0);
  const topic = await wiki<{ topic: Topic }>(dir, { op: "read", topicId: created.topic.id });
  assert.equal(topic.topic.citations.length, 0);
  assert.ok(topic.topic.excludedCitations >= 1);
  assert.equal(topic.topic.manualOpinion, "保留我的观点");
  assert.equal(await fsp.readFile(path.join(worksDir, "发布文案.txt"), "utf8"), "已保存作品正文");
  assert.deepEqual(await snapshot(folder), before);
});

test("A07 cross-account isolation keeps folders, notes and Wiki separated", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folderA = path.join(root, "A素材");
  const folderB = path.join(root, "B素材");
  await fsp.mkdir(folderA, { recursive: true });
  await fsp.mkdir(folderB, { recursive: true });
  await fsp.writeFile(path.join(folderA, "only-a.txt"), "A账号专属资料", "utf8");
  await fsp.writeFile(path.join(folderB, "only-b.txt"), "独角兽彩虹资料", "utf8");
  const a = await lib<Attach>(dir, { op: "attach", path: folderA });
  await lib(dir, { op: "note", folderId: a.folder.id, relPath: "only-a.txt", note: "默认账号说明" });
  const topicA = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "A专题", sources: [{ folderId: a.folder.id, relPath: "only-a.txt" }],
  });
  const b = await lib<Attach>(dir, { op: "attach", path: folderB, accountId: "photo" });
  await lib(dir, { op: "note", folderId: b.folder.id, relPath: "only-b.txt", note: "摄影号说明", accountId: "photo" });
  const topicB = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "B专题", sources: [{ folderId: b.folder.id, relPath: "only-b.txt" }], accountId: "photo",
  });
  const defaultState = await lib<LibraryState>(dir, { op: "state" });
  assert.equal(defaultState.folders.length, 1);
  assert.equal(defaultState.folders[0]!.path, folderA);
  assert.equal(defaultState.notes[0]!.note, "默认账号说明");
  const photoState = await lib<LibraryState>(dir, { op: "state", accountId: "photo" });
  assert.equal(photoState.folders.length, 1);
  assert.equal(photoState.folders[0]!.path, folderB);
  assert.equal(photoState.notes[0]!.note, "摄影号说明");
  assert.equal((await lib<LibrarySearch>(dir, { op: "search", query: "独角兽彩虹" })).hits.length, 0);
  assert.ok((await lib<LibrarySearch>(dir, { op: "search", query: "独角兽彩虹", accountId: "photo" })).hits.length > 0);
  await assert.rejects(() => lib(dir, { op: "read", folderId: b.folder.id, relPath: "only-b.txt" }), /未找到|撤销/);
  await assert.rejects(() => lib(dir, { op: "read", folderId: a.folder.id, relPath: "only-a.txt", accountId: "photo" }), /未找到|撤销/);
  const defaultTopics = await wiki<{ topics: Topic[] }>(dir, { op: "list" });
  assert.deepEqual(defaultTopics.topics.map((topic) => topic.id), [topicA.topic.id]);
  const photoTopics = await wiki<{ topics: Topic[] }>(dir, { op: "list", accountId: "photo" });
  assert.deepEqual(photoTopics.topics.map((topic) => topic.id), [topicB.topic.id]);
  const defaultRefs = await wiki<{ references: Reference[] }>(dir, { op: "references", query: "专属" });
  assert.ok(defaultRefs.references.some((ref) => ref.title.includes("only-a") || ref.relPath === "only-a.txt"));
  assert.equal(defaultRefs.references.some((ref) => (ref.relPath ?? "").includes("only-b") || ref.title.includes("B专题")), false);
  const rawA = JSON.parse(await fsp.readFile(path.join(dir, "creator", "library.json"), "utf8")) as { folders: unknown[] };
  const rawB = JSON.parse(await fsp.readFile(path.join(dir, "creator", "accounts", "photo", "library.json"), "utf8")) as { folders: unknown[] };
  assert.equal(rawA.folders.length, 1);
  assert.equal(rawB.folders.length, 1);
  assert.equal(fs.existsSync(path.join(dir, "creator", "accounts", "photo", "wiki.json")), true);
  await assert.rejects(() => lib(dir, { op: "state", accountId: "../evil" }), /账号标识格式无效/);
  await assert.rejects(() => wiki(dir, { op: "list", accountId: "../evil" }), /账号标识格式无效/);
});

test("U02-01 creator:library handler scopes to active identity and supports folder picker", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = path.join(root, "handlers-folder");
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(path.join(folder, "说明.txt"), "一键引用资料", "utf8");
  let picked = 0;
  const deps = {
    dataDir: dir,
    pickLibraryFolder: async () => {
      picked += 1;
      return folder;
    },
  } as unknown as DesktopIpcDependencies;
  const handlers = libraryHandlers(deps);
  const invoke = async (payload: unknown) =>
    (await handlers["creator:library"]!(payload)) as IpcResult<Record<string, unknown>>;
  const attached = await invoke({ op: "attach" });
  assert.equal(attached.ok, true);
  if (!attached.ok) return;
  assert.equal(picked, 1);
  assert.equal((attached.data.folder as LibraryFolder).name, "handlers-folder");
  const folderId = (attached.data.folder as LibraryFolder).id;
  await invoke({ op: "note", folderId, relPath: "说明.txt", note: "手写说明" });
  const refs = await invoke({ op: "references", query: "引用" });
  assert.equal(refs.ok, true);
  if (refs.ok) {
    const item = (refs.data.references as Reference[]).find((ref) => ref.kind === "file");
    assert.ok(item);
    assert.equal(item.name, "说明.txt");
    assert.ok(item.localText.includes("一键引用"));
    assert.ok(item.reference.includes("说明.txt"));
    assert.ok(item.reference.includes("SHA-256"));
  }
  const account = await createCreatorAccount(dir, "摄影号");
  await selectCreatorAccount(dir, account.currentId);
  const switched = await invoke({ op: "state", accountId: null });
  assert.equal(switched.ok, true);
  if (switched.ok) assert.deepEqual(switched.data.folders, []);
  await selectCreatorAccount(dir, null);
  const back = await invoke({ op: "state" });
  assert.equal(back.ok, true);
  if (back.ok) assert.equal((back.data.folders as LibraryFolder[]).length, 1);
});

test("U02-01 renderer Sources, Wiki, memory and composer components stay token-only", () => {
  const base = path.join(ROOT, "apps/desktop/src/renderer-react");
  const files = [
    "ui/SourcesWorkspace.tsx",
    "ui/sources/LibraryRail.tsx",
    "ui/sources/LibraryList.tsx",
    "ui/sources/FileSheet.tsx",
    "ui/sources/WikiSheet.tsx",
    "ui/sources/WikiCreateSheet.tsx",
    "ui/sources/AccessSheet.tsx",
    "ui/sources/useLibrary.ts",
    "ui/sources/library-view.ts",
    "ui/sources/library-api.ts",
    "ui/sources/library-count.ts",
    "ui/archive.css",
  ];
  const rawColor = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b|\b(?:rgba?|hsla?)\s*\(/i;
  for (const rel of files) {
    const full = path.join(base, rel);
    assert.equal(fs.existsSync(full), true, `missing ${rel}`);
    const text = fs.readFileSync(full, "utf8");
    if (!rel.endsWith(".css")) {
      assert.ok(text.split("\n").length <= 400, `${rel} exceeds 400 LOC`);
    }
    assert.equal(rawColor.test(text), false, `${rel} has raw colors`);
  }
  const sources = fs.readFileSync(path.join(base, "ui/SourcesWorkspace.tsx"), "utf8");
  assert.ok(sources.includes("useLibrary"));
  assert.ok(sources.includes("LibraryRail"));
  assert.ok(sources.includes("LibraryList"));
  const api = fs.readFileSync(path.join(base, "ui/sources/library-api.ts"), "utf8");
  for (const op of ["state", "attach", "revoke", "browse", "read", "note", "search", "recall"]) {
    assert.ok(api.includes(`op: "${op}"`), `library-api missing ${op}`);
  }
  const sheet = fs.readFileSync(path.join(base, "ui/sources/FileSheet.tsx"), "utf8");
  assert.ok(sheet.includes("引用到对话"));
  assert.ok(sheet.includes("保存说明"));
  const wikiCreate = fs.readFileSync(path.join(base, "ui/sources/WikiCreateSheet.tsx"), "utf8");
  for (const label of ["专题名称", "我的观点", "选择原文依据", "保存专题"]) {
    assert.ok(wikiCreate.includes(label), `WikiCreateSheet missing ${label}`);
  }
  const wiki = fs.readFileSync(path.join(base, "ui/sources/WikiSheet.tsx"), "utf8");
  for (const label of ["核对来源", "引用依据", "保存观点"]) {
    assert.ok(wiki.includes(label), `WikiSheet missing ${label}`);
  }
  const composer = fs.readFileSync(path.join(base, "ui/ConversationPane.tsx"), "utf8");
  assert.ok(composer.includes("attachedRefs"));
  assert.ok(composer.includes("removeAttachedRef"));
  const avatar = fs.readFileSync(path.join(base, "ui/drawers/AvatarDrawer.tsx"), "utf8");
  for (const label of ["它了解的我", "新增记忆", "记住", "遗忘"]) {
    assert.ok(avatar.includes(label), `AvatarDrawer memory missing ${label}`);
  }
});
