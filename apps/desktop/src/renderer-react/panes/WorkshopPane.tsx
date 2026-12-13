import { useEffect } from "react";
import { useShellStore } from "../app-state.ts";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useCoverStore } from "../stores/cover-store.ts";
import { useArticleImportStore } from "../stores/article-import-store.ts";
import { useMediaStore } from "../stores/media-store.ts";
import { DraftPanel } from "../components/workshop/DraftPanel.tsx";
import { EditorPanel } from "../components/workshop/EditorPanel.tsx";
import { StudioPanel } from "../components/workshop/StudioPanel.tsx";
import { UnifiedReviewDrawer } from "../components/workshop/UnifiedReviewDrawer.tsx";
import { WorkshopToolRail } from "../components/workshop/WorkshopToolRail.tsx";
import { MediaLibraryDrawer } from "../components/workshop/MediaLibraryDrawer.tsx";
import { CoverPanel } from "../components/workshop/CoverPanel.tsx";
import { ArticleImportPanel } from "../components/workshop/ArticleImportPanel.tsx";

export function WorkshopPane() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const syncEditor = useWorkshopStore((state) => state.syncEditor);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const activeDrawer = useShellStore((state) => state.workshopDrawer);
  const setWorkshopDrawer = useShellStore((state) => state.setWorkshopDrawer);
  const coverOpen = useCoverStore((state) => state.open);
  const importOpen = useArticleImportStore((state) => state.open);

  useEffect(() => {
    syncEditor();
  }, [snapshot, syncEditor]);

  // Keep drawer synced when stores open or close programmatically.
  useEffect(() => {
    if (coverOpen) setWorkshopDrawer("cover");
    else if (activeDrawer === "cover") setWorkshopDrawer(null);
  }, [coverOpen, activeDrawer, setWorkshopDrawer]);

  useEffect(() => {
    if (importOpen) setWorkshopDrawer("import");
    else if (activeDrawer === "import") setWorkshopDrawer(null);
  }, [importOpen, activeDrawer, setWorkshopDrawer]);

  useEffect(() => {
    if (activeDrawer === "media") void useMediaStore.getState().openDrawer();
  }, [activeDrawer]);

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
    <div className={`workshop-layout${activeDrawer === null ? " is-inspector-closed" : ""}`}>
      <div className="workshop-main">
        <DraftPanel />
        <EditorPanel />
      </div>

      {activeDrawer !== null ? (
        <aside className="workshop-inspector" aria-label="工坊工具抽屉" data-drawer={activeDrawer}>
          {activeDrawer === "export" ? <StudioPanel /> : null}
          {activeDrawer === "review" ? <UnifiedReviewDrawer /> : null}
          {activeDrawer === "cover" ? <CoverPanel /> : null}
          {activeDrawer === "media" ? <MediaLibraryDrawer /> : null}
          {activeDrawer === "import" ? <ArticleImportPanel /> : null}
        </aside>
      ) : null}

      <WorkshopToolRail />
    </div>
  );
}
