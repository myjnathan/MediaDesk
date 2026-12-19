import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import type { StudioPushBatchResponse, StudioPushBatchResult } from "../../shared/ipc-studio-types.ts";
import type { BatchResultView } from "./studio-store.ts";
import { call, errorText } from "../ipc.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useWorkspaceStore } from "./workspace-store.ts";

function resultView(result: StudioPushBatchResult): BatchResultView {
  return {
    platform: result.platform,
    status: result.status,
    errorCode: result.errorCode,
    warningCount: Array.isArray(result.warnings) ? result.warnings.length : 0,
  };
}

export async function sendBatch(platforms: DraftTargetPlatform[], show: (items: BatchResultView[]) => void) {
  const { selectedDraftId, editorDirty } = useWorkshopStore.getState();
  const status = (text: string, tone = "error") => useWorkspaceStore.getState().setStatus("push-batch-status", text, tone);
  if (!selectedDraftId) return status("请先选择草稿。");
  if (editorDirty) return status("请先保存草稿。");
  if (!platforms.length) return status("请选择至少一个平台。");
  status("正在推入草稿箱…", "");
  try {
    const data = await call<StudioPushBatchResponse>("studio:push-drafts-batch", { draftId: selectedDraftId, platforms });
    if (selectedDraftId === useWorkshopStore.getState().selectedDraftId) {
      show(data.results.map(resultView));
      status("", "");
    }
    await useWorkspaceStore.getState().refreshSnapshot();
  } catch (error) {
    if (selectedDraftId === useWorkshopStore.getState().selectedDraftId) status(errorText(error));
  }
}
