import { useEffect, useRef, useState } from "react";
import { ArrowUp, Plus, Search, Sparkles } from "lucide-react";
import { planProduction } from "../../shared/production-plan.ts";
import { useShellStore } from "../app-state.ts";
import { CurrentAccountBadge } from "../components/CurrentAccountBadge.tsx";
import { ComposerRefPicker } from "../panes/ComposerRefPicker.tsx";
import { call } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { examples, type StoryAttachment } from "./art.ts";

interface ConversationPaneProps {
  busy: string;
  error: string;
  message: string;
  attempt: string;
  goal: string;
  resumeGoal: string;
  hasWork: boolean;
  storyGoal: string;
  edit: boolean;
  initialized: boolean;
  attachment?: StoryAttachment;
  partnerName: string;
  finderButtonId: string;
  onChangeGoal(value: string): void;
  onSubmit(): void;
  onExample(n: number): void;
  onStop(): void;
  onClearAttachment(): void;
  onResume(): void;
  onDiscard(): void;
  onReturnFromError(): void;
  onOpenFinder(): void;
  onNewWork(): void;
}

interface LlmConfigView {
  configured: boolean;
  model: string;
}

const labels = ["三分构图", "留白构图", "雨天摄影"];

export function StudioConversationPane({
  busy,
  error,
  message,
  attempt,
  goal,
  resumeGoal,
  hasWork,
  storyGoal,
  edit,
  initialized,
  attachment,
  partnerName,
  finderButtonId,
  onChangeGoal,
  onSubmit,
  onExample,
  onStop,
  onClearAttachment,
  onResume,
  onDiscard,
  onReturnFromError,
  onOpenFinder,
  onNewWork,
}: ConversationPaneProps) {
  const composer = useRef<HTMLTextAreaElement>(null);
  const [modelLabel, setModelLabel] = useState("演示模式");
  const [pickerOpen, setPickerOpen] = useState(false);
  const accountKey = useCreatorAccountStore((state) => state.account?.currentId ?? "default");
  const previousAccount = useRef(accountKey);

  useEffect(() => {
    if (previousAccount.current === accountKey) return;
    previousAccount.current = accountKey;
    setPickerOpen(false);
  }, [accountKey]);

  useEffect(() => {
    let live = true;
    void call<LlmConfigView>("llm:get-config")
      .then((config) => {
        if (!live) return;
        setModelLabel(config.configured && config.model ? `模型 ${config.model}` : "演示模式");
      })
      .catch(() => {
        if (live) setModelLabel("演示模式");
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <aside className="studio-conversation" aria-label="创作对话">
      <div className="mate story-talk">
        <img
          className="story-pet"
          alt={partnerName}
          src={"./muse/skins/red-panda/" + (busy ? "thinking" : error ? "alert" : "idle") + ".webp"}
        />
        <div className="story-talk-copy">
          <h2>{partnerName}</h2>
        </div>
        <i className="online" aria-hidden="true" />
        <span className="fill" />
        <button
          id={finderButtonId}
          type="button"
          className="md-mate-button"
          title="查找 (⌘K)"
          aria-label="查找"
          aria-keyshortcuts="Meta+K Control+K"
          aria-haspopup="dialog"
          onClick={onOpenFinder}
        >
          <Search aria-hidden="true" size={17} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="md-mate-button"
          title="新创作"
          aria-label="新创作"
          disabled={!!busy}
          onClick={onNewWork}
        >
          <Plus aria-hidden="true" size={18} strokeWidth={1.8} />
        </button>
      </div>
      <CurrentAccountBadge />
      <div className="story-log">
        {(attempt || hasWork) && <p>{attempt || storyGoal}</p>}
        {busy && attempt && <small>{planProduction(attempt).steps.join(" → ")}</small>}
        <div role="status">{message}</div>
        {resumeGoal && !busy && !attachment && !edit && (
          <>
            <p>上次创作中断 · {resumeGoal.slice(0, 60)}</p>
            <button type="button" onClick={onResume}>
              继续创作（不再调用模型）
            </button>
            <button type="button" onClick={onDiscard}>
              放弃恢复
            </button>
          </>
        )}
        {error && attempt && (
          <button type="button" onClick={onReturnFromError}>
            查看上次创作
          </button>
        )}
      </div>
      {!busy && (
        <div className="story-examples">
          {labels.map((label, n) => (
            <button
              key={label}
              type="button"
              disabled={edit || !initialized || !!attachment}
              title={examples[n]}
              onClick={() => onExample(n)}
            >
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}
      {attachment && (
        <button type="button" className="story-attachment" disabled={!!busy} onClick={onClearAttachment}>
          {attachment.name} · 本次发送到模型 ×
        </button>
      )}
      <ComposerRefPicker open={pickerOpen} onClose={() => setPickerOpen(false)} />
      <form
        id="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <textarea
          ref={composer}
          disabled={!!busy || !initialized}
          maxLength={1500}
          aria-label="创作目标"
          placeholder={hasWork ? "告诉 " + partnerName + " 想怎样调整作品…" : "例如，给初学者做一篇讲清日食原理的小红书图文…"}
          value={goal}
          onChange={(event) => {
            const next = event.target.value;
            if (
              next.endsWith("@") &&
              (next.length === 1 || /\s/.test(next.charAt(next.length - 2))) &&
              !goal.endsWith("@")
            ) {
              onChangeGoal(next.slice(0, -1));
              setPickerOpen(true);
              return;
            }
            onChangeGoal(next);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="md-composer-row">
          <button
            type="button"
            className="md-ref-open"
            aria-label="引用资料"
            title="引用当前身份的资料 (@)"
            disabled={!!busy || !initialized || edit}
            onClick={() => setPickerOpen(true)}
          >
            <Plus aria-hidden="true" size={16} strokeWidth={1.9} />
          </button>
          <button
            type="button"
            className="choose-model story-model"
            data-model-indicator={modelLabel}
            title="当前模型，点击配置 API 与密钥"
            onClick={() => useShellStore.getState().openAccountsSection("ai")}
          >
            <Sparkles aria-hidden="true" size={13} strokeWidth={1.8} />
            {modelLabel}
          </button>
          <span className="fill" />
          {busy === "正在生成图文…" || busy.includes("双语") ? (
            <button type="button" className="md-send md-stop" onClick={onStop}>
              停止
            </button>
          ) : (
            <button type="submit" className="md-send" aria-label="生成图文" disabled={edit || !initialized || !!busy || !goal.trim()}>
              <ArrowUp aria-hidden="true" size={18} strokeWidth={1.8} />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
