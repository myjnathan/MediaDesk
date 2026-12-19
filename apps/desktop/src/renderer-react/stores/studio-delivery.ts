// Export, guardrail, and Draft-First delivery helpers extracted from studio-store
// to keep every store file under the 400-line budget.

import type { DraftTargetPlatform, StudioTheme } from "../../shared/ipc-contract.ts";
import type {
  StudioExportCardsResponse,
  StudioGuardrailResponse,
  StudioPushResponse,
  XCopyCompliantTweetResponse,
} from "../../shared/ipc-studio-types.ts";
import { useShellStore } from "../app-state.ts";
import { call, errorText } from "../ipc.ts";
import { exportStatus, guardrailSummary } from "../domain/studio.ts";
import { platformLabel } from "../domain/labels.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useWorkshopStore } from "./workshop-store.ts";
import { useMuseStore } from "./muse-store.ts";

function setStatus(key: string, text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus(key, text, tone);
}

function editorValues(): { title: string; markdown: string } {
  const workshop = useWorkshopStore.getState();
  return { title: workshop.editorTitle, markdown: workshop.editorContent };
}

export async function exportStudioCards(
  format: "png" | "zip",
  theme: StudioTheme,
  scale: 1 | 2,
  artwork: "auto" | "illustration" | "plain",
  onPath: (path: string | null) => void,
): Promise<void> {
  const values = editorValues();
  if (values.markdown.trim().length === 0) {
    setStatus("export-status", "请先选择草稿或输入正文。", "error");
    return;
  }
  try {
    setStatus("export-status", "正在导出…", "");
    const result = await call<StudioExportCardsResponse>("studio:export-cards", {
      markdown: values.markdown,
      title: values.title,
      theme,
      scale,
      autoMedia: artwork === "auto",
      autoIllustration: artwork !== "plain",
      format,
    });
    const status = exportStatus(result);
    if (!result.cancelled) onPath(status.path);
    setStatus("export-status", status.text, status.tone);
    if (result.cancelled) return;
    useMuseStore.getState().dispatch({
      type: "editor-export",
      kind: format === "zip" ? "zip" : "card",
    });
  } catch (error) {
    setStatus("export-status", errorText(error), "error");
  }
}

export async function revealStudioExport(path: string | null): Promise<void> {
  if (!path) return;
  try {
    await call("studio:reveal-export", { path });
  } catch (error) {
    setStatus("export-status", errorText(error), "error");
  }
}

export async function runStudioGuardrail(
  platform: DraftTargetPlatform,
  onReport: (report: StudioGuardrailResponse) => void,
): Promise<void> {
  const values = editorValues();
  try {
    const report = await call<StudioGuardrailResponse>("studio:guardrail", {
      markdown: values.markdown,
      title: values.title,
      platform,
    });
    const summary = guardrailSummary(report);
    onReport(report);
    setStatus("guardrail-summary", summary.text, summary.tone);
  } catch (error) {
    setStatus("guardrail-summary", errorText(error), "error");
  }
}

export async function pushStudioDraft(platform: DraftTargetPlatform): Promise<void> {
  const { selectedDraftId, editorDirty } = useWorkshopStore.getState();
  if (!selectedDraftId) {
    setStatus("push-status", "请先选择草稿。", "error");
    return;
  }
  if (editorDirty) {
    setStatus("push-status", "请先保存草稿。", "error");
    return;
  }
  try {
    const response = await call<StudioPushResponse>("studio:push-drafts", { draftId: selectedDraftId, platform });
    if (selectedDraftId !== useWorkshopStore.getState().selectedDraftId || platform !== useShellStore.getState().activePlatform) return;
    if (response.status === "copy_required") {
      setStatus("push-status", "请使用「复制 X 文本」，再到 X 确认。", "warn");
      return;
    }
    if (response.status !== "pushed" || !response.remoteDraftId?.trim()) {
      setStatus("push-status", `${platformLabel(platform)} 送达未确认，请先核对草稿箱，勿重复提交。`, "warn");
      return;
    }
    setStatus("push-status", `已推入草稿箱（未发布）：${platformLabel(platform)}。`, "ok");
    await useWorkspaceStore.getState().refreshSnapshot();
  } catch (error) {
    if (selectedDraftId === useWorkshopStore.getState().selectedDraftId && platform === useShellStore.getState().activePlatform) {
      setStatus("push-status", errorText(error), "error");
    }
  }
}

export async function copyStudioTweet(): Promise<void> {
  const { selectedDraftId, editorDirty } = useWorkshopStore.getState();
  if (!selectedDraftId) {
    setStatus("tweet-status", "请先选择草稿。", "error");
    return;
  }
  if (editorDirty) {
    setStatus("tweet-status", "请先保存草稿。", "error");
    return;
  }
  try {
    const data = await call<XCopyCompliantTweetResponse>("x:copy-compliant-tweet", {
      draftId: selectedDraftId,
    });
    const warnings = Array.isArray(data.warnings) ? data.warnings : [];
    const suffix = warnings.length > 0 ? `（已处理 ${warnings.length} 条提醒）` : "";
    setStatus("tweet-status", `已复制合规文本并打开 X 发帖页（未发布）${suffix}。`, "ok");
  } catch (error) {
    setStatus("tweet-status", errorText(error), "error");
  }
}
