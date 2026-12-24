import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Search, Square } from "lucide-react";
import { useAppStore } from "../state/app-store.ts";
import { modelStatusText } from "../domain/model-status.ts";
import type { DshChatView } from "../use-dsh-chat.ts";
import { MarkdownMessage } from "./MarkdownMessage.tsx";
import "./dsh-message.css";

const CONFIRM_LABELS = {
  "delegate.pause": ["确认暂停后台委托", "确认暂停"],
  "delegate.resume": ["确认恢复后台委托", "确认恢复"],
  "delegate.revoke": ["确认撤销后台委托", "确认撤销"],
  "task.cancel": ["确认取消任务排期", "确认取消"],
  "work.reorder": ["确认重排作品卡片", "确认重排"],
  "delegate.create": ["确认创建后台委托", "确认创建"],
  "work.approve": ["确认批准作品版本", "确认批准"],
  "work.edit": ["确认修改作品", "确认修改"],
} as const;

/** MediaDesk's own left pane for ordinary official Harness conversation. */
export function DshConversationPane({ chat }: { chat: DshChatView }) {
  const partnerName = useAppStore((state) => state.partnerName);
  const partnerSkin = useAppStore((state) => state.partnerSkin);
  const llmLabel = useAppStore((state) => state.llmLabel);
  const llmStatus = useAppStore((state) => state.llmStatus);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const [draft, setDraft] = useState("");
  const chatRef = useRef<HTMLDivElement>(null);
  const snapshot = chat.snapshot;
  const running = chat.sending || snapshot?.phase === "running" || snapshot?.phase === "starting";
  const messages = snapshot?.messages ?? [];
  const confirmation = snapshot?.confirmation ?? null;
  const confirmLabel = confirmation ? CONFIRM_LABELS[confirmation.kind] : null;
  const error = chat.error || snapshot?.error || "";
  const skinState = running ? "thinking" : error || snapshot?.phase === "failed" ? "alert" : "idle";

  useEffect(() => {
    const node = chatRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, snapshot?.phase, snapshot?.activity]);

  function submit() {
    const text = draft.trim();
    if (!text || running) return;
    setDraft("");
    void chat.send(text).then((accepted) => {
      if (!accepted) setDraft((current) => current || text);
    });
  }

  return (
    <>
      <div className="mate">
        <img className="mate-avatar" src={`./muse/skins/${partnerSkin}/${skinState}.webp`} alt={partnerName} />
        <strong>{partnerName}</strong>
        <i className="online" aria-hidden="true" />
        <span className="fill" />
        <button type="button" className="md-icon-btn" title="全局搜索 · ⌘K / Ctrl K" aria-label="全局搜索" onClick={() => pushDrawer("finder")}>
          <Search size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <div className="chat" ref={chatRef} data-dsh-chat="ordinary">
        {messages.length === 0 && !running && !error ? (
          <div className="idle">
            <img src={`./muse/skins/${partnerSkin}/idle.webp`} alt="" aria-hidden="true" />
            <h2>今天想聊些什么？</h2>
            <small>普通对话由 DeepSeek Harness 直接回答。</small>
          </div>
        ) : null}
        {messages.map((message) => message.role === "tool" ? (
          <div key={message.id} className="dsh-tool-row" data-status={message.status ?? "completed"} data-tool={message.name}>
            <div className="dsh-tool-head"><span>工具 · {message.name}</span><small>{message.status === "running" ? "执行中…" : message.status === "failed" ? "未完成" : "已完成"}</small></div>
            {message.status === "failed" ? <p role="alert">{message.text}</p> : null}
            {message.status === "completed" && message.text !== "已完成" ? <p className="dsh-tool-summary">{message.text}</p> : null}
            {message.artifact ? <figure className="dsh-artifact">
              <figcaption><span>{message.artifact.title}</span><small>本机代码绘图 · {message.artifact.width}×{message.artifact.height} PNG</small></figcaption>
              <img src={message.artifact.dataUrl} alt={message.artifact.title} />
            </figure> : null}
          </div>
        ) : (
          <div key={message.id} className={message.role === "user" ? "user" : "reply"}>
            {message.role === "assistant" ? <MarkdownMessage text={message.text} /> : message.text}
          </div>
        ))}
        {running ? (
          <div className="reply" role="status">
            <p>{snapshot?.activity || "正在理解并组织回复…"}</p>
          </div>
        ) : null}
        {confirmation && confirmLabel ? (
          <section className="dsh-confirm" aria-label="需要你的确认">
            <strong>{confirmation.title}</strong>
            <p>{confirmation.summary}</p>
            <small>模型只提出了申请，点击前没有更改任何内容。</small>
            <div className="dsh-confirm-actions">
              <button type="button" disabled={chat.confirming} onClick={() => { void chat.dismiss(confirmation.actionId); }}>取消</button>
              <button type="button" className="confirm-write" aria-label={confirmLabel[0]} disabled={chat.confirming} onClick={() => { void chat.confirm(confirmation.actionId); }}>
                {chat.confirming ? "正在确认…" : confirmLabel[1]}
              </button>
            </div>
          </section>
        ) : null}
        {chat.notice ? <div className="dsh-receipt" role="status">{chat.notice}</div> : null}
        {error && !running ? (
          <div className="reply" role="alert">
            <p>{error}</p>
          </div>
        ) : null}
      </div>
      <div className="composer">
        <form className="composer-form" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <textarea
            rows={2}
            value={draft}
            placeholder={`和 ${partnerName} 聊聊…`}
            aria-label="对话输入"
            disabled={running}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <div className="composer-row">
            <button type="button" className="model" title="模型与 API" onClick={() => pushDrawer("api")}>
              {modelStatusText(llmStatus, llmLabel)}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            <span className="fill" />
            {running ? (
              <button type="button" className="send" title="停止当前回复" aria-label="停止当前回复" disabled={chat.cancelling} onClick={() => { void chat.cancel(); }}>
                <Square size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" className="send" title="发送" aria-label="发送" disabled={!draft.trim() || !chat.available}>
                <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}
