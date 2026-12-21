import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Brain, Inbox, RefreshCw, UserRound, UsersRound, X } from "lucide-react";
import type { CreatorState } from "../../shared/creator-tools.ts";
import { CreatorAccountPanel } from "../components/accounts/CreatorAccountPanel.tsx";
import { ExtensionMemoryTab } from "../components/extensions/ExtensionMemoryTab.tsx";
import { invokeCreatorTools, type CreatorToolsOp } from "../components/extensions/creator-tools-api.ts";
import { call, errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";

type AvatarView = "profile" | "memory" | "inbox" | "identity";
interface PendingReminder {
  id: string;
  draftId: string;
  plannedAt?: string;
  status: string;
}

const VIEWS: ReadonlyArray<{ id: AvatarView; label: string; icon: typeof UserRound }> = [
  { id: "profile", label: "个人信息", icon: UserRound },
  { id: "memory", label: "它了解的我", icon: Brain },
  { id: "inbox", label: "待我处理", icon: Inbox },
  { id: "identity", label: "身份切换", icon: UsersRound },
];

export function StudioAvatarMenu({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const [view, setView] = useState<AvatarView>("profile");
  const [creator, setCreator] = useState<CreatorState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reminders, setReminders] = useState<PendingReminder[]>([]);
  const account = useCreatorAccountStore((state) => state.account);
  const accountName = account?.currentName ?? "默认账号";

  const loadCreator = useCallback(async () => {
    try {
      setCreator(await invokeCreatorTools({ op: "read" }));
      setError("");
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  const loadReminders = useCallback(async () => {
    try {
      const rows = await call<PendingReminder[]>("schedule:local", { op: "list" });
      setReminders(rows.filter((row) => row.status !== "completed"));
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void useCreatorAccountStore.getState().load();
    void loadCreator();
    void loadReminders();
  }, [open, loadCreator, loadReminders]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  async function runOp(payload: CreatorToolsOp): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError("");
    try {
      setCreator(await invokeCreatorTools(payload));
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function completeReminder(id: string) {
    try {
      await call("schedule:local", { op: "done", id });
      await loadReminders();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <>
      <button
        id="studio-avatar"
        type="button"
        className="md-avatar"
        aria-label="个人头像"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={"个人信息 · " + accountName}
        onClick={() => onOpenChange(!open)}
      >
        <span aria-hidden="true">{(accountName[0] ?? "我").toUpperCase()}</span>
      </button>
      {open && createPortal(
        <div
          className="md-avatar-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) onOpenChange(false);
          }}
        >
          <aside className="md-avatar-menu" role="dialog" aria-modal="true" aria-label="个人信息">
            <header className="md-avatar-head">
              <span className="md-avatar-dot" aria-hidden="true">{(accountName[0] ?? "我").toUpperCase()}</span>
              <div>
                <strong>{accountName}</strong>
                <small>当前创作身份 · 仅本机保存</small>
              </div>
              <button type="button" aria-label="关闭个人信息" onClick={() => onOpenChange(false)}>
                <X aria-hidden="true" size={16} strokeWidth={1.8} />
              </button>
            </header>
            <nav className="md-avatar-nav">
              {VIEWS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  onClick={() => setView(id)}
                >
                  <Icon aria-hidden="true" size={15} strokeWidth={1.8} />
                  {label}
                  {id === "inbox" && reminders.length > 0 ? <em>{reminders.length}</em> : null}
                </button>
              ))}
            </nav>
            {error && <p className="md-avatar-error" role="alert">{error}</p>}
            <div className="md-avatar-body">
              {view === "profile" && (
                <section className="md-avatar-section">
                  <h3>个人信息</h3>
                  <dl className="md-avatar-facts">
                    <dt>当前身份</dt>
                    <dd>{accountName}</dd>
                    <dt>空间</dt>
                    <dd>{account?.currentId ? "独立身份空间" : "默认本机空间"}</dd>
                    <dt>记忆</dt>
                    <dd>{creator ? creator.memories.length + " 条偏好与备注" : "正在读取…"}</dd>
                  </dl>
                  <p>修改记忆不会重写已保存作品；每个身份的偏好、作品与资料互不串用。</p>
                </section>
              )}
              {view === "memory" && (
                <section className="md-avatar-section">
                  <h3>它了解的我</h3>
                  {creator ? (
                    <ExtensionMemoryTab
                      accountName={accountName}
                      memoryEnabled={creator.memoryEnabled}
                      memories={creator.memories}
                      busy={busy}
                      onToggleMemory={async (enabled) => {
                        await runOp({ op: "settings", memoryEnabled: enabled });
                      }}
                      onRemember={(text, kind, id) =>
                        runOp({ op: "remember", text, kind, ...(id ? { id } : {}) })
                      }
                      onForget={async (id) => {
                        await runOp({ op: "forget", id });
                      }}
                    />
                  ) : (
                    <button type="button" onClick={() => void loadCreator()}>
                      <RefreshCw aria-hidden="true" size={13} strokeWidth={1.8} />
                      读取创作记忆
                    </button>
                  )}
                </section>
              )}
              {view === "inbox" && (
                <section className="md-avatar-section">
                  <h3>待我处理</h3>
                  {reminders.length === 0 ? (
                    <p>当前没有待我处理的事项。</p>
                  ) : (
                    <ul className="md-pending-list">
                      {reminders.map((row) => (
                        <li key={row.id}>
                          <div>
                            <strong>{row.draftId}</strong>
                            <small>{row.plannedAt ? new Date(row.plannedAt).toLocaleString("zh-CN") : "未设时间"}</small>
                          </div>
                          <button type="button" onClick={() => void completeReminder(row.id)}>标记完成</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {view === "identity" && (
                <section className="md-avatar-section">
                  <h3>身份切换</h3>
                  <CreatorAccountPanel />
                </section>
              )}
            </div>
          </aside>
        </div>,
        document.body,
      )}
    </>
  );
}
