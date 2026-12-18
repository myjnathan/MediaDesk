import { useEffect, type PointerEvent as ReactPointerEvent } from "react";
import { useShellStore } from "../app-state.ts";
import { useLayoutStore } from "../stores/layout-store.ts";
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
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorDirty = useWorkshopStore((state) => state.editorDirty);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const syncEditor = useWorkshopStore((state) => state.syncEditor);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const activeDrawer = useShellStore((state) => state.workshopDrawer);
  const setWorkshopDrawer = useShellStore((state) => state.setWorkshopDrawer);
  const coverOpen = useCoverStore((state) => state.open);
  const importOpen = useArticleImportStore((state) => state.open);
  const inspectorWidth = useLayoutStore((state) => state.inspectorWidth);
  const setInspectorWidth = useLayoutStore((state) => state.setInspectorWidth);
  const resetInspectorWidth = useLayoutStore((state) => state.resetInspectorWidth);

  const onInspectorResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const originWidth = inspectorWidth;
    document.body.dataset.layoutDrag = "col";
    const onMove = (moveEvent: PointerEvent) => {
      setInspectorWidth(originWidth - (moveEvent.clientX - startX));
    };
    const onUp = () => {
      delete document.body.dataset.layoutDrag;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  useEffect(() => {
    syncEditor();
  }, [snapshot, syncEditor]);

  // Debounced auto-save: 10s after the last edit settles so transient edits and exports never thrash disk.
  useEffect(() => {
    if (!selectedDraftId || !editorDirty) return;
    const timer = window.setTimeout(() => {
      const store = useWorkshopStore.getState();
      if (store.selectedDraftId && store.editorDirty) void store.submitEditorAction("save");
    }, 10_000);
    return () => window.clearTimeout(timer);
  }, [selectedDraftId, editorDirty, editorContent, editorTitle]);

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
          <div
            id="inspector-resize-handle"
            className="inspector-resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整右侧工具栏宽度"
            aria-valuenow={inspectorWidth}
            tabIndex={0}
            title="左右拖动调整右侧栏宽度，双击重置"
            onPointerDown={onInspectorResizeDown}
            onDoubleClick={resetInspectorWidth}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                setInspectorWidth(inspectorWidth + 24);
              } else if (event.key === "ArrowRight") {
                event.preventDefault();
                setInspectorWidth(inspectorWidth - 24);
              }
            }}
          />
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
