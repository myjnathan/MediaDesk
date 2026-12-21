import { useEffect, useRef } from "react";
import { errorText } from "../ipc.ts";
import {
  consumeFinderFocus,
  subscribeFinderFocus,
  takeFinderFocus,
  type FinderFocus,
} from "../story/finder-focus.ts";
import { libraryCall, type LibraryBrowse, type LibraryRead } from "./library-api.ts";

export function useSourceFocus(
  accountKey: string,
  onOpen: (browse: LibraryBrowse, read: LibraryRead) => void,
  onError: (message: string) => void,
  refresh: () => Promise<void>,
): void {
  const latest = useRef({ onOpen, onError, refresh });
  latest.current = { onOpen, onError, refresh };
  useEffect(() => {
    let live = true;
    const open = async (folderId: string, relPath: string) => {
      const parent = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
      try {
        const [browse, read] = await Promise.all([
          libraryCall<LibraryBrowse>({ op: "browse", folderId, relPath: parent }),
          libraryCall<LibraryRead>({ op: "read", folderId, relPath }),
        ]);
        if (!live) return;
        latest.current.onOpen(browse, read);
        latest.current.onError("");
        await latest.current.refresh();
      } catch (err) {
        if (live) latest.current.onError(errorText(err));
      }
    };
    const handle = (focus: FinderFocus) => {
      if (focus.kind !== "source" || focus.accountKey !== accountKey) return;
      consumeFinderFocus(focus);
      void open(focus.folderId, focus.relPath);
    };
    const pending = takeFinderFocus("source", accountKey);
    if (pending) handle(pending);
    const unsubscribe = subscribeFinderFocus(handle);
    return () => { live = false; unsubscribe(); };
  }, [accountKey]);
}
