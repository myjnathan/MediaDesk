import { useState } from "react";
import { BookMarked, FolderOpen, Library as LibraryIcon, Plus, Shield } from "lucide-react";
import type { LibraryFolder, LibraryMode } from "./library-api.ts";
import { Dialog } from "../Dialog.tsx";

interface LibraryRailProps {
  folders: LibraryFolder[];
  mode: LibraryMode;
  activeFolderId: string | null;
  allCount: number;
  wikiCount: number;
  accountName: string;
  onMode: (mode: LibraryMode) => void;
  onFolder: (folderId: string) => void;
  onAttach: (path: string) => Promise<string | null>;
}

export function LibraryRail({
  folders,
  mode,
  activeFolderId,
  allCount,
  wikiCount,
  accountName,
  onMode,
  onFolder,
  onAttach,
}: LibraryRailProps) {
  const [attachOpen, setAttachOpen] = useState(false);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function openAttach() {
    setPath("");
    setError("");
    setAttachOpen(true);
  }

  async function submitAttach() {
    if (busy) return;
    setBusy(true);
    setError("");
    const message = await onAttach(path.trim());
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    setAttachOpen(false);
  }

  return (
    <div className="archive-rail">
      <h1>资料库</h1>
      <button
        type="button"
        className={mode === "all" ? "current" : ""}
        aria-pressed={mode === "all"}
        onClick={() => onMode("all")}
      >
        <LibraryIcon size={17} strokeWidth={1.7} aria-hidden="true" />
        全部资料
        <small>{allCount}</small>
      </button>
      <button
        type="button"
        className={mode === "wiki" ? "current" : ""}
        aria-pressed={mode === "wiki"}
        onClick={() => onMode("wiki")}
      >
        <BookMarked size={17} strokeWidth={1.7} aria-hidden="true" />
        专题 Wiki
        <small>{wikiCount}</small>
      </button>
      <div className="archive-rail-label">电脑文件夹</div>
      {folders.length === 0 ? (
        <p className="archive-rail-note">尚未接入文件夹。授权后只读浏览原文，原件不会被修改。</p>
      ) : (
        folders.map((folder) => (
          <button
            type="button"
            key={folder.id}
            className={mode === "folders" && activeFolderId === folder.id ? "current" : ""}
            title={folder.path}
            aria-pressed={mode === "folders" && activeFolderId === folder.id}
            onClick={() => onFolder(folder.id)}
          >
            <FolderOpen size={17} strokeWidth={1.7} aria-hidden="true" />
            {folder.name}
          </button>
        ))
      )}
      <button type="button" className="rail-add" onClick={openAttach}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
        接入文件夹
      </button>
      <div className="archive-rail-end">
        <button
          type="button"
          className={mode === "access" ? "current" : ""}
          aria-pressed={mode === "access"}
          onClick={() => onMode("access")}
        >
          <Shield size={17} strokeWidth={1.7} aria-hidden="true" />
          来源与授权
        </button>
        <small>{accountName} · 仅当前身份</small>
      </div>

      {attachOpen ? (
        <Dialog title="接入文件夹" onClose={() => setAttachOpen(false)}>
          <p>接入后只读浏览、检索与引用，不修改外部原文件。留空路径时由系统弹出文件夹选择器。</p>
          <label className="field">
            文件夹路径
            <input
              autoFocus
              value={path}
              placeholder="例如 /Users/you/Documents/素材库"
              onChange={(event) => setPath(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void submitAttach();
                }
              }}
            />
          </label>
          {error ? <p role="alert" className="md-error">{error}</p> : null}
          <div className="actions">
            <button type="button" className="soft" disabled={busy} onClick={() => setAttachOpen(false)}>
              取消
            </button>
            <span className="fill" />
            <button type="button" className="primary" disabled={busy} onClick={() => void submitAttach()}>
              {busy ? "正在接入…" : "接入"}
            </button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
