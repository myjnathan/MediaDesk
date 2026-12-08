import { create } from "zustand";
import type {
  ChartRatio,
  ChartType,
  StudioChartCardRenderResponse,
  StudioChartCardSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useMediaStore } from "./media-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

const DEFAULT_DATA = "类别,数值\n一月,30\n二月,20\n三月,50";

interface ChartCardState {
  open: boolean;
  data: string;
  chartType: ChartType;
  ratio: ChartRatio;
  theme: StudioTheme;
  title: string;
  subtitle: string;
  source: string;
  thousands: boolean;
  percent: boolean;
  unit: string;
  draftId: string | null;
  preview: StudioChartCardRenderResponse | null;
  loading: boolean;
  saving: boolean;
  openPanel(draftId?: string | null): void;
  close(): void;
  setData(value: string): void;
  setChartType(value: ChartType): void;
  setRatio(value: ChartRatio): void;
  setTheme(value: StudioTheme): void;
  setTitle(value: string): void;
  setSubtitle(value: string): void;
  setSource(value: string): void;
  setThousands(value: boolean): void;
  setPercent(value: boolean): void;
  setUnit(value: string): void;
  render(): Promise<void>;
  save(): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("chart-card-status", text, tone);
}

function payloadOf(state: ChartCardState): Record<string, unknown> {
  return {
    data: state.data,
    chartType: state.chartType,
    ratio: state.ratio,
    theme: state.theme,
    title: state.title,
    subtitle: state.subtitle,
    source: state.source,
    format: { thousands: state.thousands, percent: state.percent, unit: state.unit },
    ...(state.draftId !== null ? { draftId: state.draftId } : {}),
  };
}

export const useChartCardStore = create<ChartCardState>((set, get) => ({
  open: false,
  data: DEFAULT_DATA,
  chartType: "bar",
  ratio: "xhs",
  theme: "apple",
  title: "月度数据复盘",
  subtitle: "",
  source: "",
  thousands: true,
  percent: false,
  unit: "",
  draftId: null,
  preview: null,
  loading: false,
  saving: false,

  openPanel(draftId) {
    set({ open: true, draftId: draftId ?? null, preview: null });
    void get().render();
  },

  close() {
    set({ open: false, preview: null });
  },

  setData(value) {
    set({ data: value });
    void get().render();
  },

  setChartType(value) {
    set({ chartType: value });
    void get().render();
  },

  setRatio(value) {
    set({ ratio: value });
    void get().render();
  },

  setTheme(value) {
    set({ theme: value });
    void get().render();
  },

  setTitle(value) {
    set({ title: value });
    void get().render();
  },

  setSubtitle(value) {
    set({ subtitle: value });
    void get().render();
  },

  setSource(value) {
    set({ source: value });
    void get().render();
  },

  setThousands(value) {
    set({ thousands: value });
    void get().render();
  },

  setPercent(value) {
    set({ percent: value });
    void get().render();
  },

  setUnit(value) {
    set({ unit: value });
    void get().render();
  },

  async render() {
    const state = get();
    if (state.data.trim().length === 0) {
      setStatus("请粘贴 CSV 或 Markdown 表格数据。", "error");
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const preview = await call<StudioChartCardRenderResponse>(
        "studio:chart-card-render",
        payloadOf(state),
      );
      if (seq !== requestSeq) return;
      set({ preview, loading: false });
      setStatus("已生成数据图表预览。", "ok");
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async save() {
    const state = get();
    if (state.data.trim().length === 0) {
      setStatus("请粘贴 CSV 或 Markdown 表格数据。", "error");
      return;
    }
    set({ saving: true });
    try {
      const data = await call<StudioChartCardSaveResponse>(
        "studio:chart-card-save",
        payloadOf(state),
      );
      set({ saving: false });
      setStatus(data.deduped ? "已保存到素材库（相同图片已去重）。" : "已保存到素材库。", "ok");
      useMediaStore.getState().openDrawer();
    } catch (error) {
      set({ saving: false });
      setStatus(errorText(error), "error");
    }
  },
}));
