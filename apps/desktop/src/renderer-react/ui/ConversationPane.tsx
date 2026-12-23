import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, ChevronDown, ChevronRight, FileText, Plus, Search, Square, X } from "lucide-react";
import { useAppStore } from "../state/app-store.ts";
import { modelStatusText } from "../domain/model-status.ts";
import { cardDataUrl, renderCardSvg } from "./card-svg.ts";
import { useDshChat } from "../use-dsh-chat.ts";
import { DshConversationPane } from "./DshConversationPane.tsx";

export function ConversationPane() {
  const partnerName = useAppStore((state) => state.partnerName);
  const partnerSkin = useAppStore((state) => state.partnerSkin);
  const doc = useAppStore((state) => state.doc);
  const chatMessages = useAppStore((state) => state.chatMessages);
  const attachedRefs = useAppStore((state) => state.attachedRefs);
  const busy = useAppStore((state) => state.busy);
  const statusText = useAppStore((state) => state.statusText);
  const error = useAppStore((state) => state.error);
  const storyRetry = useAppStore((state) => state.storyRetry);
  const storyRetryConfirmed = useAppStore((state) => state.storyRetryConfirmed);
  const llmLabel = useAppStore((state) => state.llmLabel);
  const llmStatus = useAppStore((state) => state.llmStatus);
  const generateBilingual = useAppStore((state) => state.generateBilingual);
  const stopCurrentOperation = useAppStore((state) => state.stopCurrentOperation);
  const retryStoryGeneration = useAppStore((state) => state.retryStoryGeneration);
  const setStoryRetryConfirmed = useAppStore((state) => state.setStoryRetryConfirmed);
  const openBilingual = useAppStore((state) => state.openBilingual);
  const removeAttachedRef = useAppStore((state) => state.removeAttachedRef);
  const startNewChat = useAppStore((state) => state.startNewChat);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const setArea = useAppStore((state) => state.setArea);
  const [draft, setDraft] = useState("");
  const chatRef = useRef<HTMLDivElement>(null);
  const dshChat = useDshChat();

  useEffect(() => {
    const node = chatRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [chatMessages, statusText, storyRetry]);

  const skinState = busy ? "thinking" : error ? "alert" : "idle";

  if (dshChat.available) return <DshConversationPane chat={dshChat} />;

  function submit() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void generateBilingual(text);
  }

  return (
    <>
      <div className="mate">
        <img
          className="mate-avatar"
          src={`./muse/skins/${partnerSkin}/${skinState}.webp`}
          alt={partnerName}
        />
        <strong>{partnerName}</strong>
        <i className="online" aria-hidden="true" />
        <span className="fill" />
        <button type="button" className="md-icon-btn" title="全局搜索 · ⌘K / Ctrl K" aria-label="全局搜索" onClick={() => pushDrawer("finder")}>
          <Search size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
        <button type="button" className="md-icon-btn" title="新对话" aria-label="新对话" onClick={startNewChat}>
          <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
      <div className="chat" ref={chatRef}>
        {chatMessages.length === 0 && !busy ? (
          <div className="idle">
            <img src={`./muse/skins/${partnerSkin}/idle.webp`} alt="" aria-hidden="true" />
            <h2>今天想分享什么？</h2>
            <small>说出目标，我整理成可交付的作品。</small>
          </div>
        ) : null}
        {chatMessages.map((message) => (
          <div key={message.id} className={message.role === "user" ? "user" : "reply"}>
            {message.role === "assistant" && message.trace && message.trace.length > 0 ? (
              <details>
                <summary>
                  <Check size={16} aria-hidden="true" />
                  已完成 {message.trace.length} 步
                  <ChevronRight size={13} aria-hidden="true" />
                </summary>
                <div className="trace">{message.trace.join("\n")}</div>
              </details>
            ) : null}
            {message.role === "assistant" ? <p>{message.text}</p> : message.text}
            {message.workId ? (
              <button
                type="button"
                className="result"
                onClick={() => {
                  if (message.workId) void openBilingual(message.workId);
                }}
              >
                {doc?.id === message.workId && doc.xhs.cards[0] ? (
                  <img
                    className="result-cover"
                    src={cardDataUrl(renderCardSvg(doc.xhs.cards[0], 0, doc.xhs.cards.length))}
                    alt=""
                  />
                ) : (
                  <span className="result-cover" aria-hidden="true">
                    <FileText size={20} strokeWidth={1.6} />
                  </span>
                )}
                <span>
                  {message.workTitle || "双语作品"}
                  <small>双语作品 · 点击打开</small>
                </span>
                <span className="fill" />
                <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ))}
        {busy ? (
          <div className="reply" role="status">
            <p>{statusText || "正在处理…"}</p>
          </div>
        ) : null}
        {storyRetry && error === storyRetry.message && !busy ? (
          <div className="reply" role="group" aria-label="确认重试生成">
            <label className="task-check">
              <input
                type="checkbox"
                checked={storyRetryConfirmed}
                onChange={(event) => setStoryRetryConfirmed(event.target.checked)}
              />
              我已核对模型用量，允许重试原目标与所附资料
            </label>
            <div className="chips">
              <button
                type="button"
                className="soft"
                disabled={!storyRetryConfirmed}
                onClick={() => void retryStoryGeneration()}
              >
                确认重试
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <div className="composer">
        {attachedRefs.length > 0 ? (
          <div className="chips">
            {attachedRefs.map((ref) => (
              <button
                type="button"
                key={ref.id}
                className="md-ref-chip"
                title={`移除引用：${ref.label}`}
                aria-label={`移除引用：${ref.label}`}
                onClick={() => removeAttachedRef(ref.id)}
              >
                {ref.label}
                <X size={12} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}
        <form
          className="composer-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <textarea
            rows={2}
            value={draft}
            placeholder={`和 ${partnerName} 聊聊，描述想做的图文或短片…`}
            aria-label="对话输入"
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              }
            }}
          />
          <div className="composer-row">
            <button type="button" className="md-icon-btn" title="引用资料" aria-label="引用资料" onClick={() => setArea("sources")}>
              <Plus size={18} strokeWidth={1.8} aria-hidden="true" />
            </button>
            <button type="button" className="model" title="模型与 API" onClick={() => pushDrawer("api")}>
              {modelStatusText(llmStatus, llmLabel)}
              <ChevronDown size={13} aria-hidden="true" />
            </button>
            <span className="fill" />
            {busy ? (
              <button type="button" className="send stop" title="停止生成" aria-label="停止生成" onClick={() => void stopCurrentOperation()}>
                <Square size={17} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" className="send" title="发送" aria-label="发送" disabled={!draft.trim()}>
                <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
        </form>
      </div>
    </>
  );
}
