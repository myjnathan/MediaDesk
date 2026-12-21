import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Check,
  Plus,
  Quote,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import {
  attachReference,
  libraryCall,
  shortDigest,
  type ReferenceItem,
  type WikiTopic,
} from "./library-api.ts";
import { MemoryModal } from "./MemoryModal.tsx";
import { consumeFinderFocus, subscribeFinderFocus, takeFinderFocus, type FinderFocus } from "../story/finder-focus.ts";

function wikiLocalText(topic: WikiTopic): string {
  return [
    `概览：${topic.overview}`,
    ...(topic.points.length > 0 ? [`要点：${topic.points.join("；")}`] : []),
    topic.manualOpinion ? `我的观点：${topic.manualOpinion}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 1400);
}

export function WikiPanel() {
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const [topics, setTopics] = useState<WikiTopic[]>([]);
  const [topic, setTopic] = useState<WikiTopic | null>(null);
  const [files, setFiles] = useState<ReferenceItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [sources, setSources] = useState<string[]>([]);
  const [opinionOpen, setOpinionOpen] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadTopics = useCallback(async (selectId?: string) => {
    try {
      const result = await libraryCall<{ topics: WikiTopic[] }>({ op: "wiki-list" });
      const list = Array.isArray(result.topics) ? result.topics : [];
      setTopics(list);
      const wanted = selectId ?? null;
      if (wanted) {
        const found = list.find((item) => item.id === wanted);
        if (found) setTopic(found);
      }
      setError("");
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    setTopic(null);
    setTopics([]);
    setCreating(false);
    setOpinionOpen(false);
    setNotice("");
    void loadTopics();
  }, [accountKey, loadTopics]);

  async function openTopic(id: string) {
    setBusy("read");
    setError("");
    setNotice("");
    try {
      const result = await libraryCall<{ topic: WikiTopic }>({ op: "wiki-read", topicId: id });
      setTopic(result.topic);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  useEffect(() => {
    const onFocus = (focus: FinderFocus) => {
      if (focus.kind !== "wiki" || focus.accountKey !== accountKey) return;
      consumeFinderFocus(focus);
      void openTopic(focus.topicId);
    };
    const pending = takeFinderFocus("wiki", accountKey);
    if (pending) onFocus(pending);
    return subscribeFinderFocus(onFocus);
  }, [accountKey]);

  async function startCreate() {
    setCreating(true);
    setError("");
    setNotice("");
    setTitle("");
    setSources([]);
    try {
      const result = await libraryCall<{ references: ReferenceItem[] }>({ op: "references", query: "" });
      setFiles((Array.isArray(result.references) ? result.references : []).filter((item) => item.kind === "file").slice(0, 10));
    } catch (err) {
      setFiles([]);
      setError(errorText(err));
    }
  }

  async function createTopic() {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("请填写专题名称。");
      return;
    }
    setBusy("create");
    setError("");
    try {
      const chosen = files
        .filter((item) => sources.includes(item.id) && item.folderId && item.relPath)
        .map((item) => ({ folderId: item.folderId!, relPath: item.relPath! }));
      const result = await libraryCall<{ topic: WikiTopic }>({
        op: "wiki-create",
        title: trimmed,
        sources: chosen,
      });
      setTopic(result.topic);
      setCreating(false);
      setNotice("专题 Wiki 已建立，概览与要点可逐层查看。");
      await loadTopics(result.topic.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function saveOpinion(value: string) {
    if (!topic) return;
    setBusy("opinion");
    setError("");
    try {
      const result = await libraryCall<{ topic: WikiTopic }>({ op: "wiki-opinion", topicId: topic.id, text: value });
      setTopic(result.topic);
      setOpinionOpen(false);
      setNotice("我的观点已保存；来源更正与自动核对不会覆盖它。");
      await loadTopics(result.topic.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  async function refreshTopic() {
    if (!topic) return;
    setBusy("refresh");
    setError("");
    setNotice("");
    try {
      const result = await libraryCall<{ topic: WikiTopic; alertsAdded: number }>({
        op: "wiki-refresh",
        topicId: topic.id,
      });
      setTopic(result.topic);
      setNotice(
        result.alertsAdded > 0
          ? `发现 ${result.alertsAdded} 处来源更正，我的观点已保留。`
          : "已核对来源，暂无新的更正。",
      );
      await loadTopics(result.topic.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy("");
    }
  }

  function citeTopic() {
    if (!topic) return;
    attachReference({
      name: topic.title,
      localText: wikiLocalText(topic),
      reference: `专题 Wiki《${topic.title}》 · 依据 ${topic.citations.length} 份`,
      topicId: topic.id,
      folderIds: [...new Set(topic.citations.map((citation) => citation.folderId))],
    });
    setNotice("已把专题 Wiki 附加到左侧对话，仅随本次请求发送。");
  }

  return (
    <section className="md-source-block" id="wiki-panel" aria-label="专题 Wiki">
      <div className="md-source-block-head">
        <h3><BookOpen aria-hidden="true" size={15} strokeWidth={1.8} />专题 Wiki</h3>
        <button type="button" onClick={() => void startCreate()} disabled={busy !== ""}>
          <Plus aria-hidden="true" size={14} strokeWidth={1.9} />新建专题
        </button>
      </div>
      <p className="md-source-hint">
        按「概览 → 要点 → 原文依据」逐层阅读。你手写的「我的观点」受保护，来源更正不会覆盖。
      </p>
      {error ? <p className="md-source-error" role="alert">{error}</p> : null}
      {notice ? <p className="md-source-notice" role="status">{notice}</p> : null}

      {creating && (
        <div className="md-wiki-create">
          <label htmlFor="wiki-title-input">专题名称</label>
          <input
            id="wiki-title-input"
            aria-label="专题名称"
            maxLength={60}
            placeholder="例如：雨雾题材"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <small>选择仍可用的原文依据（可稍后补充）：</small>
          {files.length === 0 ? (
            <p className="md-source-hint">当前授权文件夹暂无资料，可直接建立空白专题。</p>
          ) : (
            <ul className="md-wiki-source-options">
              {files.map((item) => (
                <li key={item.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={sources.includes(item.id)}
                      onChange={(event) =>
                        setSources((current) =>
                          event.target.checked
                            ? [...current, item.id]
                            : current.filter((id) => id !== item.id),
                        )
                      }
                    />
                    <span>{item.title}<small>{item.subtitle}</small></span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="md-wiki-actions">
            <button type="button" disabled={busy !== ""} onClick={() => setCreating(false)}>取消</button>
            <button type="button" className="md-library-primary" disabled={busy !== ""} onClick={() => void createTopic()}>
              {busy === "create" ? "正在保存…" : "保存专题"}
            </button>
          </div>
        </div>
      )}

      {topics.length > 0 && (
        <ul className="md-wiki-list" aria-label="专题列表">
          {topics.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                aria-pressed={topic?.id === item.id}
                className={topic?.id === item.id ? "is-active" : ""}
                onClick={() => void openTopic(item.id)}
              >
                <BookOpen aria-hidden="true" size={14} strokeWidth={1.8} />
                <span>{item.title}<small>{item.citations.length} 份依据{item.sourceAlerts.length > 0 ? ` · ${item.sourceAlerts.length} 处更正` : ""}</small></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {topics.length === 0 && !creating && (
        <p className="md-source-hint">暂无专题。新建后可查看概览、要点与原文依据，并引用到对话。</p>
      )}

      {topic && (
        <article className="md-wiki-topic" aria-label={`专题 ${topic.title}`}>
          <header className="md-wiki-topic-head">
            <h4>{topic.title}</h4>
            <div className="md-wiki-actions">
              <button type="button" disabled={busy !== ""} onClick={() => void refreshTopic()}>
                <RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />
                {busy === "refresh" ? "核对中…" : "核对来源"}
              </button>
              <button type="button" disabled={busy !== ""} onClick={citeTopic}>
                <Quote aria-hidden="true" size={13} strokeWidth={1.8} />引用 Wiki
              </button>
            </div>
          </header>

          {topic.sourceAlerts.length > 0 && (
            <div className="md-wiki-alerts" role="status" aria-label="来源更正提示">
              <strong><AlertTriangle aria-hidden="true" size={14} strokeWidth={1.8} />来源更正提醒</strong>
              <ul>
                {topic.sourceAlerts.map((alert) => (
                  <li key={alert.id}>
                    {alert.message}
                    <small>{shortDigest(alert.previousDigest)} → {shortDigest(alert.digest)}</small>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <section className="md-wiki-layer" aria-label="概览">
            <h4>概览</h4>
            <p>{topic.overview}</p>
          </section>
          <section className="md-wiki-layer" aria-label="要点">
            <h4>要点</h4>
            {topic.points.length > 0 ? (
              <ul className="md-wiki-points">
                {topic.points.map((point, index) => (
                  <li key={index}><Check aria-hidden="true" size={13} strokeWidth={1.9} /><span>{point}</span></li>
                ))}
              </ul>
            ) : (
              <p>暂无要点，关联可用依据后会自动整理。</p>
            )}
          </section>
          <section className="md-wiki-layer" aria-label="原文依据">
            <h4>原文依据</h4>
            {topic.citations.length > 0 ? (
              <ul className="md-wiki-citations">
                {topic.citations.map((citation) => (
                  <li key={`${citation.folderId}/${citation.relPath}`}>
                    <strong>{citation.name}</strong>
                    <small>
                      {citation.folderName ? `${citation.folderName} · ` : ""}
                      {citation.relPath} · SHA-256 {shortDigest(citation.digest)}
                      {citation.status === "offline" ? " · 暂离线，连接后恢复核对" : ""}
                    </small>
                    <p>{citation.status === "offline" ? "所在目录暂时离线，重新连接后会恢复核对。" : citation.excerpt || citation.note || "暂无文字摘录，可查看手写说明。"}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>暂无可用原文依据。</p>
            )}
            {topic.excludedCitations > 0 && (
              <p className="md-source-hint">部分依据不可用，已排除相关引文。</p>
            )}
            {(topic.offlineCitations ?? 0) > 0 && (
              <p className="md-source-hint">部分依据所在目录离线，重新连接后恢复核对。</p>
            )}
          </section>
          <section className="md-wiki-layer" aria-label="我的观点">
            <h4>
              我的观点
              <span className="md-wiki-protected">
                <ShieldCheck aria-hidden="true" size={12} strokeWidth={1.9} />作者保留
              </span>
            </h4>
            <p className="md-wiki-opinion">
              {topic.manualOpinion || "尚未写下我的观点。来源更新不会覆盖这里。"}
            </p>
            <button type="button" disabled={busy !== ""} onClick={() => setOpinionOpen(true)}>
              编辑我的观点
            </button>
          </section>
        </article>
      )}

      <MemoryModal
        open={opinionOpen}
        title={"编辑我的观点 · " + (topic?.title ?? "")}
        label="我的观点（受保护，自动核对不会改写）"
        placeholder="写下自己的判断或立场，来源更新时会原样保留。"
        initialValue={topic?.manualOpinion ?? ""}
        maxLength={2000}
        busy={busy === "opinion"}
        onSave={(value) => void saveOpinion(value)}
        onClose={() => setOpinionOpen(false)}
      />
    </section>
  );
}
