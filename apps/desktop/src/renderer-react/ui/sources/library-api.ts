import { call } from "../../ipc.ts";

export type LibraryMode = "all" | "wiki" | "folders" | "access";

export interface LibraryFolder {
  id: string;
  name: string;
  path: string;
  addedAt: string;
  readOnly: true;
  organize: boolean;
  revokedAt?: string;
}

export interface LibraryNote {
  folderId: string;
  relPath: string;
  name: string;
  mediaKind: string;
  note: string;
  digest: string;
  updatedAt: string;
  changed: boolean;
}

export interface LibraryAlert {
  id: string;
  folderId: string;
  relPath: string;
  name: string;
  previousDigest: string;
  digest: string;
  at: string;
}

export interface LibraryState {
  folders: LibraryFolder[];
  revokedCount: number;
  notes: LibraryNote[];
  alerts: LibraryAlert[];
}

export interface LibraryHit {
  kind: "file";
  folderId: string;
  folderName: string;
  relPath: string;
  name: string;
  mediaKind: string;
  excerpt: string;
  note?: string;
  digest?: string;
  score: number;
}

export interface BrowseEntry {
  name: string;
  relPath: string;
  kind: "directory" | "file";
  mediaKind?: string;
  size?: number;
  modifiedAt?: string;
  digest?: string;
  hasNote: boolean;
  note?: string;
}

export interface BrowseResult {
  folder: LibraryFolder;
  relPath: string;
  parent: string | null;
  entries: BrowseEntry[];
  total: number;
  truncated: boolean;
}

export interface FileRead {
  folder: LibraryFolder;
  relPath: string;
  name: string;
  mediaKind: string;
  size: number;
  modifiedAt: string;
  digest: string;
  excerpt: string;
  note?: string;
  noteCurrent: boolean;
  preview?: string;
  changed: boolean;
  alerts: LibraryAlert[];
}

export interface WikiCitation {
  folderId: string;
  folderName?: string;
  relPath: string;
  name: string;
  digest: string;
  excerpt: string;
  note?: string;
  addedAt: string;
  status?: "offline";
}

export interface WikiSourceAlert {
  id: string;
  topicId: string;
  folderId: string;
  relPath: string;
  name: string;
  previousDigest: string;
  digest: string;
  at: string;
  message: string;
}

export interface WikiTopic {
  id: string;
  title: string;
  overview: string;
  points: string[];
  manualOpinion: string;
  manualOpinionUpdatedAt: string | null;
  citations: WikiCitation[];
  offlineCitations: number;
  excludedCitations: number;
  sourceAlerts: WikiSourceAlert[];
  createdAt: string;
  updatedAt: string;
}

export interface RecallCitation {
  folderId: string;
  folderName: string;
  relPath: string;
  name: string;
  mediaKind: string;
  excerpt: string;
  note?: string;
}

export interface RecallResult {
  query: string;
  text: string;
  citations: RecallCitation[];
}

export interface WikiSourceInput {
  folderId: string;
  relPath: string;
}

export const libraryApi = {
  state: () => call<LibraryState>("creator:library", { op: "state" }),
  folders: () => call<{ folders: LibraryFolder[] }>("creator:library", { op: "folders" }),
  wikiList: () => call<{ topics: WikiTopic[] }>("creator:library", { op: "wiki-list" }),
  wikiRead: (topicId: string) => call<{ topic: WikiTopic }>("creator:library", { op: "wiki-read", topicId }),
  wikiCreate: (title: string, sources: WikiSourceInput[], manualOpinion: string) =>
    call<{ topic: WikiTopic }>("creator:library", {
      op: "wiki-create",
      title,
      sources,
      ...(manualOpinion.trim() ? { manualOpinion } : {}),
    }),
  wikiOpinion: (topicId: string, text: string) =>
    call<{ topic: WikiTopic }>("creator:library", { op: "wiki-opinion", topicId, text }),
  wikiRefresh: (topicId: string) =>
    call<{ topic: WikiTopic; alertsAdded: number }>("creator:library", { op: "wiki-refresh", topicId }),
  attach: (path: string) =>
    call<{ canceled?: boolean; folder?: LibraryFolder; folders?: LibraryFolder[] }>("creator:library", {
      op: "attach",
      path,
    }),
  revoke: (folderId: string) =>
    call<{ folder: LibraryFolder; folders: LibraryFolder[] }>("creator:library", { op: "revoke", folderId }),
  browse: (folderId: string, relPath = "") =>
    call<BrowseResult>("creator:library", { op: "browse", folderId, ...(relPath ? { relPath } : {}) }),
  read: (folderId: string, relPath: string) =>
    call<FileRead>("creator:library", { op: "read", folderId, relPath }),
  note: (folderId: string, relPath: string, note: string) =>
    call<{ note: LibraryNote }>("creator:library", { op: "note", folderId, relPath, note }),
  search: (query: string) =>
    call<{ query: string; hits: LibraryHit[] }>("creator:library", { op: "search", query }),
  recall: (query: string) => call<RecallResult>("creator:library", { op: "recall", query }),
};

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}
