import { create } from "zustand";
import type {
  BillingActivateResponse,
  BillingStatus,
  IssuedApiKeyView,
  LlmConfigView,
  LlmProbeResult,
  MaskedApiKey,
  PlatformDescriptor,
  PlatformId,
  SessionStatusView,
} from "../../shared/ipc-contract.ts";
import type {
  BriefingResponse,
  PlatformsSyncResponse,
} from "../../shared/ipc-platform-types.ts";
import { call, errorText } from "../ipc.ts";
import { INTERRUPTED_TEXT, llmPreset } from "../domain/labels.ts";
import { createPoller, type Poller } from "../domain/chat.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useMuseStore } from "./muse-store.ts";

export interface AccountSessionView extends SessionStatusView {
  displayName: string;
}

export interface LlmFormState {
  apiKey: string;
  model: string;
  baseUrl: string;
  temperature: string;
}

interface AccountsState {
  platforms: PlatformDescriptor[];
  sessions: AccountSessionView[];
  billing: BillingStatus | null;
  llm: LlmConfigView | null;
  llmForm: LlmFormState;
  apiKeys: MaskedApiKey[];
  briefingText: string | null;
  loadAll(): Promise<void>;
  loadPlatforms(): Promise<void>;
  refreshSessions(): Promise<void>;
  startSessionPolling(): void;
  stopSessionPolling(): void;
  startSession(platform: PlatformId): Promise<void>;
  openXComposer(text: string): Promise<void>;
  syncAll(): Promise<void>;
  generateBriefing(): Promise<void>;
  loadBilling(): Promise<void>;
  activateLicense(token: string): Promise<void>;
  loadLlmConfig(): Promise<void>;
  setLlmField(key: keyof LlmFormState, value: string): void;
  applyLlmPreset(name: string): void;
  saveLlmConfig(): Promise<void>;
  testLlmConnection(): Promise<void>;
  loadApiKeys(): Promise<void>;
  createApiKey(): Promise<void>;
  revokeApiKey(id: string): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

let sessionPoller: Poller | null = null;

const emptyLlmForm: LlmFormState = { apiKey: "", model: "", baseUrl: "", temperature: "0.2" };

export const useAccountsStore = create<AccountsState>((set, get) => ({
  platforms: [],
  sessions: [],
  billing: null,
  llm: null,
  llmForm: emptyLlmForm,
  apiKeys: [],
  briefingText: null,

  async loadAll() {
    await Promise.all([
      get().loadPlatforms(),
      get().loadBilling(),
      get().loadLlmConfig(),
      get().loadApiKeys(),
    ]);
  },

  async loadPlatforms() {
    try {
      const platforms = await call<PlatformDescriptor[]>("platforms:list");
      set({ platforms: Array.isArray(platforms) ? platforms : [] });
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  async refreshSessions() {
    try {
      const platforms = get().platforms;
      const views: AccountSessionView[] = [];
      for (const platform of platforms) {
        const view = await call<SessionStatusView>("platforms:session-status", { platform: platform.id });
        views.push({ ...view, displayName: platform.displayName });
      }
      set({ sessions: views });
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  startSessionPolling() {
    if (sessionPoller) {
      void get().refreshSessions();
      return;
    }
    sessionPoller = createPoller(
      async () => {
        const platforms = get().platforms;
        const views: AccountSessionView[] = [];
        for (const platform of platforms) {
          const view = await call<SessionStatusView>("platforms:session-status", { platform: platform.id });
          views.push({ ...view, displayName: platform.displayName });
        }
        return views;
      },
      (views) => set({ sessions: views as AccountSessionView[] }),
      {
        setInterval: (callback, intervalMs) => window.setInterval(callback, intervalMs),
        clearInterval: (handle) => window.clearInterval(handle),
      },
      1000,
      () => setStatus("status-line", INTERRUPTED_TEXT, "error"),
    );
    sessionPoller.start();
    void get().refreshSessions();
  },

  stopSessionPolling() {
    if (sessionPoller) {
      sessionPoller.stop();
      sessionPoller = null;
    }
  },

  async startSession(platform) {
    try {
      const view = await call<SessionStatusView>("platforms:session-start", { platform });
      setStatus("status-line", `${platform} 会话：${view.state}。`, view.state === "authenticated" ? "ok" : "");
      await get().refreshSessions();
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  async openXComposer(text) {
    try {
      await call("x:open-composer", { text });
      setStatus("status-line", "已打开 X 发帖页（未发布）。", "ok");
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  async syncAll() {
    setStatus("status-line", "正在同步全部平台…");
    const muse = useMuseStore.getState();
    muse.dispatch({ type: "sync-start" });
    try {
      const data = await call<PlatformsSyncResponse>("platforms:sync", {});
      const count = data && Array.isArray(data.snapshots) ? data.snapshots.length : 0;
      setStatus("status-line", `已同步 ${count} 个平台，剩余额度 ${data.remainingQuota}。`, "ok");
      muse.dispatch({ type: "sync-complete" });
      await Promise.all([get().loadBilling(), useWorkspaceStore.getState().refreshSnapshot()]);
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  async generateBriefing() {
    set({ briefingText: "正在生成…" });
    try {
      const data = await call<BriefingResponse>("briefing:generate", {});
      set({ briefingText: data.summary });
      await Promise.all([get().loadBilling(), useWorkspaceStore.getState().refreshSnapshot()]);
    } catch (error) {
      set({ briefingText: errorText(error) });
    }
  },

  async loadBilling() {
    try {
      const data = await call<BillingStatus>("billing:status");
      set({ billing: data });
    } catch (error) {
      setStatus("status-line", errorText(error), "error");
    }
  },

  async activateLicense(token) {
    try {
      const data = await call<BillingActivateResponse>("billing:activate", { token });
      setStatus("license-message", `已激活 ${data.tier}，额度 ${data.remaining}。`, "ok");
      await Promise.all([get().loadBilling(), useWorkspaceStore.getState().refreshSnapshot()]);
    } catch (error) {
      setStatus("license-message", errorText(error), "error");
    }
  },

  async loadLlmConfig() {
    try {
      const config = await call<LlmConfigView>("llm:get-config");
      set({ llm: config });
      if (config.configured) {
        set({
          llmForm: {
            apiKey: "",
            model: config.model,
            baseUrl: config.baseUrl,
            temperature: String(config.temperature),
          },
        });
        setStatus("llm-status", `已配置 ${config.model}（${config.apiKeyPreview}）。`, "ok");
      } else {
        setStatus("llm-status", "尚未配置 BYOK API Key。");
      }
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  setLlmField(key, value) {
    set((state) => ({ llmForm: { ...state.llmForm, [key]: value } }));
  },

  applyLlmPreset(name) {
    const preset = llmPreset(name);
    if (!preset) return;
    set((state) => ({
      llmForm: {
        apiKey: typeof preset.apiKey === "string" ? preset.apiKey : state.llmForm.apiKey,
        model: preset.model,
        baseUrl: preset.baseUrl,
        temperature: state.llmForm.temperature,
      },
    }));
    setStatus("llm-test-status", `已填入 ${name} 预设，保存后生效。`);
  },

  async saveLlmConfig() {
    const { apiKey, model, baseUrl, temperature } = get().llmForm;
    if (apiKey.trim().length === 0 || model.trim().length === 0) {
      setStatus("llm-status", "API Key 与模型均为必填。", "error");
      return;
    }
    const value = Number(temperature);
    const payload: Record<string, unknown> = {
      apiKey: apiKey.trim(),
      model: model.trim(),
      temperature: Number.isFinite(value) ? value : 0.2,
    };
    if (baseUrl.trim().length > 0) payload.baseUrl = baseUrl.trim();
    try {
      await call("llm:set-config", payload);
      set((state) => ({ llmForm: { ...state.llmForm, apiKey: "" } }));
      await get().loadLlmConfig();
    } catch (error) {
      setStatus("llm-status", errorText(error), "error");
    }
  },

  async testLlmConnection() {
    const { apiKey, model, baseUrl } = get().llmForm;
    const payload: Record<string, string> = {};
    if (apiKey.trim()) payload.apiKey = apiKey.trim();
    if (model.trim()) payload.model = model.trim();
    if (baseUrl.trim()) payload.baseUrl = baseUrl.trim();
    setStatus("llm-test-status", "正在测试连接…");
    try {
      const result = await call<LlmProbeResult>("llm:test-connection", payload);
      if (result && result.ok) {
        setStatus("llm-test-status", `连接成功：${result.model} · ${result.latencyMs}ms`, "ok");
      } else {
        const detail = result && typeof result.message === "string" ? result.message : "";
        const code = result && result.status ? `HTTP ${result.status}` : "连接失败";
        setStatus("llm-test-status", detail ? `${code}：${detail}` : code, "error");
      }
    } catch (error) {
      setStatus("llm-test-status", errorText(error), "error");
    }
  },

  async loadApiKeys() {
    try {
      const keys = await call<MaskedApiKey[]>("apikeys:list");
      set({ apiKeys: Array.isArray(keys) ? keys : [] });
    } catch (error) {
      setStatus("api-key-once", errorText(error), "error");
    }
  },

  async createApiKey() {
    try {
      const data = await call<IssuedApiKeyView>("apikeys:issue");
      setStatus("api-key-once", `新 Key（仅显示一次）：${data.plainKey}`, "ok");
      await get().loadApiKeys();
    } catch (error) {
      setStatus("api-key-once", errorText(error), "error");
    }
  },

  async revokeApiKey(id) {
    try {
      await call("apikeys:revoke", { id });
      await get().loadApiKeys();
    } catch (error) {
      setStatus("api-key-once", errorText(error), "error");
    }
  },
}));
