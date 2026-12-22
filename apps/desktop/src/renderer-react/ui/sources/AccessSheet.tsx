import { FolderOpen, Shield } from "lucide-react";
import {
  formatDate,
  type LibraryAlert,
  type LibraryFolder,
  type LibraryNote,
} from "./library-api.ts";

interface AccessSheetProps {
  folders: LibraryFolder[];
  revokedCount: number;
  notes: LibraryNote[];
  alerts: LibraryAlert[];
  busy: boolean;
  selectedId: string | null;
  onSelect: (folderId: string) => void;
  onRevoke: (folderId: string) => Promise<void>;
  onOpenFile: (folderId: string, relPath: string) => void;
}

export function AccessSheet({
  folders,
  revokedCount,
  notes,
  alerts,
  busy,
  selectedId,
  onSelect,
  onRevoke,
  onOpenFile,
}: AccessSheetProps) {
  const selected = folders.find((folder) => folder.id === selectedId) ?? null;

  return (
    <>
      <div className="sheetbar">
        <Shield size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className="sheet-path">来源与授权</span>
      </div>
      <article>
        <h1>来源与授权</h1>
        <p>
          授权文件夹以只读方式接入，仅在本机检索、引用和查看；不会修改、删除或上传外部原文件。撤销后不再参与后续检索、Wiki 与引用。
        </p>
        <div className="byline">
          已授权 {folders.length} 个文件夹 · 已撤销 {revokedCount} 个 · 手动说明 {notes.length} 条 · 变更提醒 {alerts.length} 条
        </div>
        <h3>已授权文件夹</h3>
        {folders.length === 0 ? (
          <p className="muted-note">还没有授权文件夹。在左侧「接入文件夹」选择本机目录。</p>
        ) : (
          <div className="archive-answer-list">
            {folders.map((folder) => (
              <button
                type="button"
                key={folder.id}
                className="archive-answer-item"
                aria-pressed={folder.id === selectedId}
                onClick={() => onSelect(folder.id)}
              >
                <span className="item-inline">
                  <FolderOpen size={15} strokeWidth={1.7} aria-hidden="true" />
                  <strong>{folder.name}</strong>
                </span>
                <small>{folder.path}</small>
                <small>接入于 {formatDate(folder.addedAt)} · 只读</small>
              </button>
            ))}
          </div>
        )}
        {selected ? (
          <div className="notice">
            <b>《{selected.name}》</b>
            <p>
              当前可读取、检索和引用。撤销后不再读取该目录，已保存作品中的既有文字不会被修改。
            </p>
            <button
              type="button"
              className="soft"
              disabled={busy}
              onClick={() => void onRevoke(selected.id)}
            >
              {busy ? "正在撤销…" : "撤销授权"}
            </button>
          </div>
        ) : null}
        {alerts.length > 0 ? (
          <>
            <h3>文件变化提醒</h3>
            <div className="list-row-group">
              {alerts.slice(0, 10).map((alert) => (
                <div className="list-row" key={alert.id}>
                  <span className="grow">
                    <b>{alert.name}</b>
                    <small>
                      {alert.relPath} · {formatDate(alert.at)} 检测到内容变化，原说明与引用需重新核对。
                    </small>
                  </span>
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => onOpenFile(alert.folderId, alert.relPath)}
                  >
                    查看
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : null}
        {notes.length > 0 ? (
          <>
            <h3>已写手动说明</h3>
            <div className="list-row-group">
              {notes.slice(0, 10).map((note) => (
                <div className="list-row" key={`${note.folderId}/${note.relPath}`}>
                  <span className="grow">
                    <b>{note.name}</b>
                    <small>
                      {note.note}
                      {note.changed ? " · 文件已变化，需核对" : ""}
                    </small>
                  </span>
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => onOpenFile(note.folderId, note.relPath)}
                  >
                    打开
                  </button>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </article>
    </>
  );
}
