import { useEffect, useState } from "react";
import { useGoalsStore } from "../../stores/goals-store.ts";
import { useShellStore } from "../../app-state.ts";
import { StatusLine } from "../StatusLine.tsx";

const STATUS_TEXT: Record<string, string> = {
  ahead: "超前",
  "on-track": "按计划",
  behind: "落后",
  done: "已达成",
  overdue: "已逾期",
};

export function WritingGoalsPanel() {
  const summary = useGoalsStore((state) => state.summary);
  const loadSummary = useGoalsStore((state) => state.loadSummary);
  const setDailyTarget = useGoalsStore((state) => state.setDailyTarget);
  const removeDeadline = useGoalsStore((state) => state.removeDeadline);
  const activeTab = useShellStore((state) => state.activeTab);
  const [targetDraft, setTargetDraft] = useState("");

  useEffect(() => {
    if (activeTab === "today") void loadSummary();
  }, [activeTab, loadSummary]);

  useEffect(() => {
    if (summary) setTargetDraft(String(summary.dailyTarget));
  }, [summary?.dailyTarget]);

  const todayWords = summary?.todayWords ?? 0;
  const dailyTarget = summary?.dailyTarget ?? 0;
  const pct = Math.max(0, Math.min(100, Math.round((summary?.progress ?? 0) * 100)));
  const fillStyle = { width: `${pct}%` };
  const streak = summary?.streak ?? 0;
  const deadlines = summary?.deadlines ?? [];

  return (
    <section className="pane-section" id="today-goals">
      <div className="section-head">
        <div>
          <h3>写作目标</h3>
          <p className="section-hint">本地统计每日字数与截止节奏，不联网、不推送。</p>
        </div>
        <span id="goals-streak" className="badge" data-tone="brand" data-streak={streak}>
          {`连续 ${streak} 天`}
        </span>
      </div>

      <div className="metric-row">
        <span id="goals-today-words" data-words={todayWords}>
          {`今日字数 ${todayWords}`}
        </span>
        <span id="goals-target-label" data-target={dailyTarget}>
          {dailyTarget > 0 ? `每日目标 ${dailyTarget} 字` : "尚未设置每日目标"}
        </span>
      </div>

      <div
        id="goals-progress"
        className="goals-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        data-pct={pct}
      >
        <span className="goals-progress-fill" style={fillStyle} />
      </div>

      <div className="goals-target-editor">
        <label className="goals-field">
          <span className="goals-field-label">每日目标字数</span>
          <input
            id="goals-daily-target"
            className="text-input"
            type="number"
            min={0}
            step={1}
            value={targetDraft}
            onChange={(event) => setTargetDraft(event.target.value)}
            placeholder="例如 500"
          />
        </label>
        <button
          id="btn-goals-save-target"
          type="button"
          className="btn primary"
          onClick={() => void setDailyTarget(Number(targetDraft))}
        >
          保存每日目标
        </button>
      </div>

      {deadlines.length > 0 ? (
        <ul id="goals-deadline-list" className="goals-deadline-list">
          {deadlines.map((goal) => (
            <li
              key={goal.draftId}
              className="goals-deadline-item"
              data-draft-id={goal.draftId}
              data-status={goal.status}
            >
              <div className="goals-deadline-head">
                <span className="goals-deadline-title">{goal.title}</span>
                <span className={`goals-status goals-status--${goal.status}`}>
                  {STATUS_TEXT[goal.status] ?? goal.status}
                </span>
              </div>
              <p className="goals-deadline-pace">
                {`剩余 ${goal.remainingWords} 字 · 每日需 ${goal.requiredPerDay} 字 · 还剩 ${goal.daysLeft} 天 · 目标 ${goal.targetWords} 字`}
              </p>
              <button
                type="button"
                className="btn small ghost goal-remove"
                data-draft-id={goal.draftId}
                onClick={() => void removeDeadline(goal.draftId)}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p id="goals-deadline-empty" className="empty-line">
          在工坊为草稿设置目标字数与截止日期，即可查看每日所需节奏。
        </p>
      )}

      <StatusLine id="goals-status" />
    </section>
  );
}
