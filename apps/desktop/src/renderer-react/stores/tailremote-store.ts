import { create } from "zustand";
import type {
  TailRemoteInstallResult,
  TailRemoteStatus,
  TailRemoteWakeResult,
} from "../../shared/ipc-contract.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface TailRemoteState {
  status: TailRemoteStatus | null;
  busy: string | null;
  directPort: string;
  wakeTarget: string;
  loadStatus(): Promise<void>;
  setDirectPort(port: string): void;
  setWakeTarget(target: string): void;
  install(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  openNativeApp(): Promise<void>;
  toggleDirect(enabled: boolean): Promise<void>;
  rotateDirectToken(): Promise<void>;
  addVirtualDisplay(): Promise<void>;
  removeVirtualDisplay(id?: string): Promise<void>;
  wakePeer(): Promise<void>;
  copyShareUrl(url: string): Promise<void>;
}

const setStatus = (text: string, tone = "") =>
  useWorkspaceStore.getState().setStatus("tailremote-status", text, tone);

export const useTailRemoteStore = create<TailRemoteState>((set, get) => ({
  status: null,
  busy: null,
  directPort: "7444",
  wakeTarget: "",

  setDirectPort: (directPort) => set({ directPort }),
  setWakeTarget: (wakeTarget) => set({ wakeTarget }),

  async loadStatus() {
    set({ busy: "status" });
    try {
      const status = await call<TailRemoteStatus>("tailremote:status");
      set({ status, busy: null, directPort: String(status.direct.port || 7444) });
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async install() {
    set({ busy: "install" });
    setStatus("正在下载 TailRemote 官方签名包并校验 SHA-256 与 Apple 签名…");
    try {
      const result = await call<TailRemoteInstallResult & { status: TailRemoteStatus }>(
        "tailremote:install",
      );
      set({ status: result.status, busy: null });
      setStatus(result.message, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async start() {
    set({ busy: "start" });
    setStatus("正在后台拉起 TailRemote 远程桌面服务…");
    try {
      const status = await call<TailRemoteStatus>("tailremote:start");
      set({ status, busy: null });
      setStatus(
        status.shareUrl ? `已启动，连接地址：${status.shareUrl}` : "TailRemote 已在后台运行。",
        "ok",
      );
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async stop() {
    set({ busy: "stop" });
    try {
      const status = await call<TailRemoteStatus>("tailremote:stop");
      set({ status, busy: null });
      setStatus("TailRemote 远程桌面服务已停止。");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async openNativeApp() {
    try {
      await call("tailremote:open-app");
      setStatus("已打开 TailRemote 原生窗口，可直接点击授权录屏与辅助功能。", "ok");
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },

  async toggleDirect(enabled) {
    set({ busy: "direct" });
    const parsedPort = Number(get().directPort);
    const port = Number.isInteger(parsedPort) && parsedPort >= 1024 ? parsedPort : undefined;
    try {
      const status = await call<TailRemoteStatus>("tailremote:direct", {
        enabled,
        ...(enabled && port ? { port } : {}),
      });
      set({ status, busy: null, directPort: String(status.direct.port || 7444) });
      setStatus(enabled ? "已开启局域网 / VPN 直连模式。" : "已关闭局域网 / VPN 直连模式。", "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async rotateDirectToken() {
    set({ busy: "direct" });
    try {
      const status = await call<TailRemoteStatus>("tailremote:direct", { rotateToken: true });
      set({ status, busy: null });
      setStatus("已生成新的直连访问令牌，旧链接将立即失效。", "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async addVirtualDisplay() {
    set({ busy: "display" });
    try {
      const status = await call<TailRemoteStatus>("tailremote:display", {
        action: "add",
        width: 1920,
        height: 1080,
        hiDPI: true,
      });
      set({ status, busy: null });
      setStatus("已新建 1920×1080 (2x HiDPI) 虚拟显示器。", "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async removeVirtualDisplay(id) {
    set({ busy: "display" });
    try {
      const status = await call<TailRemoteStatus>("tailremote:display", {
        action: "remove",
        ...(id ? { id } : {}),
      });
      set({ status, busy: null });
      setStatus("已移除虚拟显示器。", "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async wakePeer() {
    const target = get().wakeTarget.trim();
    if (!target) {
      setStatus("请输入要唤醒的 Tailnet 设备名或 MAC 地址。", "error");
      return;
    }
    set({ busy: "wake" });
    try {
      const result = await call<TailRemoteWakeResult>("tailremote:wake", { target });
      set({ busy: null });
      setStatus(result.message, "ok");
    } catch (error) {
      set({ busy: null });
      setStatus(errorText(error), "error");
    }
  },

  async copyShareUrl(url) {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("已复制远程桌面连接地址到剪贴板。", "ok");
    } catch {
      setStatus("请手动选中并复制连接地址。", "error");
    }
  },
}));
