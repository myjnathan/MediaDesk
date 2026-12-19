import { create } from "zustand";
import { validateChannelVariant, type ChannelVariantValidation, type DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type { StudioVariantResponse } from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import { platformLabel } from "../domain/labels.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";

type Copy = { title: string; body: string };
type Override = Partial<Copy>;
interface VariantState extends Copy {
  draftId: string | null;
  platform: DraftTargetPlatform;
  overrides: Override;
  pending: Record<string, Override>;
  validation: ChannelVariantValidation;
  busy: boolean;
  failed: boolean;
  sync(draftId: string | null, platform: DraftTargetPlatform): Promise<void>;
  edit(field: keyof Copy, value?: string): void;
  save(draftId: string | null, reset?: boolean): Promise<void>;
}

const keyOf = (draftId: string | null, platform: DraftTargetPlatform) => JSON.stringify([draftId, platform]);
function status(text: string, tone = "") {
  useWorkspaceStore.getState().setStatus("variant-status", text, tone);
}

function display(platform: DraftTargetPlatform, overrides: Override) {
  const editor = useWorkshopStore.getState();
  const title = overrides.title ?? editor.editorTitle;
  const body = overrides.body ?? editor.editorContent;
  return { title, body, overrides, validation: validateChannelVariant({ platform, title, body }) };
}

let revision = 0;
export const useVariantStore = create<VariantState>((set, get) => ({
  draftId: null, platform: "wechat-mp", pending: {}, busy: false, failed: false,
  ...display("wechat-mp", {}),
  async sync(draftId, platform) {
    const ticket = ++revision;
    const cached = get().pending[keyOf(draftId, platform)];
    set({ draftId, platform, failed: false, busy: Boolean(draftId && !cached), ...display(platform, cached ?? {}) });
    status(cached ? "平台改动尚未保存，保存后才能推入草稿箱。" : "", cached ? "warn" : "");
    if (!draftId || cached) return;
    try {
      const { variant } = await call<StudioVariantResponse>("studio:get-variant", { draftId, platform });
      if (ticket !== revision) return;
      const overrides: Override = {};
      if (variant && variant.inheritTitle !== true) overrides.title = variant.title;
      if (variant && variant.inheritBody !== true) overrides.body = variant.body;
      set({ busy: false, ...display(platform, overrides) });
    } catch (error) {
      if (ticket !== revision) return;
      set({ busy: false, failed: true });
      status(errorText(error), "error");
    }
  },

  edit(field, value) {
    const { draftId, platform, overrides, pending, busy, failed } = get();
    if (!draftId || busy || failed) return;
    const next = { ...overrides };
    if (value === undefined) delete next[field];
    else next[field] = value;
    set({ ...display(platform, next), pending: { ...pending, [keyOf(draftId, platform)]: next } });
    status("平台改动尚未保存，保存后才能推入草稿箱。", "warn");
  },

  async save(draftId, reset = false) {
    const state = get();
    if (!draftId || draftId !== state.draftId || state.busy || state.failed || (!reset && !state.validation.ok)) return;
    const { platform, overrides, title, body } = state;
    const ticket = ++revision;
    const key = keyOf(draftId, platform);
    set({ busy: true });
    try {
      if (reset || (overrides.title === undefined && overrides.body === undefined)) {
        await call("studio:remove-variant", { draftId, platform });
      } else {
        await call("studio:save-variant", {
          draftId, platform, title, body,
          inheritTitle: overrides.title === undefined, inheritBody: overrides.body === undefined,
        });
      }
      const pending = { ...get().pending };
      if (pending[key] === state.pending[key]) delete pending[key];
      set({ pending });
      if (ticket !== revision) return;
      set({ busy: false, ...display(platform, reset ? {} : overrides) });
      status(reset ? "已恢复主稿。" : `已保存 ${platformLabel(platform)} 平台版本。`, "ok");
    } catch (error) {
      if (ticket !== revision) return;
      set({ busy: false });
      status(errorText(error), "error");
    }
  },
}));

export function hasPendingVariant(state: VariantState, draftId: string | null, platform: DraftTargetPlatform) {
  return Boolean(state.pending[keyOf(draftId, platform)]);
}

useWorkshopStore.subscribe((next, prev) => {
  if (next.editorTitle === prev.editorTitle && next.editorContent === prev.editorContent) return;
  const state = useVariantStore.getState();
  if (state.draftId === next.selectedDraftId) useVariantStore.setState(display(state.platform, state.overrides));
});
