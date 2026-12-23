import { useEffect, useState } from "react";
import type { BilingualEditionName } from "../../../shared/bilingual.ts";
import type { CreatorState } from "../../../shared/creator-tools.ts";
import { call, errorText } from "../../ipc.ts";
import { formatPlanTime, isCompletableSchedule, type ScheduleRow } from "../../domain/tasks.ts";
import { switchCreatorAccount } from "../../state/app-actions.ts";
import { useAppStore } from "../../state/app-store.ts";
import { identityStatusText } from "../../domain/model-status.ts";
import { Dialog } from "../Dialog.tsx";

interface PendingApproval {
  workId: string;
  title: string;
  label: string;
  edition: BilingualEditionName;
}

function collectPending(works: ReturnType<typeof useAppStore.getState>["bilingualList"]): PendingApproval[] {
  const pending: PendingApproval[] = [];
  for (const item of works) {
    const title = item.xhs.title || "双语作品";
    if (item.xhs.approval !== "approved") {
      pending.push({
        workId: item.id,
        title: `${title} · 小红书中文 v${item.xhs.revision}`,
        label: "小红书中文版",
        edition: "xhs",
      });
    }
    if (item.x.approval !== "approved") {
      pending.push({
        workId: item.id,
        title: `${title} · X 英文 v${item.x.revision}`,
        label: "X 英文版",
        edition: "x",
      });
    }
  }
  return pending;
}

export function AvatarDrawer() {
  const setDrawer = useAppStore((state) => state.setDrawer);
  const account = useAppStore((state) => state.account);
  const bilingualList = useAppStore((state) => state.bilingualList);
  const refreshBilingualList = useAppStore((state) => state.refreshBilingualList);
  const refreshAccount = useAppStore((state) => state.refreshAccount);
  const setActiveWorkId = useAppStore((state) => state.setActiveWorkId);
  const setActiveWorkEdition = useAppStore((state) => state.setActiveWorkEdition);
  const pushDrawer = useAppStore((state) => state.pushDrawer);
  const showToast = useAppStore((state) => state.showToast);
  const llmActiveId = useAppStore((state) => state.llmActiveId);
  const llmStatus = useAppStore((state) => state.llmStatus);
  const accountKey = account?.currentId ?? "default";

  const [memories, setMemories] = useState<CreatorState["memories"]>([]);
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [newMemory, setNewMemory] = useState("");
  const [newName, setNewName] = useState("");
  const [reminders, setReminders] = useState<ScheduleRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [tools, rows] = await Promise.all([
          call<CreatorState>("creator:tools", { op: "read" }),
          call<ScheduleRow[]>("schedule:local", { op: "list" }),
        ]);
        if (!live) return;
        setMemories(tools.memories);
        setMemoryEnabled(tools.memoryEnabled);
        setReminders(Array.isArray(rows) ? rows : []);
      } catch (err) {
        if (live) setError(errorText(err));
      }
    })();
    void refreshAccount();
    void refreshBilingualList();
    return () => {
      live = false;
    };
  }, [accountKey]);

  async function runMemory(action: Record<string, unknown>, doneMessage: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const next = await call<CreatorState>("creator:tools", action);
      setMemories(next.memories);
      setMemoryEnabled(next.memoryEnabled);
      showToast(doneMessage);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function addMemory() {
    const text = newMemory.trim();
    if (!text) {
      setError("请填写要记住的内容。");
      return;
    }
    await runMemory({ op: "remember", text }, "已记住到当前创作身份。");
    setNewMemory("");
  }

  async function toggleMemory(enabled: boolean) {
    await runMemory({ op: "settings", memoryEnabled: enabled }, enabled ? "已开启记忆引用。" : "已关闭记忆引用。");
  }

  async function changeIdentity(action: { op: "select"; id: string | null } | { op: "create"; name: string }) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await switchCreatorAccount(action);
      setNewMemory("");
      setNewName("");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function completeReminder(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const rows = await call<ScheduleRow[]>("schedule:local", { op: "done", id });
      setReminders(Array.isArray(rows) ? rows : []);
      showToast("已标记本地提醒为完成。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  function openWorkDetail(workId: string, edition: BilingualEditionName) {
    setActiveWorkId(`bilingual:${workId}`);
    setActiveWorkEdition(edition);
    pushDrawer("workDetail");
  }

  const pendingApprovals = collectPending(bilingualList);
  const openReminders = reminders.filter((row) => row.status !== "completed");
  const currentName = account?.currentName ?? "默认账号";

  return (
    <Dialog title="个人信息 · 它了解的我 · 待我处理" side onClose={() => setDrawer(null)}>
      <div className="list-row">
        <span className="md-avatar" aria-hidden="true">{currentName.slice(0, 1)}</span>
        <span className="grow">
          <b>{currentName}</b>
          <small>{identityStatusText(llmStatus, llmActiveId)}</small>
        </span>
      </div>
      {error ? <p role="alert" className="md-error">{error}</p> : null}

      <h3>它了解的我</h3>
      <label className="task-check">
        <input
          type="checkbox"
          checked={memoryEnabled}
          disabled={busy}
          onChange={(event) => void toggleMemory(event.target.checked)}
        />
        新任务自动参考当前身份的记忆
      </label>
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void addMemory();
        }}
      >
        <input
          className="text-input"
          value={newMemory}
          maxLength={500}
          placeholder="例如：喜欢短句开头，不要标题党"
          aria-label="新增记忆"
          onChange={(event) => setNewMemory(event.target.value)}
        />
        <button type="submit" className="soft" disabled={busy || !newMemory.trim()}>
          记住
        </button>
      </form>
      {memories.length === 0 ? (
        <p className="muted-note">当前身份还没有记忆。修改记忆不会重写旧稿。</p>
      ) : (
        memories.map((memory) => (
          <div className="list-row" key={memory.id}>
            <span className="grow">
              <b>{memory.text}</b>
              <small>
                {memory.kind === "profile" ? "创作偏好" : "记录"} · {formatPlanTime(memory.at)}
              </small>
            </span>
            <button
              type="button"
              className="soft"
              disabled={busy}
              onClick={() => void runMemory({ op: "forget", id: memory.id }, "已遗忘该条记忆。")}
            >
              遗忘
            </button>
          </div>
        ))
      )}

      <h3>管理身份</h3>
      <p className="muted-note small">每个身份拥有独立的作品、资料、Wiki 与记忆。切换后会清空当前画布，保留已保存内容。</p>
      {(account?.accounts ?? []).map((identity) => {
        const current = (identity.id ?? null) === (account?.currentId ?? null);
        return (
          <div className="list-row" key={identity.id ?? "default"}>
            <span className="grow">
              <b>{identity.name}</b>
              <small>{identity.builtin ? "内置默认身份" : "独立创作空间"}</small>
            </span>
            {current ? (
              <span className="badge ok">当前使用</span>
            ) : (
              <button
                type="button"
                className="soft"
                disabled={busy}
                onClick={() => void changeIdentity({ op: "select", id: identity.id })}
              >
                切换
              </button>
            )}
          </div>
        );
      })}
      <form
        className="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          const name = newName.trim();
          if (!name) {
            setError("请输入新身份名称。");
            return;
          }
          void changeIdentity({ op: "create", name });
        }}
      >
        <input
          className="text-input"
          value={newName}
          maxLength={24}
          placeholder="新身份名称（1-24 字）"
          aria-label="新账号名称"
          onChange={(event) => setNewName(event.target.value)}
        />
        <button type="submit" className="soft" disabled={busy || !newName.trim()}>
          新建并切换
        </button>
      </form>

      <h3>待我处理</h3>
      {pendingApprovals.length === 0 ? (
        <p className="muted-note">没有待审核的平台版本。</p>
      ) : (
        pendingApprovals.map((item) => (
          <div className="list-row" key={`${item.workId}:${item.label}`}>
            <span className="grow">
              <b>{item.title}</b>
              <small>待审核 · {item.label}</small>
            </span>
            <button type="button" className="soft" onClick={() => openWorkDetail(item.workId, item.edition)}>
              去审核
            </button>
          </div>
        ))
      )}
      {openReminders.length > 0 ? (
        <>
          <h3>本地提醒</h3>
          {openReminders.map((row) => (
            <div className="list-row" key={row.id}>
              <span className="grow">
                <b>{row.draftId}</b>
                <small>{formatPlanTime(row.plannedAt)}</small>
              </span>
              {isCompletableSchedule(row.status) ? (
                <button
                  type="button"
                  className="soft"
                  disabled={busy}
                  onClick={() => void completeReminder(row.id)}
                >
                  完成
                </button>
              ) : null}
            </div>
          ))}
        </>
      ) : null}
    </Dialog>
  );
}
