import { useEffect, useRef, useState } from "react";
import { ArrowUp, Maximize2, Minimize2, PictureInPicture2, PanelLeft, PanelRight, RotateCcw, Square } from "lucide-react";
import { getPlaybooksForTab } from "../../../../../../packages/core/src/agent/playbooks.ts";
import { useShellStore } from "../../app-state.ts";
import { useLayoutStore } from "../../stores/layout-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { chatContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";
import { ChatMediaGallery } from "./ChatMediaGallery.tsx";
import { ChatMessageBody } from "./ChatMessageBody.tsx";

export function ChatPanel() {
  const activeTab = useShellStore((state) => state.activeTab);
  const messages = useWorkspaceStore((state) => state.messages);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const submitChat = useWorkshopStore((state) => state.submitChat);
  const saveReplyAsDraft = useWorkshopStore((state) => state.saveReplyAsDraft);
  const saveReplyAsIdea = useWorkshopStore((state) => state.saveReplyAsIdea);
  const appendReplyToDraft = useWorkshopStore((state) => state.appendReplyToDraft);
  const runPlaybook = useWorkshopStore((state) => state.runPlaybook);
  const pendingDiff = useWorkshopStore((state) => state.pendingDiff);
  const acceptedHunks = useWorkshopStore((state) => state.acceptedHunks);
  const acceptHunk = useWorkshopStore((state) => state.acceptHunk);
  const rejectHunk = useWorkshopStore((state) => state.rejectHunk);
  const applyPendingDiff = useWorkshopStore((state) => state.applyPendingDiff);
  const discardPendingDiff = useWorkshopStore((state) => state.discardPendingDiff);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);
  const streamingText = useWorkshopStore((state) => state.streamingText);
  const activeToolName = useWorkshopStore((state) => state.activeToolName);
  const stopChat = useWorkshopStore((state) => state.stopChat);
  const resetChat = useWorkshopStore((state) => state.resetChat);

  const sidebarMode = useLayoutStore((state) => state.sidebarMode);
  const sidebarWidth = useLayoutStore((state) => state.sidebarWidth);
  const toggleSidebarWide = useLayoutStore((state) => state.toggleSidebarWide);
  const toggleSidebarSide = useLayoutStore((state) => state.toggleSidebarSide);
  const toggleSidebarFloat = useLayoutStore((state) => state.toggleSidebarFloat);

  const [value, setValue] = useState("");
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastMessageCountRef = useRef(0);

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

  const submit = () => {
    const text = value.trim();
    if (text.length === 0) return;
    setValue("");
    void submitChat(text);
  };

  const playbooks = getPlaybooksForTab(activeTab);
  const isWide = sidebarWidth >= 430;
  const isFloating = sidebarMode === "floating";
  const isDockRight = sidebarMode === "dock-right";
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
      <div className="chat-header">
        <div className="chat-header-title">
          <h3>Pi 助手</h3>
          <span className="chat-context-pill" id="chat-context">
            {chatContextLabel(activeTab === "workshop" ? selectedDraftId : null, editorTitle)}
          </span>
        </div>
        <div className="chat-toolbar">
          {!isFloating ? (
            <button
              id="btn-sidebar-widen"
              type="button"
              className="chat-header-action"
              title={isWide ? "恢复标准宽度" : "展开更宽对话区"}
              aria-label={isWide ? "恢复标准宽度" : "展开更宽对话区"}
              onClick={toggleSidebarWide}
            >
              {isWide ? (
                <Minimize2 aria-hidden="true" size={12} strokeWidth={1.8} />
              ) : (
                <Maximize2 aria-hidden="true" size={12} strokeWidth={1.8} />
              )}
            </button>
          ) : null}
          {!isFloating ? (
            <button
              id="btn-sidebar-side"
              type="button"
              className="chat-header-action"
              title={isDockRight ? "停靠左侧" : "停靠右侧（可向左拉宽）"}
              aria-label={isDockRight ? "停靠左侧" : "停靠右侧"}
              aria-pressed={isDockRight}
              onClick={toggleSidebarSide}
            >
              {isDockRight ? (
                <PanelLeft aria-hidden="true" size={12} strokeWidth={1.8} />
              ) : (
                <PanelRight aria-hidden="true" size={12} strokeWidth={1.8} />
              )}
            </button>
          ) : null}
          <button
            id="btn-sidebar-float"
            type="button"
            className="chat-header-action"
            title={isFloating ? "停靠到左侧" : "切换为自由浮窗（可任意拖动位置与大小）"}
            aria-label={isFloating ? "停靠到左侧" : "切换自由浮窗"}
            aria-pressed={isFloating}
            onClick={toggleSidebarFloat}
          >
            {isFloating ? (
              <PanelLeft aria-hidden="true" size={12} strokeWidth={1.8} />
            ) : (
              <PictureInPicture2 aria-hidden="true" size={12} strokeWidth={1.8} />
            )}
          </button>
          <button
            id="btn-chat-reset"
            type="button"
            className="chat-header-action"
            title="新会话"
            aria-label="新会话"
            onClick={() => void resetChat()}
          >
            <RotateCcw aria-hidden="true" size={12} strokeWidth={1.8} />
          </button>
          <button
            id="btn-chat-stop"
            type="button"
            className="chat-header-action"
            title={chatBusy ? "停止中…" : "停止生成"}
            aria-label={chatBusy ? "停止中…" : "停止生成"}
            onClick={() => void stopChat()}
            disabled={!chatBusy}
          >
            <Square aria-hidden="true" size={11} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div id="chat-log" className="chat-log" ref={logRef}>
        {messages.length === 0 && !chatBusy ? (
          <div className="chat-empty-state">
            <p className="chat-empty-heading">欢迎使用 MediaDesk</p>
            <p className="chat-empty-sub">
              向右拖动右侧边线可扩展阅读区；支持直接调用内置 CLI 管理草稿、灵感、排期与模型配置。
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
                ) : null}
              </div>
            ))}
            {chatBusy ? (
              <div className="chat-message assistant chat-message-streaming" aria-live="polite">
                {activeToolName ? (
                  <div className="chat-live-tool">
                    <span className="chat-live-dot" aria-hidden="true" />
                    <span>正在执行 {activeToolName}…</span>
                  </div>
                ) : null}
                {streamingText.length > 0 ? (
                  <ChatMessageBody text={streamingText} isAssistant isStreaming />
                ) : !activeToolName ? (
                  <div className="chat-live-tool">
                    <span className="chat-live-dot" aria-hidden="true" />
                    <span>Pi 助手正在思考…</span>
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

      <form
        id="chat-form"
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          id="chat-input"
          ref={inputRef}
          className="text-area chat-input"
          rows={2}
          value={value}
          placeholder="给 Pi 助手发消息，或输入 /cli status …"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            } else if (event.key === "Escape") {
              setValue("");
              event.currentTarget.blur();
            }
          }}
        />
        <div className="chat-composer-bar">
          <div className="chat-quick-prompts" aria-label="任务快捷指令">
            {playbooks.map((playbook) => (
              <button
                key={playbook.id}
                type="button"
                className="chat-quick-prompt"
                title={playbook.displayPrompt}
                disabled={chatBusy}
                onClick={() => void runPlaybook(playbook.id)}
              >
                {playbook.label}
              </button>
            ))}
          </div>
          <button id="btn-chat-send" type="submit" className="chat-send" aria-label="发送">
            <ArrowUp aria-hidden="true" size={14} strokeWidth={2.2} />
          </button>
        </div>
      </form>
    </section>
  );
}
