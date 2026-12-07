import { useEffect, useState } from "react";
import { useGoalsStore } from "../../stores/goals-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useShellStore } from "../../app-state.ts";
import { StatusLine } from "../StatusLine.tsx";

const STATUS_TEXT: Record<string, string> = {
  ahead: "超前",
  "on-track": "按计划",
  behind: "落后",
  done: "已达成",
  overdue: "已逾期",
};

export function GoalPacePanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const summary = useGoalsStore((state) => state.summary);
  const loadSummary = useGoalsStore((state) => state.loadSummary);
  const setDeadline = useGoalsStore((state) => state.setDeadline);
  const activeTab = useShellStore((state) => state.activeTab);
  const [targetWords, setTargetWords] = useState("");
  const [deadlineInput, setDeadlineInput] = useState("");

  useEffect(() => {
    if (activeTab === "workshop") void loadSummary();
  }, [activeTab, loadSummary]);

  const goal = selectedDraftId
    ? summary?.deadlines.find((item) => item.draftId === selectedDraftId)
    : undefined;

  useEffect(() => {
    if (!goal) {
      setTargetWords("");
      setDeadlineInput("");
      return;
    }
    setTargetWords(String(goal.targetWords));
    setDeadlineInput(goal.deadline.slice(0, 10));
  }, [selectedDraftId, goal?.targetWords, goal?.deadline]);

  if (!selectedDraftId) return null;

  return (
    <section className="goal-pace-panel" id="goal-pace-panel">
      <div className="goal-pace-controls">
        <label className="goals-field">
          <span className="goals-field-label">目标字数</span>
          <input
            id="goal-target-words"
            className="text-input"
            type="number"
            min={0}
            step={1}
            value={targetWords}
            onChange={(event) => setTargetWords(event.target.value)}
            placeholder="例如 3000"
          />
        </label>
        <label className="goals-field">
          <span className="goals-field-label">截止日期</span>
          <input
            id="goal-deadline"
            className="text-input"
            type="date"
            value={deadlineInput}
            onChange={(event) => setDeadlineInput(event.target.value)}
          />
        </label>
        <button
          id="btn-goal-save"
          type="button"
          className="btn small primary"
          onClick={() =>
            void setDeadline({
              draftId: selectedDraftId,
              targetWords: Number(targetWords),
              deadline: deadlineInput,
            })
          }
        >
          保存截止目标
        </button>
      </div>
      {goal ? (
        <p id="goal-pace" className="goal-pace" data-status={goal.status}>
          {`剩余 ${goal.remainingWords} 字 · 每日需 ${goal.requiredPerDay} 字 · 还剩 ${goal.daysLeft} 天 · ${STATUS_TEXT[goal.status] ?? goal.status}`}
        </p>
      ) : (
        <p id="goal-pace-empty" className="empty-line">
          尚未为该草稿设置截止目标。
        </p>
      )}
      <StatusLine id="goal-status" />
    </section>
  );
}
