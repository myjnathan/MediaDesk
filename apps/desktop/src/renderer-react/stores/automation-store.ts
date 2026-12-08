import { create } from "zustand";
import type {
  AutomationActionId,
  AutomationExecution,
  AutomationRule,
  AutomationRuleInput,
} from "../../shared/ipc-automation-types.ts";
import { AUTOMATION_ACTIONS, AUTOMATION_TRIGGER } from "../../shared/ipc-automation-types.ts";
import type {
  AutomationDeleteRuleResponse,
  AutomationPreviewResponse,
  AutomationRulesResponse,
  AutomationRunLogResponse,
  AutomationSaveRuleResponse,
  AutomationToggleRuleResponse,
} from "../../shared/ipc-automation-types.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface AutomationState {
  rules: AutomationRule[];
  executions: AutomationExecution[];
  previewExecutions: AutomationExecution[];
  name: string;
  actions: AutomationActionId[];
  categories: string;
  keywords: string;
  loading: boolean;
  saving: boolean;
  refresh(): Promise<void>;
  refreshLog(): Promise<void>;
  setName(value: string): void;
  toggleAction(id: AutomationActionId): void;
  setCategories(value: string): void;
  setKeywords(value: string): void;
  saveRule(): Promise<void>;
  toggleRule(id: string, enabled: boolean): Promise<void>;
  deleteRule(id: string): Promise<void>;
  preview(draftId: string): Promise<void>;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("automation-status", text, tone);
}

function splitTerms(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function hasArtifactSuccess(executions: AutomationExecution[]): boolean {
  return executions.some(
    (execution) =>
      !execution.dryRun &&
      execution.actions.some(
        (action) => action.status === "ok" && AUTOMATION_ACTIONS[action.action].kind === "artifact",
      ),
  );
}

let lastMediaRefreshAt = "";

function maybeRefreshMedia(executions: AutomationExecution[]): void {
  const newest = executions[0];
  if (!newest || newest.startedAt === lastMediaRefreshAt) return;
  lastMediaRefreshAt = newest.startedAt;
  if (hasArtifactSuccess(executions)) void useMediaStore.getState().refresh();
}

export const useAutomationStore = create<AutomationState>((set, get) => ({
  rules: [],
  executions: [],
  previewExecutions: [],
  name: "",
  actions: [],
  categories: "",
  keywords: "",
  loading: false,
  saving: false,

  async refresh() {
    set({ loading: true });
    try {
      const data = await call<AutomationRulesResponse>("automation:list-rules");
      set({ rules: data.rules });
    } catch (error) {
      setStatus(errorText(error), "error");
    } finally {
      set({ loading: false });
    }
  },

  async refreshLog() {
    try {
      const data = await call<AutomationRunLogResponse>("automation:run-log", { limit: 20 });
      set({ executions: data.executions });
      maybeRefreshMedia(data.executions);
    } catch (error) {
      // Do not clobber a save-success line; the run log is secondary, but a
      // failed refresh is still surfaced rather than swallowed.
      console.error("[automation] run log refresh failed", error);
      setStatus(`执行记录刷新失败：${errorText(error)}`, "error");
    }
  },

  setName(value) {
    set({ name: value });
  },

  toggleAction(id) {
    set((state) => {
      const active = state.actions.includes(id);
      return {
        actions: active
          ? state.actions.filter((item) => item !== id)
          : [...state.actions, id],
      };
    });
  },

  setCategories(value) {
    set({ categories: value });
  },

  setKeywords(value) {
    set({ keywords: value });
  },

  async saveRule() {
    const state = get();
    if (state.name.trim().length === 0) {
      setStatus("请先填写规则名称。", "error");
      return;
    }
    if (state.actions.length === 0) {
      setStatus("请至少勾选一个本地动作。", "error");
      return;
    }
    const rule: AutomationRuleInput = {
      name: state.name.trim(),
      enabled: true,
      trigger: AUTOMATION_TRIGGER,
      conditions: {
        platforms: [],
        categories: splitTerms(state.categories),
        keywords: splitTerms(state.keywords),
      },
      actions: [...state.actions],
    };
    set({ saving: true });
    try {
      const data = await call<AutomationSaveRuleResponse>("automation:save-rule", { rule });
      set({ rules: data.rules, saving: false, name: "", actions: [] });
      setStatus("已保存自动化规则。", "ok");
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },

  async toggleRule(id, enabled) {
    try {
      const data = await call<AutomationToggleRuleResponse>("automation:toggle-rule", {
        id,
        enabled,
      });
      set((state) => ({
        rules: state.rules.map((rule) => (rule.id === id ? data.rule : rule)),
      }));
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async deleteRule(id) {
    try {
      await call<AutomationDeleteRuleResponse>("automation:delete-rule", { id });
      set((state) => ({ rules: state.rules.filter((rule) => rule.id !== id) }));
      setStatus("已删除自动化规则。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async preview(draftId) {
    try {
      const data = await call<AutomationPreviewResponse>("automation:preview", { draftId });
      set({ previewExecutions: data.executions });
      const count = data.executions.length;
      setStatus(count === 0 ? "没有匹配的启用规则。" : `预览完成，命中 ${count} 条规则。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
