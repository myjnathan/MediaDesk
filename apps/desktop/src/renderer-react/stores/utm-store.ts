import { create } from "zustand";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type {
  StudioUtmConfigGetResponse,
  StudioUtmConfigSaveResponse,
  StudioUtmPreviewResponse,
  UtmLinkChange,
  UtmPreset,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

interface UtmState {
  platform: DraftTargetPlatform;
  enabled: boolean;
  source: string;
  medium: string;
  campaign: string;
  term: string;
  content: string;
  links: UtmLinkChange[];
  previewEnabled: boolean;
  warnings: string[];
  load(platform?: DraftTargetPlatform): Promise<void>;
  setPlatform(platform: DraftTargetPlatform): Promise<void>;
  setEnabled(value: boolean): void;
  setSource(value: string): void;
  setMedium(value: string): void;
  setCampaign(value: string): void;
  setTerm(value: string): void;
  setContent(value: string): void;
  save(): Promise<void>;
  previewLinks(): Promise<void>;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("utm-status", text, tone);
}

function applyPreset(preset: UtmPreset): Partial<UtmState> {
  return {
    platform: preset.platform,
    enabled: preset.enabled,
    source: preset.source,
    medium: preset.medium,
    campaign: preset.campaign,
    term: preset.term,
    content: preset.content,
  };
}

export const useUtmStore = create<UtmState>((set, get) => ({
  platform: "x",
  enabled: false,
  source: "x",
  medium: "social",
  campaign: "",
  term: "",
  content: "",
  links: [],
  previewEnabled: false,
  warnings: [],

  async load(platform) {
    const target = platform ?? get().platform;
    try {
      const data = await call<StudioUtmConfigGetResponse>("studio:utm-config-get", {
        platform: target,
      });
      const preset = data.presets[0];
      if (preset) set(applyPreset(preset));
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async setPlatform(platform) {
    set({ platform });
    await get().load(platform);
  },
  setEnabled(value) {
    set({ enabled: value });
  },
  setSource(value) {
    set({ source: value });
  },
  setMedium(value) {
    set({ medium: value });
  },
  setCampaign(value) {
    set({ campaign: value });
  },
  setTerm(value) {
    set({ term: value });
  },
  setContent(value) {
    set({ content: value });
  },

  async save() {
    try {
      const data = await call<StudioUtmConfigSaveResponse>("studio:utm-config-save", {
        platform: get().platform,
        enabled: get().enabled,
        source: get().source,
        medium: get().medium,
        campaign: get().campaign,
        term: get().term,
        content: get().content,
      });
      set(applyPreset(data.preset));
      setStatus("链接追踪预设已保存。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async previewLinks() {
    const workshop = useWorkshopStore.getState();
    if (workshop.editorContent.trim().length === 0) {
      setStatus("请先选择草稿或输入正文。", "error");
      return;
    }
    try {
      const data = await call<StudioUtmPreviewResponse>("studio:utm-preview", {
        markdown: workshop.editorContent,
        title: workshop.editorTitle,
        platform: get().platform,
      });
      set({
        links: data.links,
        previewEnabled: data.enabled,
        warnings: data.warnings.map((warning) => warning.message),
      });
      setStatus(
        data.enabled
          ? data.links.length > 0
            ? `已标记 ${data.links.length} 条外链（不会改动草稿）。`
            : "未发现可追踪的外链。"
          : "链接追踪未启用。",
        "ok",
      );
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
