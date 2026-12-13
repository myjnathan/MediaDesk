import { useEffect, useRef, useState } from "react";
import { ArrowUp, RotateCcw, Square } from "lucide-react";
import { useShellStore, type TabId } from "../../app-state.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { chatContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";

const CONTEXT_PROMPTS: Record<TabId, readonly string[]> = {
  today: ["挑爆款选题", "整理灵感", "今日计划"],
  workshop: ["润色开头", "改更口语", "提炼标题"],
  schedule: ["规划本周排期", "推荐发布时段"],
  accounts: ["优化写作风格", "检查模型配置"],
};

export function ChatPanel() {
  const activeTab = useShellStore((state) => state.activeTab);
  const messages = useWorkspaceStore((state) => state.messages);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const submitChat = useWorkshopStore((state) => state.submitChat);
  const pendingDiff = useWorkshopStore((state) => state.pendingDiff);
  const acceptedHunks = useWorkshopStore((state) => state.acceptedHunks);
  const acceptHunk = useWorkshopStore((state) => state.acceptHunk);
  const rejectHunk = useWorkshopStore((state) => state.rejectHunk);
  const applyPendingDiff = useWorkshopStore((state) => state.applyPendingDiff);
  const discardPendingDiff = useWorkshopStore((state) => state.discardPendingDiff);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);
  const stopChat = useWorkshopStore((state) => state.stopChat);
  const resetChat = useWorkshopStore((state) => state.resetChat);
  const [value, setValue] = useState("");
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages.length]);

  const submit = () => {
    const text = value.trim();
    if (text.length === 0) return;
    setValue("");
    void submitChat(text);
  };

  const usePrompt = (prompt: string) => {
    setValue(prompt);
    inputRef.current?.focus();
  };

  const quickPrompts = CONTEXT_PROMPTS[activeTab];

  return (
    <section className="pane-section chat-panel" data-chat-panel>
      <div className="chat-header">
        <div className="chat-header-title">
          <h3>Pi 助手</h3>
          <span className="chat-context-pill" id="chat-context">
            {chatContextLabel(selectedDraftId, editorTitle)}
          </span>
        </div>
        <div className="chat-toolbar">
          <button
            id="btn-chat-reset"
            type="button"
            className="chat-header-action"
            title="新会话"
            onClick={() => void resetChat()}
          >
            <RotateCcw aria-hidden="true" size={12} strokeWidth={1.8} />
            <span>新会话</span>
          </button>
          <button
            id="btn-chat-stop"
            type="button"
            className="chat-header-action"
            title={chatBusy ? "停止中…" : "停止生成"}
            onClick={() => void stopChat()}
            disabled={!chatBusy}
          >
            <Square aria-hidden="true" size={11} strokeWidth={1.8} />
            <span>{chatBusy ? "停止中…" : "停止"}</span>
          </button>
        </div>
      </div>

      <div id="chat-log" className="chat-log" ref={logRef}>
        {messages.length === 0 ? (
          <div className="chat-empty-state">
            <p className="chat-empty-heading">欢迎使用 MediaDesk</p>
            <p className="chat-empty-sub">
              选中草稿可直接生成段落修改建议，随时也能帮你挑选题、列大纲、排档期。
            </p>
          </div>
        ) : (
          messages.map((message, index) => (
            <div
              key={`${index}-${message.role}`}
              className={`chat-message ${message.role}${
                message.tone === "error" ? " chat-message-error" : ""
              }`}
              data-tone={message.tone}
              role={message.tone === "error" ? "alert" : undefined}
            >
              {message.text}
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
          ))
        )}
      </div>

      <StatusLine id="chat-status" className="status-line chat-status" />

      {pendingDiff && pendingDiff.hunks.length > 0 ? (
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
          placeholder="给 Pi 助手发消息，回车发送…"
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
          <div className="chat-quick-prompts" aria-label="快捷指令">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="chat-quick-prompt"
                onClick={() => usePrompt(prompt)}
              >
                {prompt}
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
