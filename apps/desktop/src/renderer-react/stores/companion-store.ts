import { create } from "zustand";
import type {
  CompanionMode,
  CompanionPairingOfferView,
  CompanionStatus,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface CompanionState {
  status: CompanionStatus | null;
  offer: CompanionPairingOfferView | null;
  modeDraft: CompanionMode;
  portDraft: string;
  loading: boolean;
  loadStatus(): Promise<void>;
  setModeDraft(mode: CompanionMode): void;
  setPortDraft(value: string): void;
  apply(): Promise<void>;
  createOffer(): Promise<void>;
  cancelOffer(): Promise<void>;
  revokeDevice(id: string): Promise<void>;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("companion-status", text, tone);
}

export const useCompanionStore = create<CompanionState>((set, get) => ({
  status: null,
  offer: null,
  modeDraft: "disabled",
  portDraft: "",
  loading: false,

  async loadStatus() {
    try {
      const status = await call<CompanionStatus>("companion:status");
      set({ status, modeDraft: status.mode });
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  setModeDraft(mode) {
    set({ modeDraft: mode });
  },

  setPortDraft(value) {
    set({ portDraft: value });
  },

  async apply() {
    const { modeDraft, portDraft } = get();
    const payload: { mode: CompanionMode; port?: number } = { mode: modeDraft };
    if (portDraft.trim().length > 0) {
      const port = Number(portDraft.trim());
      if (!Number.isInteger(port) || port < 0 || port > 65_535) {
        setStatus("端口需为 0-65535 的整数。", "error");
        return;
      }
      payload.port = port;
    }
    set({ loading: true });
    try {
      const status = await call<CompanionStatus>("companion:configure", payload);
      set({ status, offer: null, loading: false });
      if (status.running) {
        setStatus(`伴侣服务已就绪：${status.baseUrl ?? ""}`);
      } else if (status.mode === "disabled") {
        setStatus("伴侣服务已关闭。");
      } else {
        setStatus("伴侣服务未能启动。", "error");
      }
    } catch (error) {
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  async createOffer() {
    try {
      const offer = await call<CompanionPairingOfferView>("companion:pairing-offer");
      const status = await call<CompanionStatus>("companion:status");
      set({ offer, status });
      setStatus("配对码已生成，5 分钟内有效。");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async cancelOffer() {
    try {
      const status = await call<CompanionStatus>("companion:cancel-pairing");
      set({ status, offer: null });
      setStatus("配对已取消。");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async revokeDevice(id) {
    try {
      const status = await call<CompanionStatus>("companion:revoke-device", { deviceId: id });
      set({ status });
      setStatus("设备已撤销，后续请求将立即返回 401。");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
