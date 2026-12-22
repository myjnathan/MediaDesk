import { formatDate } from "./library-api.ts";
import type {
  BrowseResult,
  LibraryFolder,
  LibraryHit,
  LibraryMode,
  WikiTopic,
} from "./library-api.ts";
import type { LibraryListItem } from "./LibraryList.tsx";
import { usableCount } from "./library-count.ts";

interface ItemContext {
  mode: LibraryMode;
  hits: LibraryHit[];
  topics: WikiTopic[];
  browse: BrowseResult | null;
  folders: LibraryFolder[];
  selectedFileKey: string | null;
  selectedTopicId: string | null;
  selectedAccessId: string | null;
  openFile: (folderId: string, relPath: string) => void;
  browseFolder: (folderId: string, relPath?: string) => void;
  openTopic: (topicId: string) => void;
  selectAccess: (folderId: string) => void;
}

export function buildLibraryItems(context: ItemContext): LibraryListItem[] {
  const {
    mode,
    hits,
    topics,
    browse,
    folders,
    selectedFileKey,
    selectedTopicId,
    selectedAccessId,
    openFile,
    browseFolder,
    openTopic,
    selectAccess,
  } = context;

  if (mode === "all") {
    return hits.map((hit) => {
      const key = `${hit.folderId}/${hit.relPath}`;
      return {
        key,
        title: hit.name,
        subtitle: `${hit.folderName} · ${hit.relPath}`,
        icon: "page",
        chosen: selectedFileKey === key,
        onSelect: () => openFile(hit.folderId, hit.relPath),
      };
    });
  }
  if (mode === "wiki") {
    return topics.map((item) => ({
      key: `wiki:${item.id}`,
      title: item.title,
      subtitle: `${usableCount(item)} 份依据 · 更新 ${formatDate(item.updatedAt)}`,
      icon: "wiki",
      chosen: selectedTopicId === item.id,
      onSelect: () => openTopic(item.id),
    }));
  }
  if (mode === "folders" && browse) {
    return browse.entries.map((entry) => {
      const key = `${browse.folder.id}/${entry.relPath}`;
      return {
        key,
        title: entry.name,
        subtitle:
          entry.kind === "directory"
            ? "子目录"
            : `${entry.mediaKind ?? "file"}${entry.hasNote ? " · 已写说明" : ""}`,
        icon: entry.kind === "directory" ? "folder" : "page",
        chosen: entry.kind === "file" && selectedFileKey === key,
        onSelect: () => {
          if (entry.kind === "directory") browseFolder(browse.folder.id, entry.relPath);
          else openFile(browse.folder.id, entry.relPath);
        },
      };
    });
  }
  if (mode === "access") {
    return folders.map((folder) => ({
      key: folder.id,
      title: folder.name,
      subtitle: folder.path,
      icon: "folder",
      chosen: selectedAccessId === folder.id,
      onSelect: () => selectAccess(folder.id),
    }));
  }
  return [];
}

export function headingForMode(mode: LibraryMode, browse: BrowseResult | null): string {
  if (mode === "all") return "全部资料";
  if (mode === "wiki") return "专题 Wiki";
  if (mode === "folders") return browse?.folder.name ?? "电脑文件夹";
  return "来源与授权";
}

export function filterWikiTopics(topics: WikiTopic[], query: string): WikiTopic[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return topics;
  return topics.filter((item) =>
    `${item.title} ${item.overview} ${item.manualOpinion} ${item.points.join(" ")}`
      .toLowerCase()
      .includes(needle),
  );
}
