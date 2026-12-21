// Read-only search across active authorized folders. Revoked folders are
// excluded before walking, and hits expose excerpts, notes and current
// SHA-256 digests for verifiable citations.

import fs from "node:fs/promises";
import path from "node:path";
import {
  excerptOf,
  hasControl,
  mediaKindOf,
  pinnedRootReal,
  sha256,
  TEXT_EXT,
  type LibraryDoc,
  type SearchHit,
  type StoredFolder,
} from "./creator-library-store.ts";

const SEARCH_FILE_LIMIT = 250;
type SearchFile = { relPath: string; full: string; size: number; dev: number; ino: number };
type SearchHitWithIdentity = SearchHit & { full?: string; expected?: { dev: number; ino: number } };

function searchTerms(query: string): string[] {
  const lower = query.toLowerCase();
  const terms = new Set<string>();
  for (const match of lower.matchAll(/[a-z0-9]{2,}/g)) terms.add(match[0]);
  for (const match of lower.matchAll(/[㐀-鿿]+/g)) {
    const run = match[0]!;
    if (run.length <= 2) terms.add(run);
    else for (let i = 0; i + 1 < run.length; i += 1) terms.add(run.slice(i, i + 2));
  }
  if (terms.size === 0 && lower.length > 0) terms.add(lower);
  return [...terms];
}

async function collectFiles(folder: StoredFolder, limit: number): Promise<SearchFile[]> {
  const rootReal = await pinnedRootReal(folder);
  if (!rootReal) return [];
  const out: SearchFile[] = [];
  async function inside(full: string): Promise<boolean> {
    const real = await fs.realpath(full).catch(() => null);
    return Boolean(real && (real === rootReal || real.startsWith(rootReal + path.sep)));
  }
  async function walk(rel: string, depth: number) {
    if (out.length >= limit || depth > 4) return;
    const dir = rel ? path.join(folder.path, rel) : folder.path;
    const dirents = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
    if (!dirents) return;
    dirents.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
    for (const dirent of dirents) {
      if (out.length >= limit) return;
      if (dirent.name.startsWith(".") || hasControl(dirent.name)) continue;
      const childRel = rel ? `${rel}/${dirent.name}` : dirent.name;
      const full = path.join(folder.path, childRel);
      const stat = await fs.lstat(full).catch(() => null);
      if (!stat || stat.isSymbolicLink()) continue;
      if (!(await inside(full))) continue;
      if (stat.isDirectory()) {
        await walk(childRel, depth + 1);
        continue;
      }
      if (stat.isFile() && stat.nlink === 1) {
        out.push({ relPath: childRel, full, size: stat.size, dev: stat.dev, ino: stat.ino });
      }
    }
  }
  await walk("", 0);
  return out;
}

export async function searchLibrary(doc: LibraryDoc, rawQuery: unknown) {
  if (rawQuery !== undefined && rawQuery !== null && typeof rawQuery !== "string") throw new Error("搜索关键词无效");
  const query = typeof rawQuery === "string" ? rawQuery.trim() : "";
  if (query.length > 100) throw new Error("搜索关键词过长");
  const terms = searchTerms(query);
  const lowered = query.toLowerCase();
  const hits: SearchHitWithIdentity[] = [];
  for (const folder of doc.folders.filter((item) => !item.revokedAt)) {
    for (const file of await collectFiles(folder, SEARCH_FILE_LIMIT)) {
      const key = `${folder.id}/${file.relPath}`;
      const note = doc.notes[key]?.note;
      const name = path.posix.basename(file.relPath);
      const textLike = TEXT_EXT.has(path.extname(name).toLowerCase());
      const excerpt = textLike && file.size <= 128 * 1024
        ? await excerptOf(file.full, name, file.size, file)
        : "";
      const haystack = `${file.relPath}\n${name}\n${note ?? ""}\n${excerpt}`.toLowerCase();
      let score = 0;
      if (query.length > 0) {
        if (haystack.includes(lowered)) score += 3;
        for (const term of terms) if (haystack.includes(term)) score += term.length > 1 ? 2 : 1;
        if (score === 0) continue;
      } else {
        score = 1;
      }
      hits.push({
        kind: "file",
        folderId: folder.id,
        folderName: folder.name,
        relPath: file.relPath,
        name,
        mediaKind: mediaKindOf(name),
        excerpt,
        ...(note ? { note } : {}),
        digest: doc.files[key]?.digest ?? doc.notes[key]?.digest,
        score,
        full: file.full,
        expected: { dev: file.dev, ino: file.ino },
      });
    }
  }
  hits.sort((a, b) => b.score - a.score || a.folderName.localeCompare(b.folderName, "zh-CN") || a.relPath.localeCompare(b.relPath, "zh-CN"));
  const result: SearchHit[] = [];
  const limited = hits.slice(0, 30);
  for (let index = 0; index < limited.length; index += 1) {
    const hit = limited[index]!;
    let digest = hit.digest;
    if (index < 20 && hit.full) {
      try {
        digest = await sha256(hit.full, hit.expected);
      } catch {
        // Keep the last stored digest when the file cannot be re-read.
      }
    }
    const rest = { ...hit };
    delete rest.full;
    delete rest.expected;
    result.push({ ...rest, ...(digest ? { digest } : {}) });
  }
  return { query, hits: result };
}
