import { useEffect, useState } from "react";
import { Pencil, Check } from "lucide-react";
import { useGoalsStore } from "../../stores/goals-store.ts";
import { useShellStore } from "../../app-state.ts";
import { StatusLine } from "../StatusLine.tsx";

export function WritingGoalsPanel() {
  const summary = useGoalsStore((state) => state.summary);
  const loadSummary = useGoalsStore((state) => state.loadSummary);
  const setDailyTarget = useGoalsStore((state) => state.setDailyTarget);
  const activeTab = useShellStore((state) => state.activeTab);
  const [targetDraft, setTargetDraft] = useState("");
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (activeTab === "today") void loadSummary();
  }, [activeTab, loadSummary]);

  useEffect(() => {
    if (summary) setTargetDraft(String(summary.dailyTarget));
  }, [summary?.dailyTarget]);

  const todayWords = summary?.todayWords ?? 0;
  const dailyTarget = summary?.dailyTarget ?? 0;
  const pct = Math.max(0, Math.min(100, Math.round((summary?.progress ?? 0) * 100)));
  const streak = summary?.streak ?? 0;

  const saveTarget = async () => {
    await setDailyTarget(Number(targetDraft));
    setEditing(false);
  };

  return (
    <section className="pane-section today-compact-card" id="today-goals">
      <div className="section-head">
        <h3>今日写作</h3>
        <div className="button-row">
          <span id="goals-streak" className="badge" data-tone="brand" data-streak={streak}>
            {`连续 ${streak} 天`}
          </span>
          <button
            id="btn-goals-edit-toggle"
            type="button"
            className="btn small ghost"
            aria-expanded={editing}
            onClick={() => setEditing((open) => !open)}
          >
            <Pencil aria-hidden="true" size={12} strokeWidth={1.8} />
            {editing ? "收起" : "目标"}
          </button>
        </div>
      </div>

      <div className="goals-stat-line">
        <strong id="goals-today-words" className="goals-big-num" data-words={todayWords}>
          {todayWords}
        </strong>
        <span id="goals-target-label" className="goals-target-sub" data-target={dailyTarget}>
          {dailyTarget > 0 ? `/ ${dailyTarget} 字 (${pct}%)` : "字 · 点击右上角设置每日目标"}
        </span>
      </div>

      <progress
        id="goals-progress"
        className="goals-progress-native"
        value={pct}
        max={100}
        data-pct={pct}
        aria-label="今日写作进度"
      />

      {editing ? (
        <div className="goals-inline-edit">
          <input
            id="goals-daily-target"
            className="text-input"
            type="number"
            min={0}
            step={100}
            value={targetDraft}
            onChange={(event) => setTargetDraft(event.target.value)}
            placeholder="每日目标字数，例如 1000"
            onKeyDown={(event) => {
              if (event.key === "Enter") void saveTarget();
            }}
          />
          <button
            id="btn-goals-save-target"
            type="button"
            className="btn small primary"
            onClick={() => void saveTarget()}
          >
            <Check aria-hidden="true" size={13} strokeWidth={2} />
            保存
          </button>
        </div>
      ) : null}

      <StatusLine id="goals-status" />
    </section>
  );
}
