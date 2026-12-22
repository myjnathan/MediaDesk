import { useEffect, useState } from "react";
import { ArrowUp, FileText, FolderOpen, Sparkles } from "lucide-react";
import { errorText } from "../../ipc.ts";
import { formatDate, libraryApi, type FileRead, type RecallResult } from "./library-api.ts";

interface FileSheetProps {
  file: FileRead;
  busy: boolean;
  onCite: () => void;
  onSaveNote: (note: string) => Promise<void>;
  onOpenCitation: (folderId: string, relPath: string) => void;
}

export function FileSheet({ file, busy, onCite, onSaveNote, onOpenCitation }: FileSheetProps) {
  const [note, setNote] = useState(file.note ?? "");
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<RecallResult | null>(null);
  const [askError, setAskError] = useState("");
  const key = `${file.folder.id}/${file.relPath}`;

  function excerptParts(): { heading: string; body: string } {
    const raw = (file.excerpt ?? "").replace(/^\uFEFF/, "").trimStart();
    const match = /^#{1,6}\s+(.+?)\s*(?:\r?\n+|$)([\s\S]*)$/.exec(raw);
    if (!match) return { heading: "", body: raw };
    return { heading: match[1]!.trim(), body: match[2]!.trim() };
  }
  const excerpt = excerptParts();
  const normTitle = (value: string) => value.replace(/\s+/g, "");
  const headingTitle = normTitle(excerpt.heading);
  const duplicateHeading =
    headingTitle.length > 0 &&
    (headingTitle === normTitle(file.name) ||
      headingTitle === normTitle(file.name.replace(/\.[^.]+$/, "")));

  useEffect(() => {
    setNote(file.note ?? "");
    setQuestion("");
    setAnswer(null);
    setAskError("");
  }, [key]);

  useEffect(() => {
    setNote(file.note ?? "");
  }, [file.note]);

  async function ask() {
    const query = question.trim();
    if (!query || asking) return;
    setAsking(true);
    setAskError("");
    try {
      const result = await libraryApi.recall(query);
      setAnswer(result);
    } catch (error) {
      setAskError(errorText(error));
      setAnswer(null);
    } finally {
      setAsking(false);
    }
  }

  const dirty = note.trim() !== (file.note ?? "").trim();

  return (
    <>
      <div className="sheetbar">
        <FolderOpen size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className="sheet-path">
          {file.folder.name} / {file.relPath}
        </span>
        <span className="fill" />
        {file.changed ? <span className="badge">来源已变化</span> : null}
        <button type="button" className="primary" onClick={onCite}>
          引用到对话
        </button>
      </div>
      <article>
        {file.preview ? <img className="panorama" src={file.preview} alt={file.name} /> : null}
        <div className="byline">
          <FileText size={15} strokeWidth={1.7} aria-hidden="true" />
          {file.folder.name} · {file.relPath} · {Math.max(1, Math.round(file.size / 1024))} KB
        </div>
        <h1>{file.name}</h1>
        {file.excerpt ? (
          <>
            {excerpt.heading && !duplicateHeading ? (
              <h2 className="prose-heading">{excerpt.heading}</h2>
            ) : null}
            {excerpt.body ? <p className="prose">{excerpt.body}</p> : null}
          </>
        ) : (
          <p className="prose">
            {file.mediaKind === "image" || file.mediaKind === "video"
              ? "这是媒体文件，仅显示本地预览与手动说明，不自动解析内容。"
              : "该文件没有可读文本摘录，请填写手动说明后再引用。"}
          </p>
        )}
        {file.alerts.length > 0 ? (
          <div className="notice">
            该文件自上次记录后发生变化（{formatDate(file.alerts[0]!.at)}），原说明仍保留，请核对后再引用。
          </div>
        ) : null}
        <label className="archive-note-field">
          给这个文件的说明（最多 1200 字）
          <textarea
            value={note}
            maxLength={1200}
            placeholder="写下画面、时间段、使用限制或关键页码。"
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <div className="archive-buttons">
          <button
            type="button"
            className="primary"
            disabled={busy || !note.trim() || !dirty}
            onClick={() => void onSaveNote(note)}
          >
            {busy ? "正在保存…" : "保存说明"}
          </button>
          <small className="muted-note small">
            {file.noteCurrent ? "说明对应当前文件摘要。" : "文件已变化，说明尚未更新到当前版本。"}
          </small>
        </div>
        <div className="askbox">
          <div className="askbox-head">
            <Sparkles size={17} strokeWidth={1.7} aria-hidden="true" />
            <b>向这些资料提问</b>
            <small>在本机授权资料中查找原句</small>
          </div>
          <div className="archive-search">
            <input
              value={question}
              maxLength={100}
              placeholder="例如，雾气有什么作用？"
              aria-label="在资料库中查找原句"
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void ask();
                }
              }}
            />
            <button
              type="button"
              className="primary"
              title="查找原文"
              aria-label="查找原文"
              disabled={asking || !question.trim()}
              onClick={() => void ask()}
            >
              <ArrowUp size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
          {askError ? <p role="alert" className="md-error">{askError}</p> : null}
          {answer ? (
            <div className="archive-answer-list">
              {answer.text ? (
                <p className="archive-answer">{answer.text}</p>
              ) : (
                <p className="archive-answer">当前资料没有匹配依据，试试更具体的关键词。</p>
              )}
              {answer.citations.slice(0, 4).map((citation) => (
                <button
                  type="button"
                  key={`${citation.folderId}/${citation.relPath}`}
                  className="archive-answer-item"
                  onClick={() => onOpenCitation(citation.folderId, citation.relPath)}
                >
                  {citation.excerpt || citation.note || citation.name}
                  <small>
                    来源 · {citation.name} · {citation.folderName}
                  </small>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </article>
    </>
  );
}
