import { create } from "zustand";
import { call, errorText } from "../ipc.ts";
import { useCreatorAccountStore } from "../stores/creator-account-store.ts";
import { renderLesson } from "../../../../../scripts/factory/render-lesson.mjs";
import type {
  BilingualCard,
  BilingualDocument,
  BilingualEdit,
  BilingualEditionName,
  BilingualVideoMeta,
  GeneratedBilingualEdition,
} from "../../shared/bilingual.ts";

export type BilingualTab = "xhs" | "x" | "video" | "delivery";
export type BilingualVideo = { url: string; bytes: Uint8Array; revision: number; seconds: number };

interface BilingualState {
  doc: BilingualDocument | null;
  tab: BilingualTab;
  cardIndex: number;
  busy: string;
  note: string;
  error: string;
  video?: BilingualVideo;
  open(id: string): Promise<void>;
  close(): void;
  setTab(tab: BilingualTab): void;
  setCardIndex(index: number): void;
  saveEdition(edition: GeneratedBilingualEdition, goal: string, notice?: string, sources?: unknown): Promise<BilingualDocument | null>;
  editEdition(edition: BilingualEditionName, edit: BilingualEdit): Promise<BilingualDocument | null>;
  reorderCard(edition: BilingualEditionName, cardId: string, delta: number): Promise<BilingualDocument | null>;
  setCardLock(edition: BilingualEditionName, cardId: string, locked: boolean): Promise<BilingualDocument | null>;
  restoreVersion(edition: BilingualEditionName, revision: number): Promise<BilingualDocument | null>;
  approveEdition(edition: BilingualEditionName, revision: number): Promise<BilingualDocument | null>;
  chatEdit(kind: "title" | "caption", value: string, page: number | null): Promise<string | null>;
  loadVideo(): Promise<void>;
  renderVideo(): Promise<void>;
}

async function renderCardFrames(cards: BilingualCard[]): Promise<Uint8Array[]> {
  const sources: string[] = renderLesson(cards);
  const frames: Uint8Array[] = [];
  for (const source of sources) {
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1440;
    const context = canvas.getContext("2d");
    if (!context) throw Error("无法绘制视频画面。");
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => (value ? resolve(value) : reject(Error("画面导出失败。"))), "image/png");
    });
    frames.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return frames;
}

function announce(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("bilingual-changed"));
}

function accountId(): string | null {
  return useCreatorAccountStore.getState().account?.currentId ?? null;
}

export const useBilingualStore = create<BilingualState>((set, get) => {
  let session = 0;

  async function mutate(payload: Record<string, unknown>, note: string, label = "正在保存双语版本…"): Promise<BilingualDocument | null> {
    if (get().busy) return null;
    const mine = session;
    const owner = accountId();
    set({ busy: label, error: "" });
    try {
      const doc = await call<BilingualDocument>("studio:works", payload);
      if (mine !== session || accountId() !== owner) return null;
      set({ doc, busy: "", note, error: "" });
      announce();
      return doc;
    } catch (error) {
      if (mine !== session) return null;
      const message = errorText(error);
      set({ busy: "", error: message, note: message });
      return null;
    }
  }

  return {
    doc: null,
    tab: "xhs",
    cardIndex: 0,
    busy: "",
    note: "",
    error: "",

    open: async (id) => {
      const mine = session;
      set({ busy: "正在打开双语作品…", error: "", note: "" });
      try {
        const doc = await call<BilingualDocument>("studio:works", { op: "bilingual-load", id });
        if (mine !== session) return;
        const old = get().video?.url;
        if (old) URL.revokeObjectURL(old);
        set({ doc, tab: "xhs", cardIndex: 0, busy: "", note: "", error: "", video: undefined });
        await get().loadVideo();
      } catch (error) {
        if (mine !== session) return;
        const message = errorText(error);
        set({ busy: "", error: message, note: message });
      }
    },

    close: () => {
      session++;
      const old = get().video?.url;
      if (old) URL.revokeObjectURL(old);
      set({ doc: null, tab: "xhs", cardIndex: 0, busy: "", note: "", error: "", video: undefined });
    },

    setTab: (tab) => set({ tab, cardIndex: 0 }),
    setCardIndex: (index) => set({ cardIndex: Math.max(0, index) }),

    saveEdition: async (edition, goal, notice, sources) => {
      const mine = session;
      const owner = accountId();
      set({ busy: "正在保存双语版本…", error: "" });
      try {
        const doc = await call<BilingualDocument>("studio:works", {
          op: "bilingual-save", edition, goal, notice, sources,
        });
        if (mine !== session || accountId() !== owner) return null;
        const old = get().video?.url;
        if (old) URL.revokeObjectURL(old);
        set({ doc, tab: "xhs", cardIndex: 0, busy: "", note: "双语版本已保存，可分别改稿与核对。", error: "", video: undefined });
        announce();
        await get().loadVideo();
        return doc;
      } catch (error) {
        if (mine !== session) return null;
        const message = errorText(error);
        set({ busy: "", error: message, note: message });
        return null;
      }
    },

    editEdition: (edition, edit) =>
      mutate({ op: "bilingual-edit", id: get().doc?.id, edition, edit }, "已保存当前版本的修改，旧回执不会沿用。", "正在保存修改…"),

    reorderCard: (edition, cardId, delta) =>
      mutate({ op: "bilingual-reorder", id: get().doc?.id, edition, cardId, delta }, "页序已更新，画面与标题一起移动。", "正在调整页序…"),

    setCardLock: (edition, cardId, locked) =>
      mutate({ op: "bilingual-lock", id: get().doc?.id, edition, cardId, locked },
        locked ? "已锁定该卡标题，对话改写不会覆盖，仍可手动编辑。" : "已解锁该卡标题。", "正在更新锁定…"),

    restoreVersion: (edition, revision) =>
      mutate({ op: "bilingual-restore", id: get().doc?.id, edition, revision }, "旧稿已恢复为新版本，需重新核对该平台版本。", "正在恢复历史版本…"),

    approveEdition: (edition, revision) =>
      mutate({ op: "bilingual-approve", id: get().doc?.id, edition, revision }, "已核对该平台当前版本，未发布。", "正在核对版本…"),

    chatEdit: async (kind, value, page) => {
      if (get().busy) return null;
      const state = get();
      const doc = state.doc;
      if (!doc) return "当前没有打开的双语作品。";
      const edition: BilingualEditionName = state.tab === "x" ? "x" : "xhs";
      const cards = edition === "xhs" ? doc.xhs.cards : doc.x.cards;
      if (edition === "x" && (!doc.x.includeCards || !cards.length)) return "当前 X 版本未附加图卡，请直接编辑 X 文案。";
      const index = page ?? state.cardIndex;
      if (index < 0 || index >= cards.length) return "当前版本没有这一页。";
      const card = cards[index]!;
      const edit: BilingualEdit = { source: "chat", cardId: card.id, ...(kind === "title" ? { title: value } : { caption: value }) };
      const mine = session;
      const owner = accountId();
      set({ busy: "正在更新双语版本…", error: "" });
      try {
        const next = await call<BilingualDocument>("studio:works", { op: "bilingual-edit", id: doc.id, edition, edit });
        if (mine !== session || accountId() !== owner) return "创作身份已切换，本次结果已丢弃。";
        const message = "已更新当前版本，可在版本记录中恢复旧稿。";
        set({ doc: next, note: message, error: "" });
        announce();
        return message;
      } catch (error) {
        if (mine !== session) return "创作身份已切换，本次结果已丢弃。";
        const message = errorText(error);
        set({ error: message, note: message });
        return message;
      } finally {
        if (mine === session) set({ busy: "" });
      }
    },

    loadVideo: async () => {
      const doc = get().doc;
      if (!doc) return;
      try {
        const stored = await call<{ video: Uint8Array; meta: BilingualVideoMeta } | null>("studio:works", {
          op: "bilingual-video-read", id: doc.id,
        });
        if (get().doc?.id !== doc.id) return;
        if (!stored) { set({ video: undefined }); return; }
        const bytes = new Uint8Array(stored.video);
        const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
        const old = get().video?.url;
        if (old) URL.revokeObjectURL(old);
        set({ video: { url, bytes, revision: stored.meta.revision, seconds: stored.meta.seconds } });
      } catch (error) {
        if (get().doc?.id === doc.id) {
          const message = errorText(error);
          set({ error: message, note: message });
        }
      }
    },

    renderVideo: async () => {
      const doc = get().doc;
      if (!doc || get().busy) return;
      const mine = session;
      set({ busy: "正在生成 3:4 视频…", error: "" });
      try {
        const frames = await renderCardFrames(doc.xhs.cards);
        const result = await call<{ video: Uint8Array; meta: BilingualVideoMeta }>("studio:works", {
          op: "bilingual-video-render", id: doc.id, revision: doc.xhs.revision, frames, seconds: 3,
        });
        const bytes = new Uint8Array(result.video);
        const url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
        const old = get().video?.url;
        if (old) URL.revokeObjectURL(old);
        if (mine !== session || get().doc?.id !== doc.id) { URL.revokeObjectURL(url); return; }
        set({
          video: { url, bytes, revision: result.meta.revision, seconds: result.meta.seconds },
          busy: "", note: "本地 3:4 视频已生成并逐帧核对。", error: "",
        });
      } catch (error) {
        if (mine !== session) return;
        const message = errorText(error);
        set({ busy: "", error: message, note: message });
      }
    },
  };
});

useCreatorAccountStore.subscribe((state, previous) => {
  const nextId = state.account?.currentId ?? null;
  const previousId = previous.account?.currentId ?? null;
  if (nextId === previousId) return;
  useBilingualStore.getState().close();
});
