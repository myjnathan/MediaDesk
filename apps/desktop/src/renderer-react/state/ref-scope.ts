import type { StoryRefSnapshot } from "./app-types.ts";

export interface RevocationLedger {
  attachmentRevocationEpoch: number;
  revokedFolderEpochs: Readonly<Record<string, number>>;
}

export interface StoryRefFolderScope {
  folders: string[];
  unscoped: boolean;
}

export interface StorySubmissionScope {
  folderIds: string[];
  unscoped: boolean;
}

export function storyRefFolderScope(ref: Pick<StoryRefSnapshot, "id" | "folderIds">): StoryRefFolderScope {
  const folders = new Set(Array.isArray(ref.folderIds) ? ref.folderIds : []);
  if (ref.id.startsWith("lib:")) {
    const rest = ref.id.slice(4);
    const slash = rest.indexOf("/");
    if (slash > 0) folders.add(rest.slice(0, slash));
    return { folders: [...folders], unscoped: slash <= 0 };
  }
  if (Array.isArray(ref.folderIds)) return { folders: [...folders], unscoped: false };
  return { folders: [], unscoped: ref.id.startsWith("wiki:") };
}

export function invalidatedByRevocation(
  ledger: RevocationLedger,
  startEpoch: number,
  refs: Pick<StoryRefSnapshot, "id" | "folderIds">[],
): boolean {
  return refs.some((ref) => {
    const scope = storyRefFolderScope(ref);
    if (scope.unscoped) return ledger.attachmentRevocationEpoch !== startEpoch;
    return scope.folders.some((folderId) => (ledger.revokedFolderEpochs[folderId] ?? 0) > startEpoch);
  });
}

export function storySubmissionFolderScope(
  refs: Pick<StoryRefSnapshot, "id" | "folderIds">[],
): StorySubmissionScope {
  const folderIds = new Set<string>();
  let unscoped = false;
  for (const ref of refs) {
    const scope = storyRefFolderScope(ref);
    if (scope.unscoped) unscoped = true;
    for (const folderId of scope.folders) folderIds.add(folderId);
  }
  return { folderIds: [...folderIds], unscoped };
}
