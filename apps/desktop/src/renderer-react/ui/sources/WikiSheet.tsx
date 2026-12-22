import { useEffect, useState } from "react";
import { BookMarked, RefreshCw } from "lucide-react";
import { formatDate, type WikiTopic } from "./library-api.ts";

interface WikiSheetProps {
  topic: WikiTopic;
  busy: boolean;
  onCite: () => void;
  onSaveOpinion: (text: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenCitation: (folderId: string, relPath: string) => void;
}

export function WikiSheet({ topic, busy, onCite, onSaveOpinion, onRefresh, onOpenCitation }: WikiSheetProps) {
  const [opinion, setOpinion] = useState(topic.manualOpinion);

  useEffect(() => {
    setOpinion(topic.manualOpinion);
  }, [topic.id, topic.manualOpinion]);

  const usable = topic.citations.filter((citation) => citation.status !== "offline");
  const dirty = opinion.trim() !== topic.manualOpinion.trim();

  return (
    <>
      <div className="sheetbar">
        <BookMarked size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className="sheet-path">专题 Wiki · 更新 {formatDate(topic.updatedAt)}</span>
        <span className="fill" />
        <button type="button" className="soft" disabled={busy} onClick={() => void onRefresh()}>
          <RefreshCw size={13} aria-hidden="true" />
          核对来源
        </button>
        <button type="button" className="primary" disabled={busy || usable.length === 0} onClick={onCite}>
          引用依据
        </button>
      </div>
      <article>
        <div className="byline">
          专题笔记 / {usable.length} 份可用依据
          {topic.offlineCitations > 0 ? ` · ${topic.offlineCitations} 份暂离线` : ""}
        </div>
        <h1>{topic.title}</h1>
        <h3>概览</h3>
        <p className="prose">{topic.overview || "尚未关联可用原文依据。"}</p>
        {topic.points.length > 0 ? (
          <>
            <h3>要点</h3>
            <ul className="wiki-points">
              {topic.points.map((point, index) => (
                <li key={index}>{point}</li>
              ))}
            </ul>
          </>
        ) : null}
        {topic.sourceAlerts.length > 0 ? (
          <div className="notice">
            {topic.sourceAlerts.map((alert) => (
              <p key={alert.id}>{alert.message}</p>
            ))}
          </div>
        ) : null}
        <h3>我的观点</h3>
        <label className="archive-note-field">
          作者手写，独立于来源更新。来源更正时不会被覆盖。
          <textarea
            value={opinion}
            maxLength={2000}
            placeholder="写下自己的判断。来源更新时，保留你的手改。"
            onChange={(event) => setOpinion(event.target.value)}
          />
        </label>
        <div className="archive-buttons">
          <button
            type="button"
            className="primary"
            disabled={busy || !dirty}
            onClick={() => void onSaveOpinion(opinion)}
          >
            {busy ? "正在保存…" : "保存观点"}
          </button>
          {topic.manualOpinionUpdatedAt ? (
            <small className="muted-note small">最近更新 {formatDate(topic.manualOpinionUpdatedAt)}</small>
          ) : null}
        </div>
        <h3>原文依据</h3>
        {topic.citations.length === 0 ? (
          <p className="muted-note">
            尚无可用依据。{topic.excludedCitations > 0 ? `已排除 ${topic.excludedCitations} 份受限或不可用来源。` : ""}
          </p>
        ) : (
          <div className="archive-answer-list">
            {topic.citations.map((citation) => (
              <button
                type="button"
                key={`${citation.folderId}/${citation.relPath}`}
                className="archive-answer-item"
                disabled={citation.status === "offline"}
                onClick={() => onOpenCitation(citation.folderId, citation.relPath)}
              >
                <strong>{citation.name}</strong>
                {citation.status === "offline" ? " · 暂离线" : ""}
                <span className="answer-excerpt">
                  {citation.excerpt || citation.note || "仅记录文件摘要，暂无可读正文。"}
                </span>
                <small>
                  授权文件夹 · {citation.folderName ?? citation.folderId} · {citation.relPath}
                </small>
              </button>
            ))}
          </div>
        )}
        {topic.excludedCitations > 0 ? (
          <p className="muted-note small">已排除 {topic.excludedCitations} 份因撤销授权或不可用的来源。</p>
        ) : null}
      </article>
    </>
  );
}
