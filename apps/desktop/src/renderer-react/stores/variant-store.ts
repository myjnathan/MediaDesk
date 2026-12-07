import { create } from "zustand";
import type { ChannelVariantValidation, DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import { validateChannelVariant } from "../../shared/ipc-contract.ts";
import type {
  StudioVariantResponse,
  StudioVariantSaveResponse,
} from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { draftsOf } from "../domain/snapshot.ts";
import { platformLabel } from "../domain/labels.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

interface VariantState {
  platform: DraftTargetPlatform;
  title: string;
  body: string;
  masterTitle: string;
  masterBody: string;
  validation: ChannelVariantValidation;
  saved: boolean;
  sync(draftId: string | null, platform: DraftTargetPlatform): Promise<void>;
  setTitle(value: string): void;
  setBody(value: string): void;
  save(draftId: string | null): Promise<void>;
  restore(draftId: string | null): Promise<void>;
}

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function check(
  platform: DraftTargetPlatform,
  title: string,
  body: string,
): ChannelVariantValidation {
  return validateChannelVariant({ platform, title, body });
}

function masterFor(draftId: string | null): { title: string; body: string } {
  if (!draftId) return { title: "", body: "" };
  const draft = draftsOf(useWorkspaceStore.getState().snapshot).find((item) => item.id === draftId);
  return { title: draft?.title ?? "", body: draft?.markdown ?? "" };
}

export const useVariantStore = create<VariantState>((set, get) => ({
  platform: "wechat-mp",
  title: "",
  body: "",
  masterTitle: "",
  masterBody: "",
  validation: check("wechat-mp", "", ""),
  saved: false,

  async sync(draftId, platform) {
    const master = masterFor(draftId);
    set({ platform, masterTitle: master.title, masterBody: master.body });
    if (!draftId) {
      set({
        title: master.title,
        body: master.body,
        validation: check(platform, master.title, master.body),
        saved: false,
      });
      return;
    }
    try {
      const data = await call<StudioVariantResponse>("studio:get-variant", { draftId, platform });
      const variant = data.variant;
      const title = variant?.title ?? master.title;
      const body = variant?.body ?? master.body;
      set({ title, body, validation: check(platform, title, body), saved: variant !== null });
    } catch {
      set({
        title: master.title,
        body: master.body,
        validation: check(platform, master.title, master.body),
        saved: false,
      });
    }
  },

  setTitle(value) {
    const { platform, body } = get();
    set({ title: value, validation: check(platform, value, body), saved: false });
  },

  setBody(value) {
    const { platform, title } = get();
    set({ body: value, validation: check(platform, title, value), saved: false });
  },

  async save(draftId) {
    if (!draftId) return;
    const { platform, title, body } = get();
    try {
      const data = await call<StudioVariantSaveResponse>("studio:save-variant", {
        draftId,
        platform,
        title,
        body,
      });
      set({
        saved: true,
        title: data.variant.title,
        body: data.variant.body,
        validation: check(platform, data.variant.title, data.variant.body),
      });
      setStatus("variant-status", `已保存 ${platformLabel(platform)} 平台版本。`, "ok");
    } catch (error) {
      setStatus("variant-status", errorText(error), "error");
    }
  },

  async restore(draftId) {
    if (!draftId) return;
    const { platform, masterTitle, masterBody } = get();
    set({
      title: masterTitle,
      body: masterBody,
      validation: check(platform, masterTitle, masterBody),
      saved: false,
    });
    try {
      await call("studio:remove-variant", { draftId, platform });
      setStatus("variant-status", "已恢复主稿。", "ok");
    } catch (error) {
      setStatus("variant-status", errorText(error), "error");
    }
  },
}));
