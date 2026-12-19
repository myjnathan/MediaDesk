import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useShellStore } from "../../app-state.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { chatContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";
import { ChatMediaGallery } from "./ChatMediaGallery.tsx";
import { ChatMessageBody } from "./ChatMessageBody.tsx";
import { ChatComposerPill } from "./ChatComposerPill.tsx";

export function ChatPanel() {
  const activeTab = useShellStore((state) => state.activeTab);
  const messages = useWorkspaceStore((state) => state.messages);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const saveReplyAsDraft = useWorkshopStore((state) => state.saveReplyAsDraft);
  const saveReplyAsIdea = useWorkshopStore((state) => state.saveReplyAsIdea);
  const appendReplyToDraft = useWorkshopStore((state) => state.appendReplyToDraft);
  const pendingDiff = useWorkshopStore((state) => state.pendingDiff);
  const acceptedHunks = useWorkshopStore((state) => state.acceptedHunks);
  const acceptHunk = useWorkshopStore((state) => state.acceptHunk);
  const rejectHunk = useWorkshopStore((state) => state.rejectHunk);
  const applyPendingDiff = useWorkshopStore((state) => state.applyPendingDiff);
  const discardPendingDiff = useWorkshopStore((state) => state.discardPendingDiff);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);
  const streamingText = useWorkshopStore((state) => state.streamingText);
  const activeToolName = useWorkshopStore((state) => state.activeToolName);

  const logRef = useRef<HTMLDivElement | null>(null);
  const lastMessageCountRef = useRef(0);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const previousCount = lastMessageCountRef.current;
    lastMessageCountRef.current = messages.length;
    if (messages.length === 0) return;
    const latestMessage = messages[messages.length - 1];
    if (messages.length > previousCount && latestMessage.role === "assistant") {
      const assistants = log.querySelectorAll<HTMLElement>(
        ".chat-message.assistant:not(.chat-message-streaming)",
      );
      const latestAssistant = assistants[assistants.length - 1];
      if (latestAssistant) {
        const top =
          latestAssistant.getBoundingClientRect().top -
          log.getBoundingClientRect().top +
          log.scrollTop -
          8;
        log.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
        return;
      }
    }
    log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    if (log.scrollHeight - log.scrollTop - log.clientHeight <= 96) {
      log.scrollTo({ top: log.scrollHeight, behavior: "smooth" });
    }
  }, [streamingText, activeToolName, chatBusy]);

  const onLogScroll = () => {
    const log = logRef.current;
    if (!log) return;
    setShowScrollBottom(log.scrollHeight - log.scrollTop - log.clientHeight > 120);
  };

  const scrollToBottom = () => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  };

  const showDiff = activeTab === "workshop" && Boolean(pendingDiff && pendingDiff.hunks.length > 0);
  const deletedChars = pendingDiff
    ? pendingDiff.hunks.reduce((sum, hunk) => sum + hunk.oldLines.join("").length, 0)
    : 0;
  const baseLength = pendingDiff?.base.length ?? 0;
  const showShrinkWarning =
    showDiff &&
    baseLength > 0 &&
    deletedChars > baseLength * 0.5 &&
    (pendingDiff?.proposed.length ?? 0) < baseLength * 0.45;

  return (
    <section className="pane-section chat-panel" data-chat-panel>
      <div className="chat-header sr-only">
        <div className="chat-header-title">
          <h3>Muse</h3>
          <span className="chat-context-pill" id="chat-context">
            {chatContextLabel(activeTab === "workshop" ? selectedDraftId : null, editorTitle)}
          </span>
        </div>
      </div>

      <div id="chat-log" className="chat-log" ref={logRef} onScroll={onLogScroll}>
        {messages.length === 0 && !chatBusy ? (
          <div className="chat-empty-state">
            <p className="chat-empty-heading">欢迎使用 MediaDesk</p>
            <p className="chat-empty-sub">
              告诉 Muse 你想写什么，作品会出现在右侧。试试「帮我写一篇关于周末散步的小红书笔记」。
            </p>
          </div>
        ) : (
          <>
            {messages.map((message, index) => (
              <div
                key={`${index}-${message.role}`}
                className={`chat-message ${message.role}${
                  message.tone === "error" ? " chat-message-error" : ""
                }`}
                data-tone={message.tone}
                role={message.tone === "error" ? "alert" : undefined}
              >
                <ChatMessageBody
                  text={message.text}
                  reasoning={message.reasoning}
                  statusOnly={message.statusOnly}
                  isAssistant={message.role === "assistant"}
                  isError={message.tone === "error"}
                  onSaveAsDraft={(markdown) => void saveReplyAsDraft(markdown)}
                  onSaveAsIdea={(markdown) => void saveReplyAsIdea(markdown)}
                  onAppendToDraft={
                    activeTab === "workshop" && selectedDraftId
                      ? (markdown) => void appendReplyToDraft(markdown)
                      : undefined
                  }
                />
                {message.action ? (
                  <button
                    id="btn-chat-open-ai"
                    type="button"
                    className="chat-message-action"
                    onClick={() => useShellStore.getState().openAccountsSection("ai")}
                  >
                    {message.action.label}
                  </button>
                ) : null}
                {message.attachments?.length ? (
                  <ChatMediaGallery
                    attachments={message.attachments}
                    onOpenAiConfig={() => useShellStore.getState().openAccountsSection("ai")} />
                ) : null}
                {message.trace && message.trace.length > 0 ? (
                  <details className="chat-activity">
                    <summary>查看处理过程（{message.trace.length}）</summary>
                    <ul className="chat-trace" aria-label="工具调用">
                      {message.trace.map((tool) => (
                        <li
                          key={tool.toolCallId}
                          className={`chat-tool-chip${tool.status === "error" ? " is-error" : ""}`}
                          data-tool={tool.toolName}
                        >
                          <span className="chat-tool-name">{tool.toolName}</span>
                          <span className="chat-tool-summary" title={tool.summary}>
                            {tool.summary}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ))}
            {chatBusy ? (
              <div className="chat-message assistant chat-message-streaming" aria-live="polite">
                {activeToolName ? (
                  <div className="chat-live-tool">
                    <span className="chat-live-dot" aria-hidden="true" />
                    <span>正在处理…</span>
                  </div>
                ) : null}
                {streamingText.length > 0 ? (
                  <ChatMessageBody text={streamingText} isAssistant isStreaming />
                ) : !activeToolName ? (
                  <div className="chat-live-tool">
                    <span className="chat-live-dot" aria-hidden="true" />
                    <span>Muse 正在思考…</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>

      <StatusLine id="chat-status" className="status-line chat-status" />

      {showDiff && pendingDiff ? (
        <div id="chat-diff" className="chat-diff" aria-label="段落修改建议">
          <div className="chat-diff-head">
            <span className="chat-diff-title">修改建议 · {pendingDiff.hunks.length} 处</span>
            <button
              id="btn-discard-diff"
              type="button"
              className="btn small ghost"
              onClick={discardPendingDiff}
            >
              放弃
            </button>
          </div>
          {showShrinkWarning ? (
            <p className="chat-diff-warn" role="alert">
              注意：此修改删减篇幅较大，请逐条核对后再应用。
            </p>
          ) : null}
          <ul className="chat-diff-list">
            {pendingDiff.hunks.map((hunk) => {
              const accepted = Boolean(acceptedHunks[hunk.id]);
              return (
                <li
                  key={hunk.id}
                  className={`chat-diff-hunk${accepted ? " is-accepted" : " is-rejected"}`}
                  data-hunk-id={hunk.id}
                  data-accepted={accepted ? "true" : "false"}
                >
                  <div className="chat-diff-hunk-head">
                    <span className="chat-diff-position">第 {hunk.oldStart + 1} 段</span>
                    <span className="chat-diff-state">{accepted ? "将应用" : "已拒绝"}</span>
                    <span className="chat-diff-actions">
                      <button
                        id={`hunk-${hunk.id}-accept`}
                        type="button"
                        className="btn small"
                        aria-pressed={accepted}
                        onClick={() => acceptHunk(hunk.id)}
                      >
                        接受
                      </button>
                      <button
                        id={`hunk-${hunk.id}-reject`}
                        type="button"
                        className="btn small ghost"
                        aria-pressed={!accepted}
                        onClick={() => rejectHunk(hunk.id)}
                      >
                        拒绝
                      </button>
                    </span>
                  </div>
                  {hunk.oldLines.map((line, lineIndex) => (
                    <p key={`old-${lineIndex}`} className="chat-diff-old">
                      - {line}
                    </p>
                  ))}
                  {hunk.newLines.map((line, lineIndex) => (
                    <p key={`new-${lineIndex}`} className="chat-diff-new">
                      + {line}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
          <button
            id="btn-apply-diff"
            type="button"
            className="btn small primary"
            onClick={() => void applyPendingDiff()}
          >
            应用选中修改
          </button>
        </div>
      ) : null}

      {showScrollBottom ? (
        <button
          id="btn-chat-scroll-bottom"
          type="button"
          className="chat-scroll-bottom"
          title="回到最新消息"
          aria-label="回到最新消息"
          onClick={scrollToBottom}
        >
          <ChevronDown aria-hidden="true" size={16} strokeWidth={2} />
        </button>
      ) : null}

      <ChatComposerPill />
    </section>
  );
}
