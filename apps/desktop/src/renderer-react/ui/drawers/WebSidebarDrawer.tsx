import { useEffect, useRef, useState } from "react";
import { Globe, Link2, RefreshCw } from "lucide-react";
import { call, errorText } from "../../ipc.ts";
import { useAppStore } from "../../state/app-store.ts";
import { Dialog } from "../Dialog.tsx";

export function WebSidebarDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const addAttachedRef = useAppStore((state) => state.addAttachedRef);
  const showToast = useAppStore((state) => state.showToast);

  const [url, setUrl] = useState("");
  const [localText, setLocalText] = useState("");
  const [pageId, setPageId] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [article, setArticle] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const frameRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLTextAreaElement>(null);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      const id = idRef.current;
      if (!id) return;
      idRef.current = null;
      void call("web:side", { id, op: "close" }).catch((err) => {
        console.warn("关闭网页侧栏失败", err);
      });
    };
  }, []);

  useEffect(() => {
    if (!pageId) return;
    function syncBounds() {
      const node = frameRef.current;
      const id = pageId;
      if (!node || !id) return;
      const rect = node.getBoundingClientRect();
      void call("web:side", {
        id,
        op: "bounds",
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      }).catch((err) => {
        console.warn("更新网页侧栏区域失败", err);
      });
    }
    syncBounds();
    const timer = setInterval(syncBounds, 400);
    window.addEventListener("resize", syncBounds);
    return () => {
      clearInterval(timer);
      window.removeEventListener("resize", syncBounds);
    };
  }, [pageId]);

  async function closeCurrent() {
    const id = pageId ?? idRef.current;
    if (id) {
      idRef.current = null;
      setPageId(null);
      setOrigin("");
      setArticle("");
      setStatus("");
      try {
        await call("web:side", { id, op: "close" });
      } catch (err) {
        console.warn("关闭网页侧栏失败", err);
      }
    }
  }

  async function openPage(kind: "url" | "text") {
    if (busy) return;
    if (kind === "url" && !/^https:\/\//i.test(url.trim())) {
      setError("请输入 HTTPS 网页地址。");
      return;
    }
    if (kind === "text" && !localText.trim()) {
      setError("请粘贴要阅读的文字。");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    const id = `sidebar-${Date.now()}`;
    try {
      await closeCurrent();
      const landed = await call<string>(
        "web:side",
        kind === "url" ? { id, op: "open", url: url.trim() } : { id, op: "open", text: localText },
      );
      idRef.current = id;
      setPageId(id);
      setOrigin(landed);
      showToast("已在受控网页视图中打开。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function readArticle() {
    if (!pageId || busy) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const text = await call<string>("web:side", { id: pageId, op: "read" });
      setArticle(text);
      setStatus("已读取当前页正文摘录，可在下方选中 1 至 1200 字连续原文后引用。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      setStatus(message);
    } finally {
      setBusy(false);
    }
  }

  async function citeSelection() {
    if (!pageId || busy) return;
    const field = articleRef.current;
    const selection = field ? field.value.slice(field.selectionStart, field.selectionEnd) : "";
    if (!selection.trim()) {
      setStatus("请先在正文摘录中选中 1 至 1200 字的连续原文。");
      return;
    }
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const citation = await call<string>("web:side", { id: pageId, op: "cite", selection });
      addAttachedRef({
        id: `web:${Date.now()}`,
        label: `网页引用 · ${(origin || "本地阅读").slice(0, 40)}`,
        text: `${citation}\n选段原文：${selection}`,
        source: `网页引用 · ${origin || "本地阅读"}`,
      });
      setStatus("已仅将选中段落加入对话引用，未上传整页。");
      showToast("已将所选段落引用到对话。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      setStatus(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title="网页侧栏 · 选段引用" side onClose={() => void (async () => { await closeCurrent(); setDrawer(null); })()}>
      <p className="muted-note">
        仅把选中的正文段落加入本次引用，浏览不会自动上传整页。原页变化时保留保存快照。
      </p>
      {error ? <p role="alert" className="md-error">{error}</p> : null}
      <div className="web-side-host">
        <label className="field">
          HTTPS 网页地址
          <input
            value={url}
            maxLength={1000}
            placeholder="https://example.com/article"
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <div className="inline-form">
          <button
            type="button"
            className="primary"
            disabled={busy || !url.trim()}
            onClick={() => void openPage("url")}
          >
            <Link2 size={14} aria-hidden="true" />
            打开网页
          </button>
        </div>
        <label className="field">
          或粘贴文字（本地阅读，不联网）
          <textarea
            className="text-area"
            rows={4}
            value={localText}
            onChange={(event) => setLocalText(event.target.value)}
            placeholder="粘贴需要阅读与引用选段的文字"
          />
        </label>
        <div className="inline-form">
          <button
            type="button"
            className="soft"
            disabled={busy || !localText.trim()}
            onClick={() => void openPage("text")}
          >
            <Globe size={14} aria-hidden="true" />
            本地阅读
          </button>
        </div>
        <div className="web-frame" ref={frameRef} aria-hidden={!pageId}>
          {!pageId ? <p className="muted-note" style={{ padding: 12 }}>尚未打开网页或本地文本。</p> : null}
        </div>
        {pageId ? (
          <>
            <p className="muted-note small">当前页面：{origin || "已打开"}</p>
            <div className="inline-form">
              <button type="button" className="soft" disabled={busy} onClick={() => void readArticle()}>
                <RefreshCw size={13} aria-hidden="true" />
                读取正文摘录
              </button>
              <button type="button" className="soft" disabled={busy} onClick={() => void closeCurrent()}>
                关闭当前页面
              </button>
            </div>
          </>
        ) : null}
        {article ? (
          <>
            <h3>正文摘录（选中要引用的连续原文）</h3>
            <textarea
              ref={articleRef}
              className="web-article"
              readOnly
              value={article}
              aria-label="正文摘录"
            />
            <div className="inline-form">
              <button type="button" className="primary" disabled={busy} onClick={() => void citeSelection()}>
                仅引用选中段
              </button>
            </div>
          </>
        ) : null}
        {status ? <p role="status" className="muted-note small">{status}</p> : null}
      </div>
      <div className="detail-footer">
        <span className="fill" />
        <button
          type="button"
          className="soft"
          onClick={() => void (async () => { await closeCurrent(); setDrawer(null); })()}
        >
          关闭
        </button>
      </div>
    </Dialog>
  );
}
