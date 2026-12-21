// Read-only directory summary for the "organize" action. Groups authorized
// files by their top-level directory/topic without moving, renaming or
// writing anything back to the originals. Symlinks, hidden entries and
// hardlinks are skipped just like browse/search.

import fs from "node:fs/promises";
import path from "node:path";
import {
  hasControl,
  mediaKindOf,
  type LibraryDoc,
  type StoredFolder,
} from "./creator-library-store.ts";

const MAX_ENTRIES = 400;
const MAX_DEPTH = 4;

export interface OrganizeGroup {
  name: string;
  relPath: string;
  count: number;
  notes: number;
  kinds: string[];
  examples: string[];
}

export interface OrganizeSummary {
  summary: string;
  groups: OrganizeGroup[];
  total: number;
  generatedAt: string;
}

async function resolveRoot(folder: StoredFolder): Promise<string | null> {
  const stat = await fs.lstat(folder.path).catch(() => null);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return null;
  return await fs.realpath(folder.path).catch(() => null);
}

export async function organizeLibraryFolder(doc: LibraryDoc, folder: StoredFolder): Promise<OrganizeSummary> {
  const rootReal = await resolveRoot(folder);
  const groups = new Map<string, OrganizeGroup>();
  let total = 0;
  if (rootReal) {
    async function walk(rel: string, depth: number, groupKey: string | null): Promise<void> {
      if (total >= MAX_ENTRIES || depth > MAX_DEPTH) return;
      const dir = rel ? path.join(folder.path, rel) : folder.path;
      const dirents = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
      if (!dirents) return;
      dirents.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
      for (const dirent of dirents) {
        if (total >= MAX_ENTRIES) return;
        if (dirent.name.startsWith(".") || hasControl(dirent.name)) continue;
        const childRel = rel ? `${rel}/${dirent.name}` : dirent.name;
        const full = path.join(folder.path, childRel);
        const stat = await fs.lstat(full).catch(() => null);
        if (!stat || stat.isSymbolicLink()) continue;
        const real = await fs.realpath(full).catch(() => null);
        if (!real || (real !== rootReal && !real.startsWith(rootReal + path.sep))) continue;
        if (stat.isDirectory()) {
          const key = groupKey ?? childRel;
          if (!groups.has(key)) {
            groups.set(key, { name: path.posix.basename(key), relPath: key, count: 0, notes: 0, kinds: [], examples: [] });
          }
          await walk(childRel, depth + 1, key);
          continue;
        }
        if (!stat.isFile() || stat.nlink > 1) continue;
        const key = groupKey ?? "（根目录）";
        let group = groups.get(key);
        if (!group) {
          group = { name: "（根目录）", relPath: "", count: 0, notes: 0, kinds: [], examples: [] };
          groups.set(key, group);
        }
        total += 1;
        group.count += 1;
        const kind = mediaKindOf(dirent.name);
        if (!group.kinds.includes(kind)) group.kinds.push(kind);
        if (group.examples.length < 6) group.examples.push(childRel);
        if (doc.notes[`${folder.id}/${childRel}`]) group.notes += 1;
      }
    }
    await walk("", 0, null);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.count - a.count || a.relPath.localeCompare(b.relPath, "zh-CN"),
  );
  const summary = total === 0
    ? `按主题梳理《${folder.name}》：暂无可读取的资料，目录可能离线或尚未添加文件。`
    : `按主题梳理《${folder.name}》：共 ${total} 份资料，分为 ${ordered.length} 组（${ordered.map((group) => `${group.name} ${group.count}`).join("、")}）。仅生成只读摘要，不移动、改名或修改原文件。`;
  return { summary, groups: ordered, total, generatedAt: new Date().toISOString() };
}
