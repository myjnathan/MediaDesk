import { create } from "zustand";
import type {
  IllustrationSuggestionView,
  IllustrationTarget,
  MediaSuggestIllustrationsResponse,
} from "../../shared/ipc-contract.ts";
import { applyIllustrations } from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface IllustrationState {
  open: boolean;
  target: IllustrationTarget;
  limit: number;
  allowRepeat: boolean;
  loading: boolean;
  suggestions: IllustrationSuggestionView[];
  choices: Record<number, number>;
  applied: number[];
  toggle(): void;
  close(): void;
  reset(): void;
  setTarget(value: IllustrationTarget): void;
  setLimit(value: number): void;
  setAllowRepeat(value: boolean): void;
  generate(): Promise<void>;
  insert(sectionIndex: number): void;
  insertAll(): void;
  swap(sectionIndex: number): void;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("illustration-status", text, tone);
}

function pickFor(state: IllustrationState, suggestion: IllustrationSuggestionView) {
  const index = state.choices[suggestion.sectionIndex] ?? 0;
  return suggestion.picks[index] ?? suggestion.picks[0];
}

function knownAssetIds(suggestions: readonly IllustrationSuggestionView[]): Set<string> {
  const ids = new Set<string>();
  for (const suggestion of suggestions) {
    for (const pick of suggestion.picks) ids.add(pick.assetId);
  }
  return ids;
}

export const useIllustrationStore = create<IllustrationState>((set, get) => ({
  open: false,
  target: "wechat-body",
  limit: 5,
  allowRepeat: true,
  loading: false,
  suggestions: [],
  choices: {},
  applied: [],

  toggle() {
    set((state) => ({ open: !state.open }));
  },

  close() {
    set({ open: false });
  },

  reset() {
    set({ suggestions: [], choices: {}, applied: [], loading: false });
  },

  setTarget(value) {
    set({ target: value });
  },

  setLimit(value) {
    set({ limit: value });
  },

  setAllowRepeat(value) {
    set({ allowRepeat: value });
  },

  async generate() {
    const workshop = useWorkshopStore.getState();
    if (workshop.editorContent.trim().length === 0) {
      setStatus("请先输入草稿正文。", "error");
      return;
    }
    set({ loading: true });
    try {
      const data = await call<MediaSuggestIllustrationsResponse>("media:suggest-illustrations", {
        markdown: workshop.editorContent,
        target: get().target,
        limit: get().limit,
        allowRepeat: get().allowRepeat,
      });
      set({ suggestions: data.suggestions, choices: {}, applied: [], loading: false });
      setStatus(
        data.suggestions.length > 0
          ? `已生成 ${data.suggestions.length} 条配图建议。`
          : "未找到可用的配图建议。",
        data.suggestions.length > 0 ? "ok" : "error",
      );
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  insert(sectionIndex) {
    const state = get();
    const suggestion = state.suggestions.find((item) => item.sectionIndex === sectionIndex);
    if (!suggestion) return;
    const pick = pickFor(state, suggestion);
    if (!pick) return;
    const workshop = useWorkshopStore.getState();
    try {
      const result = applyIllustrations(
        workshop.editorContent,
        [{ sectionIndex, assetId: pick.assetId, alt: pick.alt }],
        { allowRepeat: true, knownAssetIds: knownAssetIds(state.suggestions) },
      );
      workshop.updateEditor(result.markdown, workshop.editorTitle);
      set((current) => ({ applied: [...new Set([...current.applied, sectionIndex])] }));
      setStatus(`已插入「${pick.alt || pick.assetId}」配图。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  insertAll() {
    const state = get();
    const insertions = state.suggestions
      .filter((suggestion) => !state.applied.includes(suggestion.sectionIndex))
      .map((suggestion) => {
        const pick = pickFor(state, suggestion);
        return pick
          ? { sectionIndex: suggestion.sectionIndex, assetId: pick.assetId, alt: pick.alt }
          : null;
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
    if (insertions.length === 0) {
      setStatus("没有可插入的配图建议。", "error");
      return;
    }
    const workshop = useWorkshopStore.getState();
    try {
      const result = applyIllustrations(workshop.editorContent, insertions, {
        allowRepeat: state.allowRepeat,
        knownAssetIds: knownAssetIds(state.suggestions),
      });
      workshop.updateEditor(result.markdown, workshop.editorTitle);
      set({ applied: state.suggestions.map((suggestion) => suggestion.sectionIndex) });
      setStatus(`已插入 ${result.inserted} 张配图。`, "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  swap(sectionIndex) {
    const suggestion = get().suggestions.find((item) => item.sectionIndex === sectionIndex);
    if (!suggestion || suggestion.picks.length <= 1) return;
    set((state) => {
      const current = state.choices[sectionIndex] ?? 0;
      return { choices: { ...state.choices, [sectionIndex]: (current + 1) % suggestion.picks.length } };
    });
  },
}));
