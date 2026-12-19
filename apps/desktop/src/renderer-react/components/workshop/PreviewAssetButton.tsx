import { useState } from "react";
import type { MediaAssetView } from "../../../shared/ipc-contract.ts";
import type { DraftCreateResponse } from "../../../shared/ipc-workspace-types.ts";
import { useShellStore } from "../../app-state.ts";
import { call, errorText } from "../../ipc.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";

let creating = false;
export function PreviewAssetButton({ asset }: { asset: MediaAssetView }) {
  const selected = useWorkshopStore(state => state.selectedDraftId);
  const [busy, setBusy] = useState(false);
  async function preview() {
    if (creating || busy) return;
    const workspace = useWorkspaceStore.getState();
    creating = true;
    setBusy(true);
    try {
      if (!selected) {
        const { draft } = await call<DraftCreateResponse>("drafts:create", {});
        await workspace.refreshSnapshot();
        const shell = useShellStore.getState();
        const current = useWorkshopStore.getState();
        if (shell.activeTab !== "workshop" || shell.workshopDrawer !== "media" || current.selectedDraftId || current.editorDirty) return;
        if (!draft?.id) throw new Error("未能新建草稿，请重试。");
        current.chooseDraft(draft);
      }
      const node = document.getElementById("draft-editor") as HTMLTextAreaElement | null;
      const start = selected ? node?.selectionEnd ?? useWorkshopStore.getState().editorContent.length : 0;
      if (!useMediaStore.getState().insertAsset(asset, { start, end: start })) return;
      useShellStore.getState().setWorkshopDrawer("export");
      await useStudioStore.getState().renderCard();
      requestAnimationFrame(() => document.getElementById("card-preview")?.scrollIntoView({ block: "nearest" }));
    } catch (error) {
      workspace.setStatus("media-status", errorText(error), "error");
    } finally {
      creating = false;
      setBusy(false);
    }
  }
  return <button type="button" className="btn small primary" data-preview-asset={asset.id}
    disabled={busy} onClick={() => void preview()}>{selected ? "插入并预览" : "用此图创作"}</button>;
}
