import { create } from "zustand";
import {
  findProviderPreset,
  type EndpointLatency,
  type FetchedModel,
  type LlmProviderCategory,
  type LlmProvidersListResponse,
  type LlmProviderView,
} from "../../../../../packages/core/src/llm/index.ts";
import type { LlmProbeResult, LlmProviderSaveResponse } from "../../shared/ipc-contract.ts";
import {
  addEndpointToDraft,
  buildProviderSavePayload,
  draftFromCcSwitchImport,
  draftFromPreset,
  draftFromProvider,
  emptyProviderDraft,
  mutateDraftHeaders,
  removeEndpointFromDraft,
  selectEndpointInDraft,
  type ProviderEditorDraft,
} from "../domain/llm-provider-draft.ts";
import { call, errorText } from "../ipc.ts";
import {
  fetchDraftModelsIpc,
  parseCcSwitchImportIpc,
  probeDraftIpc,
  speedtestDraftIpc,
} from "./llm-providers-actions.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

export interface CardProbeBadge {
  ok: boolean;
  latencyMs: number;
  message?: string;
}

interface LlmProvidersState {
  providers: LlmProviderView[];
  activeId: string | null;
  editingId: string | null;
  draft: ProviderEditorDraft;
  presetQuery: string;
  presetCategory: "all" | LlmProviderCategory;
  importOpen: boolean;
  importText: string;
  speedtestByUrl: Record<string, EndpointLatency>;
  fastestUrl: string | null;
  speedtesting: boolean;
  cardProbeById: Record<string, CardProbeBadge>;
  testingId: string | null;
  fetchedModels: FetchedModel[];
  fetchingModels: boolean;
  modelPickerOpen: boolean;

  loadProviders(): Promise<void>;
  startNewProvider(): void;
  editProvider(id: string): void;
  applyPreset(presetId: string): void;
  setDraftField<K extends keyof ProviderEditorDraft>(key: K, value: ProviderEditorDraft[K]): void;
  setPresetQuery(query: string): void;
  setPresetCategory(category: "all" | LlmProviderCategory): void;
  setImportOpen(open: boolean): void;
  setImportText(text: string): void;
  addEndpoint(url: string): void;
  removeEndpoint(url: string): void;
  selectEndpoint(url: string): void;
  addHeaderRow(): void;
  updateHeaderRow(index: number, field: "key" | "value", value: string): void;
  removeHeaderRow(index: number): void;
  saveDraft(): Promise<void>;
  activateProvider(id: string): Promise<void>;
  quickSwitchModel(providerId: string, modelId: string): Promise<void>;
  duplicateProvider(id: string): Promise<void>;
  deleteProvider(id: string): Promise<void>;
  moveProvider(id: string, delta: -1 | 1): Promise<void>;
  testDraftConnection(): Promise<void>;
  testProviderCard(id: string): Promise<void>;
  runEndpointSpeedtest(): Promise<void>;
  fetchModels(): Promise<void>;
  setModelPickerOpen(open: boolean): void;
  applyFetchedModels(selectedIds: string[], defaultModel?: string): void;
  importCcSwitchText(): Promise<void>;
}

const setStatus = (key: string, text: string, tone = "") =>
  useWorkspaceStore.getState().setStatus(key, text, tone);

function updateSummaryStatus(state: LlmProvidersListResponse): void {
  const active = state.providers.find((item) => item.id === state.activeId) ?? null;
  if (active && active.hasApiKey) {
    setStatus("llm-status", `已配置 ${active.name} · ${active.model}（${active.apiKeyPreview}）。`, "ok");
  } else {
    setStatus("llm-status", "尚未配置 AI 供应商，选择预设并填写 API Key 后保存。");
  }
}

export const useLlmProvidersStore = create<LlmProvidersState>((set, get) => ({
  providers: [],
  activeId: null,
  editingId: null,
  draft: emptyProviderDraft(),
  presetQuery: "",
  presetCategory: "all",
  importOpen: false,
  importText: "",
  speedtestByUrl: {},
  fastestUrl: null,
  speedtesting: false,
  cardProbeById: {},
  testingId: null,
  fetchedModels: [],
  fetchingModels: false,
  modelPickerOpen: false,

  async loadProviders() {
    try {
      const state = await call<LlmProvidersListResponse>("llm:providers-list");
      const current = get().editingId;
      const target =
        (current ? state.providers.find((item) => item.id === current) : null) ??
        state.providers.find((item) => item.id === state.activeId) ??
        null;
      set({
        providers: state.providers,
        activeId: state.activeId,
        editingId: target?.id ?? null,
        draft: target ? draftFromProvider(target) : get().draft,
      });
      updateSummaryStatus(state);
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  startNewProvider() {
    set({ editingId: null, draft: emptyProviderDraft(), fetchedModels: [], modelPickerOpen: false, speedtestByUrl: {}, fastestUrl: null });
    setStatus("llm-test-status", "已切换至新增模式，挑选预设并填写 API Key 保存。");
  },

  editProvider(id) {
    const found = get().providers.find((item) => item.id === id);
    if (!found) return;
    set({ editingId: found.id, draft: draftFromProvider(found), fetchedModels: [], modelPickerOpen: false, speedtestByUrl: {}, fastestUrl: null });
    setStatus("llm-test-status", `正在编辑「${found.name}」，API Key 留空则保持原密钥不变。`);
  },

  applyPreset(presetId) {
    const next = draftFromPreset(presetId, get().draft);
    if (!next) return;
    set({ draft: next, speedtestByUrl: {}, fastestUrl: null });
    setStatus("llm-test-status", `已载入 ${next.name} 预设，保存后生效。`);
  },

  setDraftField: (key, value) => set((state) => ({ draft: { ...state.draft, [key]: value } })),
  setPresetQuery: (presetQuery) => set({ presetQuery }),
  setPresetCategory: (presetCategory) => set({ presetCategory }),
  setImportOpen: (importOpen) => set({ importOpen }),
  setImportText: (importText) => set({ importText }),
  setModelPickerOpen: (modelPickerOpen) => set({ modelPickerOpen }),
  addEndpoint: (url) => set((state) => ({ draft: addEndpointToDraft(state.draft, url) })),
  removeEndpoint: (url) => set((state) => ({ draft: removeEndpointFromDraft(state.draft, url) })),
  selectEndpoint: (url) => set((state) => ({ draft: selectEndpointInDraft(state.draft, url) })),

  addHeaderRow: () => set((state) => ({ draft: mutateDraftHeaders(state.draft, { type: "add" }) })),
  updateHeaderRow: (index, field, value) =>
    set((state) => ({ draft: mutateDraftHeaders(state.draft, { type: "update", index, field, value }) })),
  removeHeaderRow: (index) =>
    set((state) => ({ draft: mutateDraftHeaders(state.draft, { type: "remove", index }) })),

  async saveDraft() {
    const { editingId, draft, providers } = get();
    const editingProvider = editingId ? providers.find((item) => item.id === editingId) : undefined;
    const preset = findProviderPreset(draft.presetId);
    if (!draft.apiKey.trim() && !editingProvider?.hasApiKey && !preset?.defaultApiKey) {
      setStatus("llm-status", "请填写 API Key。", "error");
      return;
    }
    if (!draft.model.trim()) {
      setStatus("llm-status", "请填写默认模型。", "error");
      return;
    }
    try {
      const response = await call<LlmProviderSaveResponse>(
        "llm:provider-save",
        buildProviderSavePayload(editingId, draft),
      );
      set({
        providers: response.state.providers,
        activeId: response.state.activeId,
        editingId: response.provider.id,
        draft: draftFromProvider(response.provider),
      });
      updateSummaryStatus(response.state);
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async activateProvider(id) {
    try {
      const state = await call<LlmProvidersListResponse>("llm:provider-activate", { id });
      const active = state.providers.find((item) => item.id === state.activeId) ?? null;
      set({
        providers: state.providers,
        activeId: state.activeId,
        ...(active ? { editingId: active.id, draft: draftFromProvider(active) } : {}),
      });
      updateSummaryStatus(state);
      if (active) setStatus("llm-test-status", `已切换至「${active.name} · ${active.model}」。`, "ok");
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async quickSwitchModel(providerId, modelId) {
    const provider = get().providers.find((item) => item.id === providerId);
    if (!provider || !modelId.trim()) return;
    try {
      const response = await call<LlmProviderSaveResponse>("llm:provider-save", {
        ...provider,
        model: modelId.trim(),
        activate: provider.isActive,
      });
      set((state) => ({
        providers: response.state.providers,
        activeId: response.state.activeId,
        draft: state.editingId === provider.id ? draftFromProvider(response.provider) : state.draft,
      }));
      updateSummaryStatus(response.state);
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async duplicateProvider(id) {
    try {
      const response = await call<LlmProviderSaveResponse>("llm:provider-duplicate", { id });
      set({
        providers: response.state.providers,
        activeId: response.state.activeId,
        editingId: response.provider.id,
        draft: draftFromProvider(response.provider),
      });
      setStatus("llm-test-status", `已复制「${response.provider.name}」。`, "ok");
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async deleteProvider(id) {
    try {
      const state = await call<LlmProvidersListResponse>("llm:provider-delete", { id });
      const active = state.providers.find((item) => item.id === state.activeId) ?? null;
      set((prev) => ({
        providers: state.providers,
        activeId: state.activeId,
        editingId: prev.editingId === id ? (active?.id ?? null) : prev.editingId,
        draft: prev.editingId === id ? (active ? draftFromProvider(active) : emptyProviderDraft()) : prev.draft,
      }));
      updateSummaryStatus(state);
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async moveProvider(id, delta) {
    const ids = get().providers.map((item) => item.id);
    const index = ids.indexOf(id);
    const nextIndex = index + delta;
    if (index < 0 || nextIndex < 0 || nextIndex >= ids.length) return;
    const [moved] = ids.splice(index, 1);
    ids.splice(nextIndex, 0, moved!);
    try {
      const state = await call<LlmProvidersListResponse>("llm:provider-reorder", { ids });
      set({ providers: state.providers, activeId: state.activeId });
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async testDraftConnection() {
    const { editingId, draft } = get();
    setStatus("llm-test-status", "正在测试连接…");
    try {
      const result = await probeDraftIpc(editingId, draft);
      if (result.ok) {
        setStatus("llm-test-status", `连接成功：${result.model} · ${result.latencyMs}ms`, "ok");
        if (editingId) {
          set((state) => ({
            cardProbeById: { ...state.cardProbeById, [editingId]: { ok: true, latencyMs: result.latencyMs } },
          }));
        }
      } else {
        setStatus("llm-test-status", result.message || (result.status ? `HTTP ${result.status}` : "连接失败"), "error");
      }
    } catch (error) {
      setStatus("llm-test-status", errorText(error), "error");
    }
  },

  async testProviderCard(id) {
    set({ testingId: id });
    try {
      const result = await call<LlmProbeResult>("llm:test-connection", { providerId: id });
      set((state) => ({
        testingId: null,
        cardProbeById: {
          ...state.cardProbeById,
          [id]: { ok: result.ok, latencyMs: result.latencyMs, message: result.message },
        },
      }));
    } catch (error) {
      set((state) => ({
        testingId: null,
        cardProbeById: { ...state.cardProbeById, [id]: { ok: false, latencyMs: 0, message: errorText(error) } },
      }));
    }
  },

  async runEndpointSpeedtest() {
    const { draft } = get();
    if (!draft.baseUrl.trim() && draft.endpoints.length === 0) {
      setStatus("llm-test-status", "请先填写至少一个端点 URL。", "error");
      return;
    }
    set({ speedtesting: true });
    setStatus("llm-test-status", "正在并发测速全部候选端点…");
    try {
      const { map, fastestUrl } = await speedtestDraftIpc(draft);
      set({ speedtesting: false, speedtestByUrl: map, fastestUrl });
      if (fastestUrl) {
        setStatus("llm-test-status", `测速完成，最快节点：${fastestUrl}（${map[fastestUrl]?.latencyMs ?? 0}ms）`, "ok");
      } else {
        setStatus("llm-test-status", "所有端点测速均失败，请检查网络或代理。", "error");
      }
    } catch (error) {
      set({ speedtesting: false });
      setStatus("llm-test-status", errorText(error), "error");
    }
  },

  async fetchModels() {
    const { editingId, draft } = get();
    if (!draft.baseUrl.trim()) {
      setStatus("llm-test-status", "请先填写 Base URL 再拉取模型列表。", "error");
      return;
    }
    set({ fetchingModels: true });
    setStatus("llm-test-status", "正在从上游拉取可用模型列表…");
    try {
      const response = await fetchDraftModelsIpc(editingId, draft);
      set({ fetchingModels: false, fetchedModels: response.models, modelPickerOpen: true });
      setStatus("llm-test-status", `已拉取 ${response.models.length} 个可用模型。`, "ok");
    } catch (error) {
      set({ fetchingModels: false });
      setStatus("llm-test-status", errorText(error), "error");
    }
  },

  applyFetchedModels(selectedIds, defaultModel) {
    set((state) => {
      const nextDefault = defaultModel?.trim() || selectedIds[0] || state.draft.model;
      const merged = Array.from(new Set([nextDefault, ...selectedIds].filter((item) => item.trim().length > 0)));
      return {
        modelPickerOpen: false,
        draft: { ...state.draft, model: nextDefault, models: merged },
      };
    });
  },

  async importCcSwitchText() {
    const raw = get().importText.trim();
    if (!raw) {
      setStatus("llm-test-status", "请粘贴 ccswitch:// 链接或供应商 JSON。", "error");
      return;
    }
    try {
      const parsed = await parseCcSwitchImportIpc(raw);
      set({ editingId: null, importOpen: false, importText: "", draft: draftFromCcSwitchImport(parsed) });
      setStatus("llm-test-status", `已解析「${parsed.name}」，核对后点击保存即可启用。`, "ok");
    } catch (error) {
      setStatus("llm-test-status", errorText(error), "error");
    }
  },
}));
