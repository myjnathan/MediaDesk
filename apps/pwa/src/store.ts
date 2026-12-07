import { create } from "zustand";
import type {
  RemoteBriefing,
  RemoteDraft,
} from "../../../packages/core/src/contracts/remote-api.ts";
import { PwaApiClient, PwaApiError } from "./api.ts";
import {
  DEFAULT_NOTIFY_SETTINGS,
  clearSession,
  loadCache,
  loadNotifySettings,
  loadSession,
  saveCache,
  saveNotifySettings,
  saveSession,
  type NotifySettings,
  type PwaSession,
} from "./db.ts";
import { buildPairingRequest } from "./pairing.ts";
import {
  notifyBriefing,
  requestNotificationPermission,
  type NotificationOutcome,
} from "./notifications.ts";

export type PaneId = "today" | "studio";
export type Phase = "booting" | "pairing" | "ready";

function notificationLabel(outcome: NotificationOutcome): string {
  switch (outcome) {
    case "sent":
      return "已发送系统通知";
    case "suppressed_quiet":
      return "免打扰时段，通知已静默";
    case "denied":
      return "系统通知被拒绝，请在设置中允许";
    case "permission_required":
      return "打开通知会请求系统授权";
    case "unsupported":
      return "当前环境不支持系统通知";
  }
}

function rewriteErrorLabel(error: unknown): string {
  if (error instanceof PwaApiError) {
    if (error.status === 0) return "网络不可用，请稍后重试";
    if (error.status === 401) return "设备已被撤销，请重新配对";
    if (error.status === 404) return "草稿不存在";
    if (error.status === 501) return "桌面端尚未配置 LLM";
    if (error.status === 502) return "远程改写失败，请重试";
    return `远程改写失败（HTTP ${error.status}）`;
  }
  return "远程改写失败，请重试";
}

function client(session: PwaSession): PwaApiClient {
  return new PwaApiClient(session.baseUrl, session.token);
}

export interface PwaState {
  phase: Phase;
  session: PwaSession | null;
  briefing: RemoteBriefing | null;
  drafts: RemoteDraft[];
  activeDraftId: string | null;
  pane: PaneId;
  online: boolean;
  statusLine: string;
  pairStatus: string;
  rewriteStatus: string;
  pushStatus: string;
  notificationStatus: string;
  settings: NotifySettings;
  bootstrap(): Promise<void>;
  pair(input: { uri: string; token: string; code: string }): Promise<boolean>;
  refresh(): Promise<void>;
  setPane(pane: PaneId): void;
  selectDraft(draftId: string): void;
  rewrite(instruction: string): Promise<void>;
  pushActiveDraft(): Promise<void>;
  setOnline(online: boolean): void;
  updateSettings(patch: Partial<NotifySettings>): Promise<void>;
  signOut(): Promise<void>;
}

export const usePwaStore = create<PwaState>()((set, get) => ({
  phase: "booting",
  session: null,
  briefing: null,
  drafts: [],
  activeDraftId: null,
  pane: "today",
  online: true,
  statusLine: "",
  pairStatus: "",
  rewriteStatus: "",
  pushStatus: "",
  notificationStatus: "",
  settings: DEFAULT_NOTIFY_SETTINGS,

  async bootstrap() {
    const [session, settings, cached] = await Promise.all([
      loadSession().catch(() => null),
      loadNotifySettings().catch(() => DEFAULT_NOTIFY_SETTINGS),
      loadCache().catch(() => null),
    ]);
    const base = {
      settings: settings ?? DEFAULT_NOTIFY_SETTINGS,
      briefing: cached?.briefing ?? null,
      drafts: cached?.drafts ?? [],
      activeDraftId: cached?.drafts.at(-1)?.id ?? null,
    };
    if (!session) {
      set({ ...base, phase: "pairing", session: null });
      return;
    }
    set({ ...base, phase: "ready", session, online: true });
    await get().refresh();
  },

  async pair(input) {
    const request = buildPairingRequest({ ...input, pageOrigin: window.location.origin });
    if (!request) {
      set({ pairStatus: "请输入有效的配对令牌与 6 位配对码" });
      return false;
    }
    set({ pairStatus: "正在配对…" });
    let response: Response;
    try {
      response = await fetch(`${request.baseUrl}/v1/pairing/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: request.token, code: request.code, deviceName: "iPhone 伴侣" }),
      });
    } catch {
      set({ pairStatus: "无法连接桌面端，请确认伴侣服务已启动", online: false });
      return false;
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const record =
      typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
    const device =
      record && typeof record.device === "object" && record.device !== null
        ? (record.device as Record<string, unknown>)
        : null;
    if (!response.ok || !record || typeof record.token !== "string" || !device) {
      set({
        pairStatus:
          response.status === 401
            ? "配对码无效或已过期，请在桌面端重新生成"
            : `配对失败（HTTP ${response.status}）`,
      });
      return false;
    }
    const session: PwaSession = {
      baseUrl: request.baseUrl,
      token: record.token,
      deviceId: typeof device.id === "string" ? device.id : "",
      deviceName: typeof device.name === "string" ? device.name : "iPhone 伴侣",
      expiresAt: typeof record.expiresAt === "string" ? record.expiresAt : "",
    };
    try {
      await saveSession(session);
      set({ session, phase: "ready", pairStatus: "配对成功", online: true, statusLine: "" });
    } catch (error) {
      console.warn("Pairing token could not be stored in IndexedDB.", error);
      set({ pairStatus: "配对成功但令牌保存失败，请检查浏览器存储" });
      set({ session, phase: "ready", online: true });
    }
    await get().refresh();
    return true;
  },

  async refresh() {
    const session = get().session;
    if (!session) return;
    const previousBriefingId = get().briefing?.id;
    try {
      const api = client(session);
      const [briefing, drafts] = await Promise.all([api.latestBriefing(), api.listDrafts()]);
      const currentId = get().activeDraftId;
      set({
        briefing,
        drafts,
        online: true,
        statusLine: briefing ? "已与桌面端同步" : "暂无今日简报",
        activeDraftId:
          currentId && drafts.some((draft) => draft.id === currentId)
            ? currentId
            : (drafts.at(-1)?.id ?? null),
      });
      try {
        await saveCache({ briefing, drafts });
      } catch (error) {
        console.warn("Offline cache could not be written.", error);
      }
      if (briefing && briefing.id !== previousBriefingId && get().settings.enabled) {
        const outcome = await notifyBriefing(briefing.summary, get().settings);
        set({ notificationStatus: notificationLabel(outcome) });
      }
    } catch (error) {
      if (error instanceof PwaApiError && error.status === 401) {
        await get().signOut();
        set({ pairStatus: "设备已被撤销，请重新配对" });
        return;
      }
      set({ online: false, statusLine: "已离线，显示最近缓存内容" });
    }
  },

  setPane(pane) {
    set({ pane });
  },

  selectDraft(draftId) {
    set({ activeDraftId: draftId, rewriteStatus: "", pushStatus: "" });
  },

  async rewrite(instruction) {
    const { session, activeDraftId } = get();
    if (!session || !activeDraftId) return;
    const trimmed = instruction.trim();
    if (trimmed.length === 0) {
      set({ rewriteStatus: "请输入改写指令" });
      return;
    }
    set({ rewriteStatus: "正在远程改写…" });
    try {
      const result = await client(session).rewriteDraft(activeDraftId, trimmed);
      set((state) => ({
        drafts: state.drafts.map((draft) =>
          draft.id === result.item.id ? result.item : draft,
        ),
        rewriteStatus: `已远程改写「${result.item.title}」`,
        online: true,
      }));
      const { briefing, drafts } = get();
      try {
        await saveCache({ briefing, drafts });
      } catch (error) {
        console.warn("Offline cache could not be updated after rewrite.", error);
      }
    } catch (error) {
      if (error instanceof PwaApiError && error.status === 401) {
        await get().signOut();
        set({ pairStatus: "设备已被撤销，请重新配对" });
        return;
      }
      set({ rewriteStatus: rewriteErrorLabel(error) });
    }
  },

  async pushActiveDraft() {
    const { session, activeDraftId } = get();
    if (!session || !activeDraftId) return;
    set({ pushStatus: "正在推送…" });
    try {
      const pushed = await client(session).pushDraft(activeDraftId);
      set((state) => ({
        drafts: state.drafts.map((draft) => (draft.id === pushed.id ? pushed : draft)),
        pushStatus: pushed.status === "pushed" ? "已推送为平台草稿（Draft-First）" : "推送完成",
        online: true,
      }));
    } catch (error) {
      if (error instanceof PwaApiError && error.status === 401) {
        await get().signOut();
        set({ pairStatus: "设备已被撤销，请重新配对" });
        return;
      }
      set({ pushStatus: "推送失败，请稍后重试" });
    }
  },

  setOnline(online) {
    set({ online });
    if (online && get().session) void get().refresh();
  },

  async updateSettings(patch) {
    const next = { ...get().settings, ...patch };
    set({ settings: next });
    try {
      await saveNotifySettings(next);
    } catch (error) {
      console.warn("Notification settings could not be saved.", error);
    }
    if (patch.enabled === true) {
      const granted = await requestNotificationPermission();
      set({
        notificationStatus: granted
          ? "系统通知已开启"
          : "未获得系统通知授权，可在系统设置中允许",
      });
    }
  },

  async signOut() {
    try {
      await clearSession();
    } catch (error) {
      console.warn("Session could not be cleared from IndexedDB.", error);
    }
    set({
      phase: "pairing",
      session: null,
      briefing: null,
      drafts: [],
      activeDraftId: null,
      statusLine: "",
      rewriteStatus: "",
      pushStatus: "",
      online: true,
    });
  },
}));
