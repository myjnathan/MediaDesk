import { create } from "zustand";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type {
  CalendarCreateDraftResponse,
  CalendarListNodesResponse,
  MarketingNodeView,
} from "../../shared/ipc-calendar-types.ts";
import type { TemplateRecord, TemplatesListResponse } from "../../shared/ipc-templates-types.ts";
import { useShellStore } from "../app-state.ts";
import { call, errorText } from "../ipc.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface CalendarState {
  nodes: MarketingNodeView[];
  today: string;
  timezone: string;
  loading: boolean;
  templates: TemplateRecord[];
  templateId: string;
  platform: DraftTargetPlatform;
  load(): Promise<void>;
  setTemplateId(id: string): void;
  setPlatform(platform: DraftTargetPlatform): void;
  createDraft(node: MarketingNodeView): Promise<void>;
  scheduleNode(node: MarketingNodeView): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  nodes: [],
  today: "",
  timezone: "Asia/Shanghai",
  loading: false,
  templates: [],
  templateId: "",
  platform: "wechat-mp",

  async load() {
    set({ loading: true });
    try {
      const [data, library] = await Promise.all([
        call<CalendarListNodesResponse>("calendar:list-nodes"),
        call<TemplatesListResponse>("templates:list"),
      ]);
      const templates = Array.isArray(library.templates) ? library.templates : [];
      const current = get().templateId;
      const keep = templates.some((template) => template.id === current);
      set({
        nodes: Array.isArray(data.nodes) ? data.nodes : [],
        today: typeof data.today === "string" ? data.today : "",
        timezone: typeof data.timezone === "string" ? data.timezone : "Asia/Shanghai",
        templates,
        templateId: keep ? current : templates[0]?.id ?? "",
        loading: false,
      });
    } catch (error) {
      set({ loading: false });
      setStatus("calendar-status", errorText(error), "error");
    }
  },

  setTemplateId(id) {
    set({ templateId: id });
  },

  setPlatform(platform) {
    set({ platform });
  },

  async createDraft(node) {
    const templateId = get().templateId;
    if (!templateId) {
      setStatus("calendar-status", "请先在工坊保存一个模板。", "error");
      return;
    }
    try {
      const data = await call<CalendarCreateDraftResponse>("calendar:create-draft", {
        templateId,
        nodeDate: node.date,
        title: node.name,
      });
      await useWorkspaceStore.getState().refreshSnapshot();
      useWorkshopStore.getState().chooseDraft(data.draft);
      useShellStore.getState().setActiveTab("workshop");
      setStatus("calendar-status", `已从节点「${node.name}」新建草稿。`, "ok");
      setStatus("draft-status-line", "已从营销节点新建草稿。", "ok");
    } catch (error) {
      setStatus("calendar-status", errorText(error), "error");
    }
  },

  async scheduleNode(node) {
    const templateId = get().templateId;
    if (!templateId) {
      setStatus("marketing-node-status", "请先在工坊保存一个模板。", "error");
      return;
    }
    try {
      const data = await call<{
        scheduled: boolean;
        guardrail: string | null;
        targetDate: string;
      }>("calendar:schedule-node", {
        templateId,
        nodeDate: node.date,
        platform: get().platform,
        title: node.name,
      });
      if (!data.scheduled) {
        const message = data.guardrail ?? "该节点前没有可用的开放时段。";
        setStatus("schedule-status-line", message, "warn");
        setStatus("marketing-node-status", message, "warn");
        return;
      }
      await useScheduleStore.getState().loadSchedule();
      const message = `已加入队列（仅写入排期，仍需人工 Draft-First 推送）：${data.targetDate} 前。`;
      setStatus("schedule-status-line", "已加入队列（仅写入排期，仍需人工 Draft-First 推送）。", "ok");
      setStatus("marketing-node-status", message, "ok");
    } catch (error) {
      setStatus("schedule-status-line", errorText(error), "error");
      setStatus("marketing-node-status", errorText(error), "error");
    }
  },
}));
