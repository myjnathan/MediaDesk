import { create } from "zustand";
import type {
  BacklinkMention,
  LinksBacklinksResponse,
  LinksConvertResponse,
  LinksUnlinkedResponse,
  UnlinkedMention,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { draftsOf } from "../domain/snapshot.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

interface LinksState {
  open: boolean;
  loading: boolean;
  targetDraftId: string | null;
  backlinks: BacklinkMention[];
  unlinkedMentions: UnlinkedMention[];
  toggle(): void;
  refresh(): Promise<void>;
  jumpToDraft(draftId: string): void;
  convertMention(mention: UnlinkedMention): Promise<void>;
}

let requestSeq = 0;

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("backlinks-status", text, tone);
}

export const useLinksStore = create<LinksState>((set, get) => ({
  open: false,
  loading: false,
  targetDraftId: null,
  backlinks: [],
  unlinkedMentions: [],

  toggle() {
    if (get().open) {
      set({ open: false });
      return;
    }
    set({ open: true });
    void get().refresh();
  },

  async refresh() {
    const draftId = useWorkshopStore.getState().selectedDraftId;
    if (!draftId) {
      set({ backlinks: [], unlinkedMentions: [], targetDraftId: null, loading: false });
      return;
    }
    const seq = ++requestSeq;
    set({ loading: true });
    try {
      const [backlinks, unlinked] = await Promise.all([
        call<LinksBacklinksResponse>("links:backlinks", { draftId }),
        call<LinksUnlinkedResponse>("links:unlinked", { draftId }),
      ]);
      if (seq !== requestSeq) return;
      set({
        backlinks: backlinks.backlinks,
        unlinkedMentions: unlinked.mentions,
        targetDraftId: draftId,
        loading: false,
      });
    } catch (error) {
      if (seq !== requestSeq) return;
      set({ loading: false });
      setStatus(errorText(error), "error");
    }
  },

  jumpToDraft(draftId) {
    const draft = draftsOf(useWorkspaceStore.getState().snapshot).find(
      (item) => item.id === draftId,
    );
    if (!draft) {
      setStatus("对应草稿不在当前工作区。", "warn");
      return;
    }
    set({ open: true });
    useWorkshopStore.getState().chooseDraft(draft);
    void get().refresh();
  },

  async convertMention(mention) {
    const targetId = useWorkshopStore.getState().selectedDraftId;
    if (!targetId) return;
    try {
      await call<LinksConvertResponse>("links:convert", {
        draftId: mention.draftId,
        targetId,
        start: mention.start,
        end: mention.end,
        expectedText: mention.text,
      });
      setStatus("已转为链接。", "ok");
      await useWorkspaceStore.getState().refreshSnapshot();
      const draft = draftsOf(useWorkspaceStore.getState().snapshot).find(
        (item) => item.id === mention.draftId,
      );
      if (!draft) {
        void get().refresh();
        return;
      }
      set({ open: true });
      useWorkshopStore.getState().chooseDraft(draft);
      await get().refresh();
    } catch (error) {
      setStatus(errorText(error), "error");
    }
  },
}));
