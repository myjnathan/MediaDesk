// Account-scoped authorized folders for the creator library. Folders are
// attached read-only and original files are never written. Each operation
// walks one level at a time, tracks SHA-256 digests for external-change
// detection, stores manual media notes by folder/relative path, and excludes
// revoked folders from every subsequent browse, read, search and recall.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  accountLocation,
  assertNoSymlinks,
  assertRegularFile,
  excerptOf,
  hasControl,
  isRecord,
  mediaKindOf,
  now,
  parseAccountId,
  previewOf,
  readLibraryDoc,
  resolveEntry,
  sha256,
  validateFolderPath,
  withLock,
  writeJsonStore,
  type LibraryDoc,
  type MediaKind,
  type ResolvedEntry,
  type StoredAlert,
  type StoredFolder,
  type StoredNote,
  type StoreLocation,
} from "./creator-library-store.ts";
import { searchLibrary } from "./creator-library-search.ts";
import { organizeLibraryFolder } from "./creator-library-organize.ts";

const MAX_ENTRIES = 200;
const MAX_NOTE = 1200;

function libraryLocation(dir: string, accountId: string | null): StoreLocation {
  return accountLocation(dir, "library.json", accountId);
}

function activeFolders(doc: LibraryDoc): StoredFolder[] {
  return doc.folders.filter((folder) => !folder.revokedAt);
}

function folderView(folder: StoredFolder) {
  return {
    id: folder.id,
    name: folder.name,
    path: folder.path,
    addedAt: folder.addedAt,
    readOnly: true as const,
    organize: folder.organize,
    ...(folder.revokedAt ? { revokedAt: folder.revokedAt } : {}),
  };
}

function requireFolder(doc: LibraryDoc, folderId: unknown, allowRevoked = false): StoredFolder {
  if (typeof folderId !== "string" || folderId.length === 0) throw new Error("请选择已授权的文件夹");
  const folder = doc.folders.find((item) => item.id === folderId);
  if (!folder) throw new Error("未找到已授权的资料文件夹");
  if (folder.revokedAt && !allowRevoked) throw new Error("该文件夹授权已撤销，资料不可再读取");
  return folder;
}

function recordAlert(doc: LibraryDoc, folder: StoredFolder, relPath: string, previous: string | undefined, digest: string, at: string): StoredAlert | null {
  if (!previous || previous === digest) return null;
  const key = `${folder.id}/${relPath}|${digest}`;
  if (!doc.alerts[key]) {
    doc.alerts[key] = { id: key, folderId: folder.id, relPath, previousDigest: previous, digest, at };
  }
  return doc.alerts[key]!;
}

function alertView(alert: StoredAlert) {
  return {
    id: alert.id,
    folderId: alert.folderId,
    relPath: alert.relPath,
    name: path.posix.basename(alert.relPath),
    previousDigest: alert.previousDigest,
    digest: alert.digest,
    at: alert.at,
  };
}

function noteView(doc: LibraryDoc, note: StoredNote) {
  const key = `${note.folderId}/${note.relPath}`;
  const tracked = doc.files[key]?.digest;
  return {
    folderId: note.folderId,
    relPath: note.relPath,
    name: path.posix.basename(note.relPath),
    mediaKind: mediaKindOf(note.relPath),
    note: note.note,
    digest: note.digest,
    updatedAt: note.updatedAt,
    changed: Boolean(tracked && tracked !== note.digest),
  };
}

function activeAlerts(doc: LibraryDoc) {
  const active = new Set(activeFolders(doc).map((folder) => folder.id));
  return Object.values(doc.alerts)
    .filter((alert) => active.has(alert.folderId))
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(alertView);
}

async function scanChanges(doc: LibraryDoc): Promise<boolean> {
  let mutated = false;
  const keys = new Set<string>([...Object.keys(doc.files), ...Object.keys(doc.notes)]);
  for (const key of keys) {
    const slash = key.indexOf("/");
    if (slash < 1) continue;
    const folderId = key.slice(0, slash);
    const relPath = key.slice(slash + 1);
    const folder = doc.folders.find((item) => item.id === folderId);
    if (!folder || folder.revokedAt) continue;
    let entry: ResolvedEntry;
    try {
      entry = await resolveEntry(folder, relPath);
      assertRegularFile(entry);
    } catch {
      // Removed or unavailable tracked files stop producing derived alerts.
      continue;
    }
    const digest = await sha256(entry.full, entry.stat);
    const size = Number(entry.stat.size);
    const at = now();
    const previous = doc.files[key]?.digest ?? doc.notes[key]?.digest;
    if (recordAlert(doc, folder, relPath, previous, digest, at)) mutated = true;
    if (!doc.files[key] || doc.files[key]!.digest !== digest || doc.files[key]!.size !== size) {
      doc.files[key] = { digest, size, updatedAt: at };
      mutated = true;
    }
  }
  return mutated;
}

async function handle(doc: LibraryDoc, action: Record<string, unknown>, save: () => Promise<void>): Promise<unknown> {
  const op = action.op;
  if (op === "folders") {
    return { folders: activeFolders(doc).map(folderView) };
  }
  if (op === "state") {
    if (await scanChanges(doc)) await save();
    const active = new Set(activeFolders(doc).map((folder) => folder.id));
    return {
      folders: activeFolders(doc).map(folderView),
      revokedCount: doc.folders.filter((folder) => folder.revokedAt).length,
      notes: Object.values(doc.notes)
        .filter((note) => active.has(note.folderId))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((note) => noteView(doc, note)),
      alerts: activeAlerts(doc),
    };
  }
  if (op === "changes") {
    if (await scanChanges(doc)) await save();
    return { alerts: activeAlerts(doc) };
  }
  if (op === "attach") {
    const target = await validateFolderPath(action.path);
    const existing = doc.folders.find((folder) => folder.path === target.path && !folder.revokedAt);
    if (existing) return { folder: folderView(existing), folders: activeFolders(doc).map(folderView) };
    const folder: StoredFolder = {
      id: `fl_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
      name: path.basename(target.path) || target.path,
      path: target.path,
      realRoot: target.realRoot,
      addedAt: now(),
      readOnly: true,
      organize: Boolean(action.organize),
    };
    doc.folders.push(folder);
    await save();
    return { folder: folderView(folder), folders: activeFolders(doc).map(folderView) };
  }
  if (op === "revoke") {
    const folder = requireFolder(doc, action.folderId, true);
    if (!folder.revokedAt) {
      folder.revokedAt = now();
      await save();
    }
    return { folder: folderView(folder), folders: activeFolders(doc).map(folderView) };
  }
  if (op === "browse") {
    const folder = requireFolder(doc, action.folderId);
    const entry = await resolveEntry(folder, action.relPath ?? "");
    if (!entry.stat.isDirectory()) throw new Error("资料路径不是文件夹");
    const dirents = await fs.readdir(entry.full, { withFileTypes: true });
    const entries: Array<Record<string, unknown>> = [];
    let total = 0;
    for (const dirent of dirents) {
      if (dirent.name.startsWith(".") || hasControl(dirent.name)) continue;
      const full = path.join(entry.full, dirent.name);
      const stat = await fs.lstat(full).catch(() => null);
      if (!stat || stat.isSymbolicLink()) continue;
      const childRel = entry.relPath ? `${entry.relPath}/${dirent.name}` : dirent.name;
      if (stat.isDirectory()) {
        total += 1;
        entries.push({ name: dirent.name, relPath: childRel, kind: "directory", hasNote: false });
        continue;
      }
      if (!stat.isFile() || stat.nlink > 1) continue;
      total += 1;
      const key = `${folder.id}/${childRel}`;
      const note = doc.notes[key];
      const tracked = doc.files[key];
      entries.push({
        name: dirent.name,
        relPath: childRel,
        kind: "file",
        mediaKind: mediaKindOf(dirent.name),
        size: stat.size,
        modifiedAt: new Date(stat.mtimeMs).toISOString(),
        ...(tracked || note ? { digest: tracked?.digest ?? note?.digest } : {}),
        hasNote: Boolean(note),
        ...(note ? { note: note.note } : {}),
      });
    }
    entries.sort((a, b) => Number(b.kind === "directory") - Number(a.kind === "directory") || String(a.name).localeCompare(String(b.name), "zh-CN"));
    const parent = entry.relPath === "" ? null : entry.relPath.includes("/") ? entry.relPath.slice(0, entry.relPath.lastIndexOf("/")) : "";
    return {
      folder: folderView(folder),
      relPath: entry.relPath,
      parent,
      entries: entries.slice(0, MAX_ENTRIES),
      total,
      truncated: total > MAX_ENTRIES,
    };
  }
  if (op === "read") {
    const folder = requireFolder(doc, action.folderId);
    const entry = await resolveEntry(folder, action.relPath);
    assertRegularFile(entry);
    const name = path.posix.basename(entry.relPath);
    const size = Number(entry.stat.size);
    const digest = await sha256(entry.full, entry.stat);
    const key = `${folder.id}/${entry.relPath}`;
    const at = now();
    const previous = doc.files[key]?.digest ?? doc.notes[key]?.digest;
    const alert = recordAlert(doc, folder, entry.relPath, previous, digest, at);
    const changedFile = !doc.files[key] || doc.files[key]!.digest !== digest || doc.files[key]!.size !== size;
    if (changedFile) doc.files[key] = { digest, size, updatedAt: at };
    if (changedFile || alert) await save();
    const mediaKind: MediaKind = mediaKindOf(name);
    const excerpt = await excerptOf(entry.full, name, size, entry.stat);
    const preview = mediaKind === "image" ? await previewOf(entry.full, name, size, entry.stat) : undefined;
    const note = doc.notes[key];
    return {
      folder: folderView(folder),
      relPath: entry.relPath,
      name,
      mediaKind,
      size,
      modifiedAt: new Date(Number(entry.stat.mtimeMs)).toISOString(),
      digest,
      excerpt,
      ...(note ? { note: note.note } : {}),
      noteCurrent: !note || note.digest === digest,
      ...(preview ? { preview } : {}),
      changed: Boolean(alert),
      alerts: alert ? [alertView(alert)] : [],
    };
  }
  if (op === "note") {
    const folder = requireFolder(doc, action.folderId);
    const entry = await resolveEntry(folder, action.relPath);
    assertRegularFile(entry);
    if (typeof action.note !== "string") throw new Error("请填写手动说明");
    if (action.note.length > MAX_NOTE) throw new Error(`手动说明请控制在 ${MAX_NOTE} 字以内`);
    const cleaned = action.note.replace(/\r\n?/g, "\n");
    const text = cleaned.trim();
    if (text.length === 0) throw new Error("请填写手动说明");
    if (Array.from(text).some((char) => {
      const code = char.charCodeAt(0);
      return (code < 32 && char !== "\n" && char !== "\t") || code === 127;
    })) {
      throw new Error("手动说明包含控制字符");
    }
    const digest = await sha256(entry.full, entry.stat);
    const size = Number(entry.stat.size);
    const key = `${folder.id}/${entry.relPath}`;
    const at = now();
    const previous = doc.files[key]?.digest ?? doc.notes[key]?.digest;
    const alert = recordAlert(doc, folder, entry.relPath, previous, digest, at);
    doc.files[key] = { digest, size, updatedAt: at };
    doc.notes[key] = { folderId: folder.id, relPath: entry.relPath, note: text, digest, updatedAt: at };
    await save();
    return { note: noteView(doc, doc.notes[key]!), ...(alert ? { alerts: [alertView(alert)] } : {}) };
  }
  if (op === "search") {
    return await searchLibrary(doc, action.query);
  }
  if (op === "organize") {
    const folder = requireFolder(doc, action.folderId);
    const summary = await organizeLibraryFolder(doc, folder);
    return { folder: folderView(folder), readOnly: true, ...summary };
  }
  if (op === "recall") {
    const result = await searchLibrary(doc, action.query);
    const lines: string[] = [];
    const citations: Array<Record<string, unknown>> = [];
    let used = 0;
    for (const hit of result.hits.slice(0, 8)) {
      const snippet = (hit.excerpt || hit.note || hit.name).slice(0, 160);
      const line = `「${snippet}」\n—— ${hit.name} · 授权文件夹《${hit.folderName}》 · ${hit.relPath}`;
      if (lines.length > 0 && used + line.length > 600) break;
      lines.push(line);
      used += line.length + 2;
      citations.push({
        folderId: hit.folderId,
        folderName: hit.folderName,
        relPath: hit.relPath,
        name: hit.name,
        mediaKind: hit.mediaKind,
        ...(hit.digest ? { digest: hit.digest } : {}),
        excerpt: snippet,
        ...(hit.note ? { note: hit.note } : {}),
      });
    }
    return { query: result.query, text: lines.join("\n\n").slice(0, 600), citations };
  }
  throw new Error("未知的资料库操作");
}

export async function creatorLibrary(dataDir: string, action: Record<string, unknown>): Promise<unknown> {
  if (!isRecord(action)) throw new Error("资料操作无效");
  const accountId = parseAccountId(action.accountId);
  const location = libraryLocation(dataDir, accountId);
  return withLock(location.file, async () => {
    await assertNoSymlinks(location);
    const doc = await readLibraryDoc(location.file);
    return handle(doc, action, () => writeJsonStore(location, doc));
  });
}
