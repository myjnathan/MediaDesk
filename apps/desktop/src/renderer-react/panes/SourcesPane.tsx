import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  PenLine,
  Plus,
  Quote,
  Upload,
  Video,
} from "lucide-react";
import { errorText } from "../ipc.ts";
import type { StoryAttachment } from "../story/art.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import {
  attachReference,
  libraryCall,
  shortDigest,
  type LibraryBrowse,
  type LibraryEntry,
  type LibraryNote,
  type LibraryRead,
  type LibraryState,
} from "./library-api.ts";
import { MemoryModal } from "./MemoryModal.tsx";
import { LibraryOrganize } from "./LibraryOrganize.tsx";
import { WikiPanel } from "./WikiPanel.tsx";
import { useSourceFocus } from "./source-focus.ts";

interface SourcesPaneProps {
  attachment?: StoryAttachment;
  onClear(): void;
}

function entryIcon(entry: LibraryEntry) {
  if (entry.kind === "directory") return <Folder aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (entry.mediaKind === "image") return <ImageIcon aria-hidden="true" size={15} strokeWidth={1.8} />;
  if (entry.mediaKind === "video") return <Video aria-hidden="true" size={15} strokeWidth={1.8} />;
  return <FileText aria-hidden="true" size={15} strokeWidth={1.8} />;
}

export function SourcesPane({ attachment, onClear }: SourcesPaneProps) {
  const local = useRef<HTMLInputElement>(null);
  const [warning, warn] = useState("");
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const [data, setData] = useState<LibraryState | null>(null);
  const [pathInput, setPathInput] = useState("");
  const [browse, setBrowse] = useState<LibraryBrowse | null>(null);
  const [read, setRead] = useState<LibraryRead | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteError, setNoteError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const next = await libraryCall<LibraryState>({ op: "state" });
      setData(next);
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    setBrowse(null);
    setRead(null);
    setNotice("");
    setError("");
    void refresh();
  }, [accountKey, refresh]);

  useSourceFocus(accountKey, (nextBrowse, nextRead) => { setBrowse(nextBrowse); setRead(nextRead); }, setError, refresh);

  async function load(file: File) {
    try {
      if (file.size > 64000 || !/\.(md|txt)$/i.test(file.name)) throw new Error("unsupported");
      const localText = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!localText.trim() || localText.length > 16000 || localText.includes("\0")) throw new Error("invalid");
      window.dispatchEvent(new CustomEvent("story-attach", {
        detail: { localText, name: file.name, accountId: useCreatorAccountStore.getState().account?.currentId ?? null },
      }));
      warn("");
    } catch {
      warn("请选择 UTF-8 编码、1 至 16000 字的 Markdown 或 TXT 文稿。");
    }
  }

  async function attachFolder(path: string) {
    if (busy) return;
    setBusy("attach");
    setError("");
    setNotice("");
    try {
      const result = await libraryCall<{ folder?: { name: string }; canceled?: boolean }>({
        op: "attach",
        ...(path.trim() ? { path: path.trim() } : {}),
      });
      if (result.canceled) {
        setNotice("已取消选择文件夹。");
        return;
      }
      setPathInput("");
      setNotice(`已只读授权《${result.folder?.name ?? "文件夹"}》，不会修改原文件。`);
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function revokeFolder(folderId: string, name: string) {
    if (busy) return;
    setBusy("revoke");
    setError("");
    try {
      await libraryCall({ op: "revoke", folderId });
      window.dispatchEvent(new CustomEvent("story-detach", { detail: { folderId } }));
      window.dispatchEvent(new CustomEvent("library-changed"));
      if (browse?.folder.id === folderId) setBrowse(null);
      if (read?.folder.id === folderId) setRead(null);
      await refresh();
      setNotice(`已撤销《${name}》的授权；原文、说明与 Wiki 引文停止参与检索，已保存作品保留。`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function browseTo(folderId: string, relPath: string) {
    setBusy("browse");
    setError("");
    try {
      const result = await libraryCall<LibraryBrowse>({ op: "browse", folderId, relPath });
      setBrowse(result);
      setRead(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function openEntry(entry: LibraryEntry) {
    if (!browse || busy) return;
    if (entry.kind === "directory") {
      await browseTo(browse.folder.id, entry.relPath);
      return;
    }
    setBusy("read");
    setError("");
    try {
      const result = await libraryCall<LibraryRead>({
        op: "read",
        folderId: browse.folder.id,
        relPath: entry.relPath,
      });
      setRead(result);
      await refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function goUp() {
    if (!browse || browse.parent === null || busy) return;
    await browseTo(browse.folder.id, browse.parent);
  }

  async function saveNote(value: string) {
    if (!read) return;
    setBusy("note");
    setNoteError("");
    try {
      const result = await libraryCall<{ note: LibraryNote }>({
        op: "note",
        folderId: read.folder.id,
        relPath: read.relPath,
        note: value,
      });
      setRead((current) => (current ? { ...current, note: result.note.note, noteCurrent: true } : current));
      setNoteOpen(false);
      await refresh();
      setNotice("手写说明已保存到当前身份，原件未被修改。");
    } catch (err) {
      setNoteError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function citeFile() {
    if (!read) return;
    attachReference({
      name: read.name,
      localText: read.excerpt || read.note || read.name,
      reference: `授权文件夹《${read.folder.name}》 · ${read.relPath} · SHA-256 ${shortDigest(read.digest)}`,
      folderId: read.folder.id,
    });
    setNotice("已把该资料附加到左侧对话，仅随本次请求发送。");
  }

  const folders = data?.folders ?? [];

  return (
    <div className="md-sources">
      <header className="md-sources-head">
        <h2>资料</h2>
        <p>创作前可用的依据：授权文件夹、专题 Wiki 与本地材料。资料按当前创作身份隔离。</p>
      </header>
      <div className="md-source-actions">
        <input
          hidden
          ref={local}
          type="file"
          aria-label="选择本地资料"
          accept=".md,.txt"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void load(file);
          }}
        />
        <button type="button" onClick={() => local.current?.click()}>
          <Upload aria-hidden="true" size={15} strokeWidth={1.8} />
          导入本地文稿
        </button>
        {attachment && "localText" in attachment && (
          <span className="md-source-current">
            当前材料：<strong>{attachment.name}</strong>
            <button type="button" onClick={onClear}>移除</button>
          </span>
        )}
      </div>
      {warning && <p role="alert" className="md-source-error">{warning}</p>}
      {error ? <p role="alert" className="md-source-error">{error}</p> : null}
      {notice ? <p role="status" className="md-source-notice">{notice}</p> : null}

      <div className="md-sources-grid">
        <section className="md-source-block" id="library-folders" aria-label="已授权文件夹">
          <div className="md-source-block-head">
            <h3><FolderOpen aria-hidden="true" size={15} strokeWidth={1.8} />已授权文件夹</h3>
            <small>只读 · 不修改原文件</small>
          </div>
          <form
            className="md-folder-attach"
            onSubmit={(event) => {
              event.preventDefault();
              void attachFolder(pathInput);
            }}
          >
            <input
              aria-label="授权文件夹路径"
              placeholder="粘贴文件夹绝对路径，例如 /Users/you/素材"
              maxLength={512}
              value={pathInput}
              disabled={busy !== ""}
              onChange={(event) => setPathInput(event.target.value)}
            />
            <button type="submit" disabled={busy !== "" || !pathInput.trim()}>
              <Plus aria-hidden="true" size={14} strokeWidth={1.9} />授权只读文件夹
            </button>
            <button type="button" disabled={busy !== ""} onClick={() => void attachFolder("")}>
              选择文件夹…
            </button>
          </form>

          {data && data.alerts.length > 0 && (
            <div className="md-library-alerts" role="status" aria-label="外部文件更新">
              <strong><AlertTriangle aria-hidden="true" size={14} strokeWidth={1.8} />外部文件有更新</strong>
              <ul>
                {data.alerts.map((alert) => (
                  <li key={alert.id}>
                    <span>{alert.name} · {alert.relPath}</span>
                    <small>{shortDigest(alert.previousDigest)} → {shortDigest(alert.digest)}；手写说明已保留</small>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {folders.length === 0 ? (
            <p className="md-source-hint">尚未接入电脑文件夹。授权后只读浏览、逐层查看目录，不修改原文件。</p>
          ) : (
            <ul className="md-folder-list" aria-label="授权文件夹列表">
              {folders.map((folder) => (
                <li key={folder.id} className="md-folder-row">
                  <div>
                    <strong>{folder.name}</strong>
                    <small>{folder.path} · 只读</small>
                  </div>
                  <div className="md-folder-actions">
                    <button type="button" disabled={busy !== ""} onClick={() => void browseTo(folder.id, "")}>
                      打开
                    </button>
                    <button type="button" disabled={busy !== ""} onClick={() => void revokeFolder(folder.id, folder.name)}>
                      撤销授权
                    </button>
                  </div>
                  <LibraryOrganize folder={folder} />
                </li>
              ))}
            </ul>
          )}
          {data && data.revokedCount > 0 && (
            <p className="md-source-hint">
              已撤销 {data.revokedCount} 个文件夹；其原文、说明与 Wiki 引文不再参与检索或引用。
            </p>
          )}

          {browse && (
            <div className="md-folder-browse" aria-label={"目录 " + browse.folder.name}>
              <div className="md-browser-bar">
                {browse.parent !== null && (
                  <button type="button" disabled={busy !== ""} onClick={() => void goUp()}>
                    <ChevronLeft aria-hidden="true" size={14} strokeWidth={1.9} />上一级
                  </button>
                )}
                <span className="md-browser-path">
                  {browse.folder.name}{browse.relPath ? " / " + browse.relPath.replaceAll("/", " / ") : ""}
                </span>
                <button type="button" disabled={busy !== ""} onClick={() => { setBrowse(null); setRead(null); }}>收起</button>
              </div>
              {browse.entries.length === 0 ? (
                <p className="md-source-hint">此目录没有可读取的文件。</p>
              ) : (
                <ul className="md-entry-list">
                  {browse.entries.map((entry) => (
                    <li key={entry.relPath}>
                      <button type="button" className="md-entry-row" disabled={busy !== ""} onClick={() => void openEntry(entry)}>
                        {entryIcon(entry)}
                        <span>{entry.name}{entry.note ? <em>已写说明</em> : null}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {browse.truncated && <p className="md-source-hint">仅显示前 {browse.entries.length} 项，可进入子目录查看。</p>}
            </div>
          )}

          {read && (
            <div className="md-file-view" aria-label={"资料预览 " + read.name}>
              <div className="md-file-head">
                <strong>{read.name}</strong>
                <small>{read.mediaKind === "image" ? "图片" : read.mediaKind === "video" ? "视频" : read.mediaKind === "text" ? "文本" : "文件"}{" · "}{read.size} 字节{" · SHA-256 "}{shortDigest(read.digest)}</small>
              </div>
              {read.preview && <img className="md-file-preview" src={read.preview} alt={read.name} />}
              {read.excerpt && <p className="md-file-excerpt">{read.excerpt}</p>}
              {read.note && <p className="md-file-note"><strong>手写说明</strong>{read.note}</p>}
              {read.note && !read.noteCurrent && <p className="md-source-error" role="status">原件已更新，手写说明已保留，请核对。</p>}
              <div className="md-file-actions">
                <button type="button" disabled={busy !== ""} onClick={() => { setNoteError(""); setNoteOpen(true); }}>
                  <PenLine aria-hidden="true" size={14} strokeWidth={1.8} />{read.note ? "编辑说明" : "写素材说明"}
                </button>
                <button type="button" disabled={busy !== ""} onClick={citeFile}>
                  <Quote aria-hidden="true" size={14} strokeWidth={1.8} />引用到对话
                </button>
                <button type="button" disabled={busy !== ""} onClick={() => setRead(null)}>关闭预览</button>
              </div>
            </div>
          )}
        </section>

        <WikiPanel />
      </div>

      <section className="md-source-row">
        <h3>本地材料</h3>
        <p>导入 Markdown 或 TXT 文稿会附加到左侧对话，仅随本次请求发送到模型。</p>
      </section>

      <MemoryModal
        open={noteOpen}
        title={"素材说明 · " + (read?.name ?? "")}
        label="手写说明（保存在当前身份，原件只读）"
        placeholder="例如：00:08–00:16 小舟从雾中驶入画面，保留现场声。"
        initialValue={read?.note ?? ""}
        maxLength={1200}
        busy={busy === "note"}
        error={noteError}
        onSave={(value) => void saveNote(value)}
        onClose={() => setNoteOpen(false)}
      />
    </div>
  );
}
