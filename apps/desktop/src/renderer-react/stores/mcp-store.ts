import { create } from "zustand";
import type {
  McpImportJsonResponse,
  McpListServersResponse,
  McpListToolsResponse,
  McpTestConnectionResponse,
} from "../../shared/ipc-workspace-types.ts";
import type {
  McpServerPresetView,
  McpServerSummary,
  McpToolDescriptor,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { buildPresetConfig, missingPresetField } from "../domain/mcp.ts";
import { mcpConnectionResultText } from "../domain/studio.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useMuseStore } from "./muse-store.ts";

interface McpState {
  drawerOpen: boolean;
  servers: McpServerSummary[];
  presets: McpServerPresetView[];
  selectedPresetId: string | null;
  presetValues: Record<string, string>;
  jsonInput: string;
  tools: McpToolDescriptor[];
  setDrawerOpen(open: boolean): void;
  openDrawer(): Promise<void>;
  setPresetValue(key: string, value: string): void;
  selectPreset(id: string): void;
  setJsonInput(value: string): void;
  refreshServers(): Promise<void>;
  importDraft(serverId: string, documentId: string, title: string): Promise<boolean>;
  savePreset(): Promise<void>;
  importJson(): Promise<void>;
  removeServer(id: string): Promise<void>;
  listTools(id: string): Promise<void>;
  testConnection(id: string): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

export const useMcpStore = create<McpState>((set, get) => ({
  drawerOpen: false,
  servers: [],
  presets: [],
  selectedPresetId: null,
  presetValues: {},
  jsonInput: "",
  tools: [],

  setDrawerOpen(open) {
    set({ drawerOpen: open });
  },

  async openDrawer() {
    set({ drawerOpen: true });
    await get().refreshServers();
  },

  setPresetValue(key, value) {
    set((state) => ({ presetValues: { ...state.presetValues, [key]: value } }));
  },

  selectPreset(id) {
    set({ selectedPresetId: id, presetValues: {} });
  },

  setJsonInput(value) {
    set({ jsonInput: value });
  },

  async refreshServers() {
    try {
      const result = await call<McpListServersResponse>("mcp:list-servers", {});
      set({
        servers: Array.isArray(result.servers) ? result.servers : [],
        presets: Array.isArray(result.presets) ? result.presets : [],
      });
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },

  async importDraft(serverId, documentId, title) {
    if (serverId.length === 0) {
      setStatus("mcp-status", "请先在 mcp-servers.json 注册 MCP 服务器。", "error");
      return false;
    }
    if (documentId.length === 0) {
      setStatus("mcp-status", "请填写文档 ID。", "error");
      return false;
    }
    const payload: Record<string, string> = { serverId, documentId };
    if (title.length > 0) payload.title = title;
    try {
      useMuseStore.getState().dispatch({ type: "sync-start" });
      await call("mcp:import-draft", payload);
      setStatus("mcp-status", "已导入为草稿。", "ok");
      useMuseStore.getState().dispatch({ type: "sync-complete" });
      await useWorkspaceStore.getState().refreshSnapshot();
      return true;
    } catch (error) {
      setStatus("mcp-status", errorText(error), "error");
      return false;
    }
  },

  async savePreset() {
    const { presets, selectedPresetId, presetValues } = get();
    const preset = presets.find((item) => item.id === selectedPresetId);
    if (!preset) {
      setStatus("mcp-drawer-status", "请先选择一个预设。", "error");
      return;
    }
    const missing = missingPresetField(preset, presetValues);
    if (missing) {
      setStatus("mcp-drawer-status", `请填写${missing}。`, "error");
      return;
    }
    try {
      await call("mcp:save-server", { server: buildPresetConfig(preset, presetValues) });
      set({ presetValues: {} });
      setStatus("mcp-drawer-status", `已保存 ${preset.label || preset.id}（密钥已存入 Vault）。`, "ok");
      await get().refreshServers();
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },

  async importJson() {
    const json = get().jsonInput.trim();
    if (json.length === 0) {
      setStatus("mcp-drawer-status", "请粘贴 MCP 地址 / npx 命令 / JSONC 或 claude mcp add。", "error");
      return;
    }
    try {
      const result = await call<McpImportJsonResponse>("mcp:import-json", { json });
      set({ jsonInput: "" });
      setStatus("mcp-drawer-status", `已导入 ${result.imported.length} 个服务器（密钥已存入 Vault）。`, "ok");
      await get().refreshServers();
      await useWorkspaceStore.getState().refreshSnapshot();
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },

  async removeServer(id) {
    try {
      await call("mcp:remove-server", { id });
      setStatus("mcp-drawer-status", "已移除 MCP 服务器。", "ok");
      await get().refreshServers();
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },

  async listTools(id) {
    try {
      const result = await call<McpListToolsResponse>("mcp:list-tools", { id });
      set({ tools: Array.isArray(result.tools) ? result.tools : [] });
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },

  async testConnection(id) {
    try {
      const result = await call<McpTestConnectionResponse>("mcp:test-connection", { id });
      setStatus(
        "mcp-drawer-status",
        mcpConnectionResultText(result.status, result.toolCount),
        result.status === "connected" ? "ok" : "error",
      );
    } catch (error) {
      setStatus("mcp-drawer-status", errorText(error), "error");
    }
  },
}));
