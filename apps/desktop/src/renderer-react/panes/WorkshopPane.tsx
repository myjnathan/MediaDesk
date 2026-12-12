import { useEffect } from "react";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useMcpStore } from "../stores/mcp-store.ts";
import { DraftPanel } from "../components/workshop/DraftPanel.tsx";
import { EditorPanel } from "../components/workshop/EditorPanel.tsx";
import { StudioPanel } from "../components/workshop/StudioPanel.tsx";
import { WorkshopToolRail } from "../components/workshop/WorkshopToolRail.tsx";
import { McpImportForm } from "../components/workshop/McpImportForm.tsx";
import { McpDrawer } from "../components/workshop/McpDrawer.tsx";
import { MediaLibraryDrawer } from "../components/workshop/MediaLibraryDrawer.tsx";
import { CoverPanel } from "../components/workshop/CoverPanel.tsx";
import { CollagePanel } from "../components/workshop/CollagePanel.tsx";
import { MockupPanel } from "../components/workshop/MockupPanel.tsx";
import { BulkCreatePanel } from "../components/workshop/BulkCreatePanel.tsx";
import { AutomationPanel } from "../components/workshop/AutomationPanel.tsx";
import { ArticleImportPanel } from "../components/workshop/ArticleImportPanel.tsx";
import { DraftLibraryPanel } from "../components/workshop/DraftLibraryPanel.tsx";

export function WorkshopPane() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const syncEditor = useWorkshopStore((state) => state.syncEditor);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const refreshServers = useMcpStore((state) => state.refreshServers);

  useEffect(() => {
    syncEditor();
  }, [snapshot, syncEditor]);

  useEffect(() => {
    void refreshServers();
  }, [refreshServers]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "s") return;
      if (!useWorkshopStore.getState().selectedDraftId) return;
      event.preventDefault();
      void submitEditorAction("save");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [submitEditorAction]);

  return (
    <div className="workshop-layout">
      <div className="workshop-main">
        <DraftPanel />
        <EditorPanel />
      </div>
      <aside className="workshop-inspector" aria-label="工坊工具面板">
        <DraftLibraryPanel />
        <ArticleImportPanel />
        <CoverPanel />
        <CollagePanel />
        <MockupPanel />
        <BulkCreatePanel />
        <StudioPanel />
        <MediaLibraryDrawer />
        <McpDrawer />
        <McpImportForm />
        <AutomationPanel />
      </aside>
      <WorkshopToolRail />
    </div>
  );
}
