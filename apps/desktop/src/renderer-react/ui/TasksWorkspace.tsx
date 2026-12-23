import { useEffect, useState } from "react";
import { call, errorText } from "../ipc.ts";
import { DRAFT_PLATFORM_OPTIONS, platformName } from "../domain/platforms.ts";
import {
  SCHEDULE_STATUS_LABELS,
  delegateStatusText,
  formatPlanTime,
  harnessObservationText,
  isCompletableSchedule,
  isNativePausePending,
  type DelegateRow,
  type ScheduleRow,
} from "../domain/tasks.ts";
import { useAppStore } from "../state/app-store.ts";
import { createDelegatePoller } from "../domain/delegate-poll.ts";

const DELEGATE_OPS = {
  pause: "delegate-pause",
  resume: "delegate-resume",
  revoke: "delegate-revoke",
} as const;

export function TasksWorkspace() {
  const account = useAppStore((state) => state.account);
  const showToast = useAppStore((state) => state.showToast);
  const accountKey = account?.currentId ?? "default";

  const [schedule, setSchedule] = useState<ScheduleRow[]>([]);
  const [delegates, setDelegates] = useState<DelegateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reminderTitle, setReminderTitle] = useState("");
  const [reminderTime, setReminderTime] = useState("");
  const [delegateTitle, setDelegateTitle] = useState("");
  const [delegatePlatform, setDelegatePlatform] = useState("xiaohongshu");
  const [delegateAlerts, setDelegateAlerts] = useState(true);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const [rows, list] = await Promise.all([
          call<ScheduleRow[]>("schedule:local", { op: "list" }),
          call<DelegateRow[]>("schedule:local", { op: "delegate-list" }),
        ]);
        if (!live) return;
        setSchedule(Array.isArray(rows) ? rows : []);
        setDelegates(Array.isArray(list) ? list : []);
      } catch (err) {
        if (live) setError(errorText(err));
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [accountKey]);

  const harnessWatching = delegates.some((row) => row.status === "active" || row.harness?.status === "running" || isNativePausePending(row.harness));
  useEffect(() => {
    if (!harnessWatching) return;
    const poller = createDelegatePoller(
      () => call<DelegateRow[]>("schedule:local", { op: "delegate-list" }),
      setDelegates,
    );
    const timer = window.setInterval(poller.poll, 1000);
    return () => {
      poller.stop();
      window.clearInterval(timer);
    };
  }, [harnessWatching, accountKey]);

  async function createReminder() {
    const title = reminderTitle.trim();
    if (!title) {
      setError("请填写提醒标题。");
      return;
    }
    const when = new Date(reminderTime);
    if (!reminderTime || Number.isNaN(when.getTime())) {
      setError("请选择有效的计划时间。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const rows = await call<ScheduleRow[]>("schedule:local", {
        op: "new",
        title: title.slice(0, 120),
        time: when.toISOString(),
      });
      setSchedule(Array.isArray(rows) ? rows : []);
      setReminderTitle("");
      setReminderTime("");
      showToast("已创建本地提醒。");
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
      setSchedule(Array.isArray(rows) ? rows : []);
      showToast("已标记本地提醒为完成。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function createDelegate() {
    const title = delegateTitle.trim();
    if (!title) {
      setError("请填写委托主题。");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const list = await call<DelegateRow[]>("schedule:local", {
        op: "delegate-create",
        draftId: title.slice(0, 120),
        platform: delegatePlatform,
        candidateAlerts: delegateAlerts,
      });
      setDelegates(Array.isArray(list) ? list : []);
      setDelegateTitle("");
      showToast("已创建后台委托。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function delegateAction(op: (typeof DELEGATE_OPS)[keyof typeof DELEGATE_OPS], id: string) {
    if (busy) return;
    setBusy(true);
    try {
      const list = await call<DelegateRow[]>("schedule:local", { op, id });
      setDelegates(Array.isArray(list) ? list : []);
      const pausedRow = Array.isArray(list) ? list.find((row) => row.id === id) : undefined;
      showToast(op === DELEGATE_OPS.pause
        ? (isNativePausePending(pausedRow?.harness) ? "暂停请求已接收，正在等待当前步骤完成；不会自动重放。" : "已暂停后台委托。")
        : op === DELEGATE_OPS.resume ? "已继续后台委托。" : "已撤销后台委托。");
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleAlerts(row: DelegateRow) {
    if (busy) return;
    setBusy(true);
    try {
      const list = await call<DelegateRow[]>("schedule:local", {
        op: "delegate-alerts",
        id: row.id,
        candidateAlerts: !row.candidateAlerts,
      });
      setDelegates(Array.isArray(list) ? list : []);
    } catch (err) {
      const message = errorText(err);
      setError(message);
      showToast(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-scroll">
      <div className="page-body">
        <h1>任务</h1>
        {error ? <p role="alert" className="md-error">{error}</p> : null}
        {loading ? <p className="muted-note">正在读取本机任务…</p> : null}

        <h3>本地提醒</h3>
        <form
          className="task-form"
          onSubmit={(event) => {
            event.preventDefault();
            void createReminder();
          }}
        >
          <label className="task-field">
            提醒标题
            <input
              value={reminderTitle}
              maxLength={120}
              placeholder="例如：发布雨天手机摄影图文"
              onChange={(event) => setReminderTitle(event.target.value)}
            />
          </label>
          <label className="task-field">
            计划时间
            <input
              type="datetime-local"
              value={reminderTime}
              onChange={(event) => setReminderTime(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={busy || !reminderTitle.trim() || !reminderTime}
          >
            新建提醒
          </button>
        </form>
        {schedule.length === 0 ? (
          <p className="muted-note">
            {loading ? "正在读取…" : "还没有本地提醒。到点仅在本机提示，不会自动发布。"}
          </p>
        ) : (
          schedule.map((row) => (
            <div className="task-row" key={row.id}>
              <span className="task-main">
                <b>{row.draftId}</b>
                <small>
                  {platformName(row.platform)} · {formatPlanTime(row.plannedAt)} ·{" "}
                  {SCHEDULE_STATUS_LABELS[row.status] ?? row.status}
                  {row.lastError ? ` · ${row.lastError}` : ""}
                </small>
              </span>
              <div className="task-actions">
                {isCompletableSchedule(row.status) ? (
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => void completeReminder(row.id)}
                  >
                    完成
                  </button>
                ) : (
                  <span className="badge">{SCHEDULE_STATUS_LABELS[row.status] ?? row.status}</span>
                )}
              </div>
            </div>
          ))
        )}

        <h3>后台委托</h3>
        <form
          className="task-form"
          onSubmit={(event) => {
            event.preventDefault();
            void createDelegate();
          }}
        >
          <label className="task-field">
            委托主题
            <input
              value={delegateTitle}
              maxLength={120}
              placeholder="描述想持续准备的候选主题"
              onChange={(event) => setDelegateTitle(event.target.value)}
            />
          </label>
          <label className="task-field task-field-narrow">
            目标平台
            <select value={delegatePlatform} onChange={(event) => setDelegatePlatform(event.target.value)}>
              {DRAFT_PLATFORM_OPTIONS.map((platform) => (
                <option value={platform.id} key={platform.id}>
                  {platform.name}
                </option>
              ))}
            </select>
          </label>
          <label className="task-check">
            <input
              type="checkbox"
              checked={delegateAlerts}
              onChange={(event) => setDelegateAlerts(event.target.checked)}
            />
            候选提醒
          </label>
          <button type="submit" className="primary" disabled={busy || !delegateTitle.trim()}>
            创建委托
          </button>
        </form>
        {delegates.length === 0 ? (
          <p className="muted-note">
            暂无后台委托。委托仅在应用运行或后台驻留期间准备本地候选，不自动发布。
          </p>
        ) : (
          delegates.map((row) => (
            <div className="task-row" key={row.id}>
              <span className="task-main">
                <b>{row.draftId}</b>
                <small>
                  {platformName(row.platform)} · {delegateStatusText(row)}
                  {row.candidateTitle ? ` · 候选：${row.candidateTitle}` : ""}
                  {row.lastError ? ` · ${row.lastError}` : ""}
                </small>
                <small className="harness-observation">{harnessObservationText(row.harness)}</small>
              </span>
              <div className="task-actions">
                <label className="task-check">
                  <input
                    type="checkbox"
                    checked={row.candidateAlerts}
                    disabled={busy}
                    onChange={() => void toggleAlerts(row)}
                  />
                  候选提醒
                </label>
                {row.status === "active" ? (
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => void delegateAction(DELEGATE_OPS.pause, row.id)}
                  >
                    暂停
                  </button>
                ) : null}
                {row.status === "paused" || row.status === "stopped" ? (
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => void delegateAction(DELEGATE_OPS.resume, row.id)}
                  >
                    继续
                  </button>
                ) : null}
                {row.status !== "revoked" ? (
                  <button
                    type="button"
                    className="soft"
                    disabled={busy}
                    onClick={() => void delegateAction(DELEGATE_OPS.revoke, row.id)}
                  >
                    撤权
                  </button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
