import { create } from "zustand";
import type {
  GoalsSummary,
  GoalsSetDailyTargetRequest,
  GoalsSetDeadlineRequest,
  GoalsRemoveDeadlineRequest,
} from "../../shared/ipc-goals-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface GoalsState {
  summary: GoalsSummary | null;
  loading: boolean;
  loadSummary(): Promise<void>;
  setDailyTarget(targetWords: number): Promise<void>;
  setDeadline(input: GoalsSetDeadlineRequest): Promise<void>;
  removeDeadline(draftId: string): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useGoalsStore = create<GoalsState>((set) => ({
  summary: null,
  loading: false,

  async loadSummary() {
    set({ loading: true });
    try {
      const summary = await call<GoalsSummary>("goals:summary");
      set({ summary, loading: false });
    } catch (error) {
      set({ loading: false });
      setStatus("goals-status", errorText(error), "error");
    }
  },

  async setDailyTarget(targetWords) {
    const payload: GoalsSetDailyTargetRequest = { targetWords };
    try {
      const summary = await call<GoalsSummary>("goals:set-daily-target", payload);
      set({ summary });
      setStatus("goals-status", `每日目标已设为 ${summary.dailyTarget} 字。`, "ok");
    } catch (error) {
      setStatus("goals-status", errorText(error), "error");
    }
  },

  async setDeadline(input) {
    const payload: GoalsSetDeadlineRequest = input;
    try {
      const summary = await call<GoalsSummary>("goals:set-deadline", payload);
      set({ summary });
      setStatus("goal-status", "截止目标已保存。", "ok");
    } catch (error) {
      setStatus("goal-status", errorText(error), "error");
    }
  },

  async removeDeadline(draftId) {
    const payload: GoalsRemoveDeadlineRequest = { draftId };
    try {
      const summary = await call<GoalsSummary>("goals:remove-deadline", payload);
      set({ summary });
      setStatus("goal-status", "已移除截止目标。", "ok");
    } catch (error) {
      setStatus("goal-status", errorText(error), "error");
    }
  },
}));
