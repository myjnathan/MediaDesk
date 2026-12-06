import type {
  WorkspaceDraft,
  WorkspaceSnapshot,
  WorkspaceStyleView,
  WorkspaceTodayView,
} from "../../shared/ipc-workspace-types.ts";
import type { RemoteSubagent } from "../../shared/ipc-contract.ts";

export function todayOf(snapshot: WorkspaceSnapshot | null): WorkspaceTodayView | null {
  return snapshot && typeof snapshot === "object" ? snapshot.today : null;
}

export function draftsOf(snapshot: WorkspaceSnapshot | null): WorkspaceDraft[] {
  return snapshot && Array.isArray(snapshot.drafts) ? snapshot.drafts : [];
}

export function subagentsOf(snapshot: WorkspaceSnapshot | null): RemoteSubagent[] {
  return snapshot && Array.isArray(snapshot.subagents) ? snapshot.subagents : [];
}

export function styleOf(snapshot: WorkspaceSnapshot | null): WorkspaceStyleView {
  const style = snapshot && snapshot.style;
  return style && typeof style === "object" ? style : { exists: false, content: "" };
}

export function billingText(tier: string | undefined, remaining: number | undefined): string {
  const label = tier === "pro" ? "Pro" : "Free";
  return `${label} · 剩余 ${Number(remaining) || 0}`;
}

export function activeSubagentCount(records: RemoteSubagent[]): number {
  return records.filter((record) => record.state === "queued" || record.state === "running").length;
}

export function subagentSummary(records: RemoteSubagent[]): string {
  return `运行中 ${activeSubagentCount(records)} / 全部 ${records.length}`;
}

export function draftTitle(draft: WorkspaceDraft | null | undefined): string {
  return draft && typeof draft.title === "string" && draft.title.length > 0 ? draft.title : "未命名";
}

export function draftMeta(draft: WorkspaceDraft): string {
  return `${draft.source || "外部"} · ${draft.status || "draft"}`;
}

export function styleCapsuleText(exists: boolean): string {
  return exists ? "STYLE.md · 已保存" : "STYLE.md";
}

export function editorContextLabel(selectedDraftId: string | null, title: string): string {
  return selectedDraftId ? `改稿：${title || "未命名"}` : "未选择草稿";
}

export function chatContextLabel(selectedDraftId: string | null, title: string): string {
  return selectedDraftId ? `改稿：${title || "未命名"}` : "对话";
}
