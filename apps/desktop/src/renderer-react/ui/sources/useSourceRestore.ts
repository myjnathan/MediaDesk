import { useEffect, useRef } from "react";
import { readSourceMemory, resetSourceMemory, writeSourceMemory } from "../../state/sources-memory.ts";
import type { BrowseResult, FileRead, LibraryMode, WikiTopic } from "./library-api.ts";
import { restoreSources } from "./library-restore.ts";

export interface SourceSnapshot {
  mode: LibraryMode;
  query: string;
  browse: BrowseResult | null;
  file: FileRead | null;
  topic: WikiTopic | null;
  selectedAccessId: string | null;
}

export interface SourceRestoreActions {
  setMode: (mode: LibraryMode) => void;
  setQuery: (query: string) => void;
  setBrowse: (browse: BrowseResult | null) => void;
  setFile: (file: FileRead | null) => void;
  setTopic: (topic: WikiTopic | null) => void;
  setSelectedAccessId: (id: string | null) => void;
  setHydrated: (value: boolean) => void;
  resetLists: () => void;
}

export function useSourceRestore(
  accountKey: string,
  snapshot: SourceSnapshot,
  actions: SourceRestoreActions,
  hydrated: boolean,
): void {
  const previousAccount = useRef<string | null>(null);
  const latest = useRef({ snapshot, actions });
  latest.current = { snapshot, actions };

  useEffect(() => {
    const changed = previousAccount.current !== null && previousAccount.current !== accountKey;
    previousAccount.current = accountKey;
    const current = latest.current.actions;
    if (changed) {
      resetSourceMemory();
      current.resetLists();
      current.setMode("all");
      current.setQuery("");
      current.setBrowse(null);
      current.setFile(null);
      current.setTopic(null);
      current.setSelectedAccessId(null);
    }
    const saved = changed ? null : readSourceMemory();
    let live = true;
    current.setHydrated(false);
    void (async () => {
      try {
        const restored = saved ? await restoreSources(saved) : null;
        if (!live || !restored) return;
        current.setBrowse(restored.browse);
        current.setFile(restored.file);
        current.setTopic(restored.topic);
      } finally {
        if (live) current.setHydrated(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [accountKey]);

  const { mode, query, browse, file, topic, selectedAccessId } = snapshot;
  useEffect(() => {
    if (!hydrated) return;
    writeSourceMemory({
      mode,
      query,
      browse: browse ? { folderId: browse.folder.id, relPath: browse.relPath } : null,
      file: file ? { folderId: file.folder.id, relPath: file.relPath } : null,
      topicId: topic?.id ?? null,
      selectedAccessId,
    });
  }, [hydrated, mode, query, browse, file, topic, selectedAccessId]);
}
