import { useState } from "react";
import { BookMarked } from "lucide-react";
import type { LibraryHit, WikiSourceInput } from "./library-api.ts";

interface WikiCreateSheetProps {
  candidates: LibraryHit[];
  loading: boolean;
  busy: boolean;
  onCancel: () => void;
  onCreate: (title: string, sources: WikiSourceInput[], opinion: string) => Promise<string | null>;
}

export function WikiCreateSheet({
  candidates,
  loading,
  busy,
  onCancel,
  onCreate,
}: WikiCreateSheetProps) {
  const [title, setTitle] = useState("");
  const [opinion, setOpinion] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");

  const chosen = candidates.filter((hit) => selected[`${hit.folderId}/${hit.relPath}`]);

  function toggle(hit: LibraryHit) {
    const key = `${hit.folderId}/${hit.relPath}`;
    setSelected((previous) => ({ ...previous, [key]: !previous[key] }));
  }

  async function submit() {
    if (busy) return;
    if (!title.trim()) {
      setError("请填写专题名称。");
      return;
    }
    if (chosen.length === 0) {
      setError("请至少选择一份原文依据。");
      return;
    }
    setError("");
    const message = await onCreate(
      title.trim(),
      chosen.map((hit) => ({ folderId: hit.folderId, relPath: hit.relPath })),
      opinion.trim(),
    );
    if (message) setError(message);
  }

  return (
    <>
      <div className="sheetbar">
        <BookMarked size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className="sheet-path">新建专题 Wiki</span>
        <span className="fill" />
        <button type="button" className="soft" disabled={busy} onClick={onCancel}>
          取消
        </button>
      </div>
      <article>
        <h1>建立专题 Wiki</h1>
        <p>选择已授权原文作为依据。概览与要点由来源生成，我的观点仅由作者手写且不会被自动覆盖。</p>
        <div className="archive-wiki-create">
          <label className="archive-note-field">
            专题名称
            <input
              className="text-input"
              value={title}
              maxLength={60}
              placeholder="例如：山水摄影中的留白"
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="archive-note-field">
            我的观点（可选，之后可随时修改）
            <textarea
              value={opinion}
              maxLength={2000}
              placeholder="写下你的判断与取舍。"
              onChange={(event) => setOpinion(event.target.value)}
            />
          </label>
          <h3>选择原文依据（{chosen.length} 份已选）</h3>
          {loading ? (
            <p className="muted-note">正在读取可用资料…</p>
          ) : candidates.length === 0 ? (
            <p className="muted-note">尚未有可用资料。请先接入文件夹并授权原文。</p>
          ) : (
            <div className="archive-evidence-list">
              {candidates.map((hit) => {
                const key = `${hit.folderId}/${hit.relPath}`;
                return (
                  <label className="archive-evidence" key={key}>
                    <input
                      type="checkbox"
                      checked={Boolean(selected[key])}
                      onChange={() => toggle(hit)}
                    />
                    <span>
                      {hit.name}
                      <small>
                        {hit.folderName} · {hit.relPath}
                        {hit.excerpt ? ` · ${hit.excerpt.slice(0, 80)}` : ""}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
          {error ? <p role="alert" className="md-error">{error}</p> : null}
          <div className="archive-buttons">
            <button type="button" className="soft" disabled={busy} onClick={onCancel}>
              取消
            </button>
            <span className="fill" />
            <button
              type="button"
              className="primary"
              disabled={busy || loading || !title.trim() || chosen.length === 0}
              onClick={() => void submit()}
            >
              {busy ? "正在创建…" : "保存专题"}
            </button>
          </div>
        </div>
      </article>
    </>
  );
}
