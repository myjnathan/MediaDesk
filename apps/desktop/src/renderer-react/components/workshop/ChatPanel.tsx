import { useEffect, useRef, useState } from "react";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { chatContextLabel } from "../../domain/snapshot.ts";

export function ChatPanel() {
  const messages = useWorkspaceStore((state) => state.messages);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const submitChat = useWorkshopStore((state) => state.submitChat);
  const [value, setValue] = useState("");
  const logRef = useRef<HTMLDivElement | null>(null);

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

  return (
    <section className="pane-section chat-panel">
      <div className="section-head">
        <h3>对话改稿</h3>
        <p className="section-hint" id="chat-context">
          {chatContextLabel(selectedDraftId, editorTitle)}
        </p>
      </div>
      <div id="chat-log" className="chat-log" ref={logRef}>
        {messages.length === 0 ? (
          <div className="chat-message assistant chat-empty">
            <p className="chat-empty-title">欢迎使用 MediaDesk</p>
            <ul className="chat-empty-list">
              <li>在 STYLE.md 中定义写作风格，AI 会按此改写草稿。</li>
              <li>在工坊通过 MCP 导入 Notion / Google Docs 文档为草稿。</li>
              <li>后台子代理会持续执行任务，进度显示在今日页。</li>
            </ul>
          </div>
        ) : (
          messages.map((message, index) => (
            <div key={`${index}-${message.role}`} className={`chat-message ${message.role}`}>
              {message.text}
            </div>
          ))
        )}
      </div>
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
          className="text-area chat-input"
          rows={2}
          value={value}
          placeholder="输入改稿要求，回车发送；未选择草稿时走对话子代理。"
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
        <button id="btn-chat-send" type="submit" className="chat-send" aria-label="发送">
          ↑
        </button>
      </form>
    </section>
  );
}
