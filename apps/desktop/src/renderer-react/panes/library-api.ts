import { call } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";

export interface LibraryFolder {
  id: string;
  name: string;
  path: string;
  addedAt: string;
  readOnly: boolean;
  organize: boolean;
  revokedAt?: string;
}

export interface LibraryEntry {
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

export interface LibraryAlert {
  id: string;
  folderId: string;
  relPath: string;
  name: string;
  previousDigest: string;
  digest: string;
  at: string;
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

export interface LibraryState {
  folders: LibraryFolder[];
  revokedCount: number;
  notes: LibraryNote[];
  alerts: LibraryAlert[];
}

export interface LibraryBrowse {
  folder: LibraryFolder;
  relPath: string;
  parent: string | null;
  entries: LibraryEntry[];
  total: number;
  truncated: boolean;
}

export interface LibraryRead {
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

export interface WikiTopic {
  id: string;
  title: string;
  overview: string;
  points: string[];
  manualOpinion: string;
  manualOpinionUpdatedAt: string | null;
  citations: Array<{
    folderId: string;
    folderName?: string;
    relPath: string;
    name: string;
    digest: string;
    excerpt: string;
    note?: string;
    addedAt?: string;
    status?: "offline";
  }>;
  offlineCitations?: number;
  excludedCitations: number;
  sourceAlerts: Array<{
    id: string;
    folderId: string;
    relPath: string;
    name: string;
    previousDigest: string;
    digest: string;
    at: string;
    message: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface ReferenceItem {
  kind: "file" | "wiki";
  id: string;
  name: string;
  title: string;
  subtitle: string;
  excerpt: string;
  localText: string;
  reference: string;
  folderId?: string;
  folderIds?: string[];
  relPath?: string;
  topicId?: string;
  digest?: string;
  note?: string;
  mediaKind?: string;
}

export async function libraryCall<T>(payload: Record<string, unknown>): Promise<T> {
  return call<T>("creator:library", payload);
}

export function shortDigest(digest?: string): string {
  return digest ? digest.slice(0, 12) : "—";
}

export function attachReference(detail: {
  name: string;
  localText: string;
  reference: string;
  folderId?: string;
  folderIds?: string[];
  topicId?: string;
}): void {
  const accountId = useCreatorAccountStore.getState().account?.currentId ?? null;
  window.dispatchEvent(new CustomEvent("story-attach", { detail: { ...detail, accountId } }));
}
