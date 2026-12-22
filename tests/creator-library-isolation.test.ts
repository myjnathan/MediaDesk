import assert from "node:assert/strict";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { creatorLibrary } from "../apps/desktop/src/main/creator-library.ts";
import { creatorWiki } from "../apps/desktop/src/main/creator-wiki.ts";
import { creatorTurn } from "../apps/desktop/src/main/creator-tools.ts";
import { storyTools } from "../apps/desktop/src/main/story-tools.ts";
import { createCreatorAccount, selectCreatorAccount } from "../apps/desktop/src/main/creator-account.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

type LibraryFolder = { id: string; name: string; path: string; readOnly: boolean; revokedAt?: string };
type Attach = { folder: LibraryFolder; folders: LibraryFolder[] };
type LibraryState = { folders: LibraryFolder[]; revokedCount: number };
type LibraryRecall = { text: string; citations: Array<{ folderId: string; relPath: string }> };
type LibrarySearch = { hits: Array<{ folderId: string; relPath: string }> };
type LibraryOrganize = { folder: LibraryFolder; readOnly: boolean; summary: string; total: number; groups: Array<{ name: string; count: number }> };
type Topic = {
  id: string;
  citations: Array<{ folderId: string; relPath: string; excerpt: string; status?: string }>;
  excludedCitations: number;
  manualOpinion: string;
};
type Reference = { kind: "file" | "wiki"; folderId?: string; folderIds?: string[]; relPath?: string; localText: string; title: string };

async function tempDir(t: { after(fn: () => void | Promise<void>): void }): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "md-u02-iso-"));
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
      out[key] = crypto.createHash("sha256").update(await fsp.readFile(abs)).digest("hex");
    }
  }
  await walk(dir, "");
  return out;
}

async function turnDeps(dataDir: string): Promise<DesktopIpcDependencies> {
  return {
    dataDir,
    storage: { readJson: async () => ({ disabled: [], custom: [], memoryEnabled: false, searchMode: "auto", searchProvider: "wiki" }) },
    vault: { getSecret: () => null },
  } as unknown as DesktopIpcDependencies;
}

test("U02 isolation: backend blocks revoked and cross-account story attachments", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folderA = path.join(root, "A素材");
  const folderB = path.join(root, "B素材");
  await fsp.mkdir(folderA, { recursive: true });
  await fsp.mkdir(folderB, { recursive: true });
  await fsp.writeFile(path.join(folderA, "湖面.txt"), "默认账号的薄雾记录", "utf8");
  await fsp.writeFile(path.join(folderB, "彩虹.txt"), "摄影号的私有记录", "utf8");
  const a = await lib<Attach>(dir, { op: "attach", path: folderA });
  const topicA = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "雨雾题材", sources: [{ folderId: a.folder.id, relPath: "湖面.txt" }],
  });
  const accountB = await createCreatorAccount(dir, "摄影号");
  const b = await lib<Attach>(dir, { op: "attach", path: folderB, accountId: accountB.currentId });
  await selectCreatorAccount(dir, null);

  const deps = { dataDir: dir, vault: { getSecret: () => null } } as unknown as DesktopIpcDependencies;
  const run = storyTools(deps);
  const goal = "给初学者讲清雨天摄影构图";
  const cross = await run({ op: "story-create", goal, attachment: { folderId: b.folder.id, localText: "外部资料" } });
  assert.equal(cross.ok, false);
  if (!cross.ok) {
    assert.equal(cross.error.code, "EDIT_FAILED");
    assert.match(cross.error.message, /撤销授权|创作身份|重新选择资料/);
    assert.equal(cross.error.message.includes(folderB), false);
  }
  const wrongAccount = await run({
    op: "story-create", goal, attachment: { folderId: a.folder.id, localText: "资料", accountId: accountB.currentId },
  });
  assert.equal(wrongAccount.ok, false);
  if (!wrongAccount.ok) assert.match(wrongAccount.error.message, /创作身份/);

  await lib(dir, { op: "revoke", folderId: a.folder.id });
  const revoked = await run({ op: "story-create", goal, attachment: { folderId: a.folder.id, localText: "资料" } });
  assert.equal(revoked.ok, false);
  if (!revoked.ok) assert.match(revoked.error.message, /撤销授权|重新选择资料/);
  const revokedTopic = await run({ op: "story-create", goal, attachment: { topicId: topicA.topic.id, localText: "资料" } });
  assert.equal(revokedTopic.ok, false);
  if (!revokedTopic.ok) assert.match(revokedTopic.error.message, /撤销授权|重新选择资料/);
  const bilingual = await run({ op: "story-bilingual", goal, attachment: { folderId: a.folder.id, localText: "资料" } });
  assert.equal(bilingual.ok, false);
  if (!bilingual.ok) assert.match(bilingual.error.message, /撤销授权|重新选择资料/);

  const folderC = path.join(root, "C素材");
  await fsp.mkdir(folderC, { recursive: true });
  await fsp.writeFile(path.join(folderC, "可用.txt"), "可用资料", "utf8");
  const c = await lib<Attach>(dir, { op: "attach", path: folderC });
  const valid = await run({ op: "story-create", goal, attachment: { folderId: c.folder.id, localText: "可用资料" } });
  assert.equal(valid.ok, false);
  if (!valid.ok) assert.equal(valid.error.code, "MISSING_API_KEY");

  const renderer = path.join(ROOT, "apps/desktop/src/renderer-react");
  const sources = await fsp.readFile(path.join(renderer, "ui/SourcesWorkspace.tsx"), "utf8");
  assert.ok(sources.includes("useLibrary"));
  const library = await fsp.readFile(path.join(renderer, "ui/sources/useLibrary.ts"), "utf8");
  assert.ok(library.includes("accountKey") && library.includes("folderId"));
  assert.ok(library.includes("citeFile") && library.includes("revokeFolder"));
  assert.ok(library.includes("addAttachedRef"));
  const accounts = await fsp.readFile(path.join(renderer, "state/app-actions.ts"), "utf8");
  assert.ok(accounts.includes("attachedRefs: []"));
  assert.ok(accounts.includes("chatMessages: []"));
  const composer = await fsp.readFile(path.join(renderer, "ui/ConversationPane.tsx"), "utf8");
  assert.ok(composer.includes("attachedRefs") && composer.includes("removeAttachedRef"));
});

test("U02 isolation: root folder replaced by symlink after authorization is not traversed", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = path.join(root, "素材库");
  const outside = path.join(root, "外部目录");
  await fsp.mkdir(folder, { recursive: true });
  await fsp.mkdir(outside, { recursive: true });
  await fsp.writeFile(path.join(folder, "原文件.txt"), "已授权正文", "utf8");
  await fsp.writeFile(path.join(outside, "秘密.txt"), "唯一外部秘密词ZQX", "utf8");
  const attached = await lib<Attach>(dir, { op: "attach", path: folder });
  await wiki(dir, { op: "create", title: "专题", sources: [{ folderId: attached.folder.id, relPath: "原文件.txt" }] });
  await fsp.rename(folder, path.join(root, "素材库-备份"));
  await fsp.symlink(outside, folder);
  const search = await lib<LibrarySearch>(dir, { op: "search", query: "ZQX" });
  assert.equal(search.hits.length, 0);
  const recall = await lib<LibraryRecall>(dir, { op: "recall", query: "ZQX" });
  assert.equal(recall.text, "");
  assert.equal(recall.citations.length, 0);
  const refs = await wiki<{ references: Reference[] }>(dir, { op: "references", query: "ZQX" });
  assert.equal(refs.references.some((ref) => ref.localText.includes("ZQX")), false);
  assert.equal(refs.references.some((ref) => ref.relPath === "秘密.txt"), false);
  const organized = await lib<LibraryOrganize>(dir, { op: "organize", folderId: attached.folder.id });
  assert.equal(organized.readOnly, true);
  assert.equal(organized.total, 0);
});

test("U02 isolation: creatorTurn recalls only active-account library and Wiki without cross-account leaks", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folderA = path.join(root, "A素材");
  const folderB = path.join(root, "B素材");
  await fsp.mkdir(folderA, { recursive: true });
  await fsp.mkdir(folderB, { recursive: true });
  await fsp.writeFile(path.join(folderA, "湖面.txt"), "清晨湖面薄雾弥漫", "utf8");
  await fsp.writeFile(path.join(folderB, "彩虹.txt"), "独角兽彩虹B账号", "utf8");
  const a = await lib<Attach>(dir, { op: "attach", path: folderA });
  const topicA = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "雨雾题材", sources: [{ folderId: a.folder.id, relPath: "湖面.txt" }],
    manualOpinion: "优先拍雾",
  });
  const accountB = await createCreatorAccount(dir, "摄影号");
  const b = await lib<Attach>(dir, { op: "attach", path: folderB, accountId: accountB.currentId });
  const topicB = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "彩虹专题", sources: [{ folderId: b.folder.id, relPath: "彩虹.txt" }],
    manualOpinion: "B观点", accountId: accountB.currentId,
  });
  const deps = await turnDeps(dir);

  await selectCreatorAccount(dir, null);
  const defaultTurn = await creatorTurn(deps, "参考湖面薄雾资料", "xiaohongshu", undefined, true, true);
  assert.match(defaultTurn.context, /清晨湖面薄雾弥漫/);
  assert.match(defaultTurn.context, /雨雾题材/);
  assert.match(defaultTurn.context, /优先拍雾/);
  assert.equal(defaultTurn.context.includes("独角兽彩虹"), false);
  assert.equal(defaultTurn.context.includes("彩虹专题"), false);

  await selectCreatorAccount(dir, accountB.currentId);
  const photoTurn = await creatorTurn(deps, "参考独角兽彩虹资料", "xiaohongshu", undefined, true, true);
  assert.match(photoTurn.context, /独角兽彩虹B账号/);
  assert.match(photoTurn.context, /彩虹专题/);
  assert.equal(photoTurn.context.includes("清晨湖面薄雾"), false);
  assert.equal(photoTurn.context.includes("雨雾题材"), false);

  await selectCreatorAccount(dir, null);
  await lib(dir, { op: "revoke", folderId: a.folder.id });
  const revokedTurn = await creatorTurn(deps, "参考湖面薄雾资料", "xiaohongshu", undefined, true, true);
  assert.equal(revokedTurn.context.includes("清晨湖面薄雾弥漫"), false);
  assert.equal(revokedTurn.context.includes("湖面.txt"), false);
});

test("U02 isolation: transiently offline authorized folder keeps Wiki citations and resumes on reconnect", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = path.join(root, "素材库");
  const offline = path.join(root, "素材库-离线");
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(path.join(folder, "湖面.txt"), "清晨的湖面有薄雾。", "utf8");
  const attached = await lib<Attach>(dir, { op: "attach", path: folder });
  const created = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "雨雾题材", sources: [{ folderId: attached.folder.id, relPath: "湖面.txt" }],
    manualOpinion: "保留我的观点",
  });
  await fsp.rename(folder, offline);
  const state = await lib<LibraryState>(dir, { op: "state" });
  assert.equal(state.folders.length, 1, "authorization remains while folder is offline");
  const offlineRead = await wiki<{ topic: Topic }>(dir, { op: "read", topicId: created.topic.id });
  assert.equal(offlineRead.topic.citations.length, 1);
  assert.equal(offlineRead.topic.citations[0]!.status, "offline");
  assert.equal(offlineRead.topic.excludedCitations, 0);
  assert.equal(offlineRead.topic.manualOpinion, "保留我的观点");
  const again = await wiki<{ topic: Topic }>(dir, { op: "refresh", topicId: created.topic.id });
  assert.equal(again.topic.citations.length, 1);
  assert.equal(again.topic.citations[0]!.status, "offline");
  assert.equal(again.topic.excludedCitations, 0);
  await fsp.rename(offline, folder);
  const reconnected = await wiki<{ topic: Topic }>(dir, { op: "refresh", topicId: created.topic.id });
  assert.equal(reconnected.topic.citations.length, 1);
  assert.equal(reconnected.topic.citations[0]!.status, undefined);
  assert.ok(reconnected.topic.citations[0]!.excerpt.includes("薄雾"));
  assert.equal(reconnected.topic.excludedCitations, 0);
  assert.equal(reconnected.topic.manualOpinion, "保留我的观点");
});

test("U02 isolation: DEL control characters are rejected in notes and Wiki opinions", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = path.join(root, "素材库");
  await fsp.mkdir(folder, { recursive: true });
  await fsp.writeFile(path.join(folder, "湖面.txt"), "正文", "utf8");
  const attached = await lib<Attach>(dir, { op: "attach", path: folder });
  await assert.rejects(
    () => lib(dir, { op: "note", folderId: attached.folder.id, relPath: "湖面.txt", note: "说明\u007f破坏" }),
    /控制字符/,
  );
  const created = await wiki<{ topic: Topic }>(dir, {
    op: "create", title: "专题", sources: [],
  });
  await assert.rejects(
    () => wiki(dir, { op: "opinion", topicId: created.topic.id, text: "观点\u007f破坏" }),
    /控制字符/,
  );
  await assert.rejects(
    () => wiki(dir, { op: "create", title: "第二个专题", sources: [], manualOpinion: "观点\u007f破坏" }),
    /控制字符/,
  );
  const ok = await lib<{ note: { note: string } }>(dir, {
    op: "note", folderId: attached.folder.id, relPath: "湖面.txt", note: "正常说明",
  });
  assert.equal(ok.note.note, "正常说明");
});

test("U02 isolation: read-only organize summary reports groups without mutating originals", async (t) => {
  const root = await tempDir(t);
  const dir = path.join(root, "data");
  const folder = path.join(root, "素材库");
  await fsp.mkdir(path.join(folder, "外景"), { recursive: true });
  await fsp.writeFile(path.join(folder, "说明.md"), "# 说明", "utf8");
  await fsp.writeFile(path.join(folder, "外景", "湖面.txt"), "清晨薄雾", "utf8");
  const before = await snapshot(folder);
  const attached = await lib<Attach>(dir, { op: "attach", path: folder });
  await lib(dir, { op: "note", folderId: attached.folder.id, relPath: "外景/湖面.txt", note: "外景备注" });
  const afterNote = await snapshot(folder);
  assert.deepEqual(afterNote, before);
  const organized = await lib<LibraryOrganize>(dir, { op: "organize", folderId: attached.folder.id });
  assert.equal(organized.readOnly, true);
  assert.equal(organized.folder.readOnly, true);
  assert.equal(organized.total, 2);
  assert.ok(organized.summary.includes("按主题梳理"));
  assert.ok(organized.summary.includes("不移动、改名或修改原文件"));
  assert.ok(organized.groups.some((group) => group.name === "外景" && group.count === 1));
  assert.ok(organized.groups.some((group) => group.name === "（根目录）" && group.count === 1));
  assert.deepEqual(await snapshot(folder), before);
});
