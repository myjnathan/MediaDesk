// Floating bottom pill composer shared by the persistent sidebar chat: a single
// auto-growing row with a '+' playbook popover and a solid circular send button.

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plus } from "lucide-react";
import { getPlaybooksForTab } from "../../../../../../packages/core/src/agent/playbooks.ts";
import { useShellStore } from "../../app-state.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";

const MAX_INPUT_HEIGHT = 112;

export function ChatComposerPill() {
  const activeTab = useShellStore((state) => state.activeTab);
  const submitChat = useWorkshopStore((state) => state.submitChat);
  const runPlaybook = useWorkshopStore((state) => state.runPlaybook);
  const chatBusy = useWorkshopStore((state) => state.chatBusy);

  const [value, setValue] = useState("");
  const [playbooksOpen, setPlaybooksOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const pillRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
  }, [value]);

  useEffect(() => {
    if (!playbooksOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const pill = pillRef.current;
      if (pill && event.target instanceof Node && pill.contains(event.target)) return;
      setPlaybooksOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlaybooksOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [playbooksOpen]);

  const playbooks = getPlaybooksForTab(activeTab);

  const submit = () => {
    const text = value.trim();
    if (chatBusy || text.length === 0) return;
    setValue("");
    void submitChat(text);
  };

  return (
    <form
      id="chat-form"
      ref={pillRef}
      className="chat-form chat-composer-pill"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {playbooksOpen && playbooks.length > 0 ? (
        <div className="chat-playbooks-popover" role="menu" aria-label="任务快捷指令">
          <button type="button" className="chat-quick-prompt" disabled={chatBusy}
            onClick={() => {
              setPlaybooksOpen(false);
              setValue(current => "/search " + current.replace(/^\/search\s*/, ""));
              inputRef.current?.focus();
            }}>搜索公开资料</button>
          {playbooks.map((playbook) => (
            <button
              key={playbook.id}
              type="button"
              className="chat-quick-prompt"
              title={playbook.displayPrompt}
              disabled={chatBusy}
              onClick={() => {
                setPlaybooksOpen(false);
                void runPlaybook(playbook.id);
              }}
            >
              {playbook.label}
            </button>
          ))}
        </div>
      ) : null}
      <button
        id="btn-chat-playbooks-toggle"
        type="button"
        className="chat-composer-plus"
        title="快捷指令"
        aria-label="展开快捷指令"
        aria-expanded={playbooksOpen}
        aria-haspopup="menu"
        onClick={() => setPlaybooksOpen((open) => !open)}
      >
        <Plus aria-hidden="true" size={15} strokeWidth={2} />
      </button>
      <textarea
        id="chat-input"
        ref={inputRef}
        className="text-area chat-input"
        rows={1}
        value={value}
        placeholder="和 Muse 聊聊…"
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
      <button id="btn-chat-send" type="submit" className="chat-send" aria-label="发送" disabled={chatBusy || !value.trim()}>
        <ArrowUp aria-hidden="true" size={15} strokeWidth={2.2} />
      </button>
    </form>
  );
}
